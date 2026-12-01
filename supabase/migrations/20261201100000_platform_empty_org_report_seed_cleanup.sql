-- Only permit a zero-opening system Treasury account to disappear through
-- the authorized empty-tenant cascade, never a direct account deletion.
CREATE OR REPLACE FUNCTION public.treasury_account_prevent_unsafe_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.is_system THEN
    IF OLD.opening_balance IS DISTINCT FROM 0
       OR EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id=OLD.restaurant_id)
       OR current_setting('app.platform_owner_empty_org_delete',true) IS DISTINCT FROM OLD.restaurant_id::text
    THEN RAISE EXCEPTION 'System-mapped Treasury accounts cannot be deleted; deactivate custom accounts instead.'; END IF;
    PERFORM public.platform_owner_assert();
  END IF;
  IF EXISTS (SELECT 1 FROM public.wallet_transactions wt WHERE wt.account_id=OLD.id) THEN
    RAISE EXCEPTION 'Treasury accounts with transactions cannot be deleted; deactivate the account instead.';
  END IF;
  RETURN OLD;
END;
$$;

-- Safe Platform Owner permanent Organization deletion.
-- A tenant with any business, financial, payment, or unclassified references
-- is NOT deleted. Only an empty administrative shell can be hard-deleted.
-- There is no client-side delete-from-restaurants endpoint.
CREATE OR REPLACE FUNCTION public.platform_owner_organization_deletion_check(p_restaurant_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public,pg_temp SET row_security = off
AS $$
DECLARE
  v_org public.restaurants%ROWTYPE;
  v_branches uuid[];
  v_ref record;
  v_where text;
  v_exists boolean;
  v_blockers text[] := '{}'::text[];
  v_allow text[] := ARRAY[
    'public.branches',
    'public.erp_memberships',
    'public.erp_registrations',
    'public.branch_assignments',
    'public.subscriptions',
    'public.subscription_events',
    'public.subscription_usage',
    'public.subscription_feature_overrides',
    'public.tenant_settings',
    'public.org_settings',
    'public.brand_settings',
    'public.erp_role_permissions',
    'public.tenant_permissions',
    'public.role_templates',
    'public.dashboard_configurations',
    'public.workspace_saved_views',
    'public.app_settings',
    'public.org_currencies',
    'public.owner_push_preferences',
    'public.platform_owner_activity_logs',
    'public.organization_report_email',
    'public.owner_record_events',
    'public.profiles',
    'public.report_email_deliveries',
    'public.payment_methods',
    'public.sales_closing_config',
    'public.sales_closing_fields',
    'public.sales_sources',
    'public.treasury_accounts'
  ];
BEGIN
  PERFORM public.platform_owner_assert();
  IF p_restaurant_id IS NULL THEN
    RAISE EXCEPTION 'PLATFORM_ORGANIZATION_NOT_FOUND' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_org FROM public.restaurants WHERE id=p_restaurant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('found',false,'eligible',false,'blockers',jsonb_build_array('not_found'));
  END IF;
  SELECT coalesce(array_agg(id),'{}'::uuid[]) INTO v_branches FROM public.branches
    WHERE restaurant_id=p_restaurant_id;

  -- No auto-cancellation of live provider billing or active subscriptions.
  IF EXISTS (
    SELECT 1 FROM public.subscriptions s
    WHERE s.restaurant_id=p_restaurant_id AND
      (s.subscription_status IN ('ACTIVE','PAST_DUE','PENDING_PAYMENT')
        OR coalesce(to_jsonb(s)->>'provider_subscription_id','') <> ''
        OR coalesce(to_jsonb(s)->>'paddle_subscription_id','') <> '')
  ) THEN
    v_blockers:=array_append(v_blockers,'active_or_provider_subscription');
  END IF;

  -- Accepted delivery metadata is not a financial posting. Preserve it in
  -- the platform audit before removing an otherwise empty tenant. Pending,
  -- failed, in-flight or payload-bearing reports remain protected.
  IF EXISTS (SELECT 1 FROM public.organization_report_email_audit a WHERE a.restaurant_id=p_restaurant_id)
    OR EXISTS (SELECT 1 FROM public.report_email_deliveries d WHERE d.restaurant_id=p_restaurant_id
      AND (d.state IS DISTINCT FROM 'accepted' OR d.payload IS NOT NULL OR d.provider_id IS NULL))
  THEN v_blockers:=array_append(v_blockers,'public.organization_report_email'); END IF;
  -- Permit only system payment/closing defaults and zero-opening system
  -- Treasury accounts. Unknown operational records still block deletion.
  IF EXISTS (SELECT 1 FROM public.payment_methods x WHERE x.restaurant_id=p_restaurant_id AND x.is_system IS NOT TRUE)
  THEN v_blockers:=array_append(v_blockers,'public.payment_methods'); END IF;
  IF EXISTS (SELECT 1 FROM public.sales_closing_fields x WHERE x.restaurant_id=p_restaurant_id AND x.is_system IS NOT TRUE)
  THEN v_blockers:=array_append(v_blockers,'public.sales_closing_fields'); END IF;
  IF EXISTS (SELECT 1 FROM public.sales_sources x WHERE x.restaurant_id IN (p_restaurant_id::text,v_org.org_id)
       AND (x.is_system IS NOT TRUE OR x.restaurant_id IS DISTINCT FROM p_restaurant_id::text OR x.branch_id IS NOT NULL OR cardinality(x.branch_ids)<>0))
  THEN v_blockers:=array_append(v_blockers,'public.sales_sources'); END IF;
  IF EXISTS (SELECT 1 FROM public.treasury_accounts x WHERE (x.restaurant_id=p_restaurant_id OR x.branch_id=ANY(v_branches))
        AND (x.restaurant_id<>p_restaurant_id OR x.is_system IS NOT TRUE OR x.opening_balance IS DISTINCT FROM 0
          OR (x.branch_id IS NOT NULL AND NOT (x.branch_id=ANY(v_branches)))))
  THEN v_blockers:=array_append(v_blockers,'public.treasury_accounts'); END IF;
  IF EXISTS (SELECT 1 FROM public.owner_record_events e WHERE e.restaurant_id=p_restaurant_id
       AND (e.entity IS DISTINCT FROM 'branch_assignments' OR e.action IS DISTINCT FROM 'insert'))
    OR EXISTS (SELECT 1 FROM public.owner_push_deliveries d JOIN public.owner_record_events e ON e.id=d.event_id WHERE e.restaurant_id=p_restaurant_id)
  THEN v_blockers:=array_append(v_blockers,'public.owner_record_events'); END IF;
  -- Profiles are shared identities. Only detach unambiguous, exclusively
  -- scoped profiles; never delete the user or change unrelated membership.
  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE (p.restaurant_id=p_restaurant_id OR p.organization_id=p_restaurant_id OR p.branch_id=ANY(v_branches)
       OR p.tenant_id IN (p_restaurant_id::text,v_org.org_id))
      AND ((p.restaurant_id IS DISTINCT FROM p_restaurant_id AND p.organization_id IS DISTINCT FROM p_restaurant_id)
        OR (p.restaurant_id IS NOT NULL AND p.restaurant_id<>p_restaurant_id)
        OR (p.organization_id IS NOT NULL AND p.organization_id<>p_restaurant_id)
        OR (p.branch_id IS NOT NULL AND NOT (p.branch_id=ANY(v_branches)))
        OR (p.tenant_id IS NOT NULL AND p.tenant_id NOT IN (p_restaurant_id::text,v_org.org_id))
        OR EXISTS (SELECT 1 FROM public.erp_memberships m WHERE m.user_id=p.id AND m.restaurant_id IS DISTINCT FROM p_restaurant_id)
        OR EXISTS (SELECT 1 FROM public.branch_assignments a WHERE a.user_id=p.id AND
            (a.restaurant_id IS DISTINCT FROM p_restaurant_id OR (a.organization_id IS NOT NULL AND a.organization_id<>p_restaurant_id) OR (a.branch_id IS NOT NULL AND NOT (a.branch_id=ANY(v_branches)))))
        OR EXISTS (SELECT 1 FROM public.platform_owner_accounts a WHERE a.user_id=p.id))
  ) THEN v_blockers:=array_append(v_blockers,'public.profiles_shared_or_conflicting_scope'); END IF;

  -- Discover all direct and indirect tenant-key references. Fail closed:
  -- an unclassified table is considered business data, never auto-purged.
  -- This covers tables even when their restaurant_id has no FK, and rows
  -- linked only to one of the organization's branch UUIDs.
  FOR v_ref IN
    SELECT n.nspname AS schema_name, c.relname AS table_name,
      bool_or(a.attname='restaurant_id' AND a.atttypid='uuid'::regtype) AS restaurant_uuid,
      bool_or(a.attname='restaurant_id' AND a.atttypid<>'uuid'::regtype) AS restaurant_text,
      bool_or(a.attname='organization_id' AND a.atttypid='uuid'::regtype) AS organization_uuid,
      bool_or(a.attname='org_id' AND a.atttypid IN ('text'::regtype,'character varying'::regtype)) AS org_text,
      bool_or(a.attname='org_key' AND a.atttypid IN ('text'::regtype,'character varying'::regtype)) AS org_key_text,
      bool_or(a.attname='branch_id' AND a.atttypid='uuid'::regtype) AS branch_uuid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    WHERE (n.nspname='public' OR right(n.nspname,8)='_private')
      AND c.relkind IN ('r','p')
      AND a.attname IN ('restaurant_id','organization_id','org_id','org_key','branch_id')
    GROUP BY n.nspname,c.relname
    ORDER BY n.nspname,c.relname
  LOOP
    IF (v_ref.schema_name || '.' || v_ref.table_name)=ANY(v_allow)
      OR (v_ref.schema_name='public' AND v_ref.table_name='restaurants')
    THEN CONTINUE; END IF;
    v_where:='';
    IF v_ref.restaurant_uuid THEN
      v_where:=v_where||'restaurant_id = $1';
    ELSIF v_ref.restaurant_text THEN
      v_where:=v_where||'(restaurant_id = $2 OR restaurant_id = $3)';
    END IF;
    IF v_ref.organization_uuid THEN
      v_where:=v_where||CASE WHEN v_where='' THEN '' ELSE ' OR ' END||'organization_id = $1';
    END IF;
    IF v_ref.org_text THEN
      v_where:=v_where||CASE WHEN v_where='' THEN '' ELSE ' OR ' END||'org_id = $3';
    END IF;
    IF v_ref.org_key_text THEN
      v_where:=v_where||CASE WHEN v_where='' THEN '' ELSE ' OR ' END||'org_key = $3';
    END IF;
    IF v_ref.branch_uuid AND coalesce(array_length(v_branches,1),0)>0 THEN
      v_where:=v_where||CASE WHEN v_where='' THEN '' ELSE ' OR ' END||'branch_id = ANY($4)';
    END IF;
    IF v_where='' THEN CONTINUE; END IF;
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE %s LIMIT 1)',
      v_ref.schema_name,v_ref.table_name,v_where)
      INTO v_exists USING p_restaurant_id,p_restaurant_id::text,v_org.org_id,v_branches;
    IF v_exists THEN
      v_blockers:=array_append(v_blockers,v_ref.schema_name||'.'||v_ref.table_name);
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'found',true,'eligible',coalesce(array_length(v_blockers,1),0)=0,
    'organization_id',v_org.id,
    'organization_name',v_org.name,
    'branch_count',coalesce(array_length(v_branches,1),0),
    'blockers',to_jsonb(v_blockers)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.platform_owner_organization_deletion_check(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.platform_owner_organization_deletion_check(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_owner_delete_organization(
  p_restaurant_id uuid, p_confirm_name text, p_confirm_phrase text, p_reason text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public,pg_temp SET row_security = off
AS $$
DECLARE
  v_org public.restaurants%ROWTYPE;
  v_check jsonb;
  v_count integer;
  v_detached integer;
  v_branches uuid[];
  v_previous_setting text;
  v_email_history jsonb;
  v_email_settings jsonb;
  v_seed_count integer;
BEGIN
  PERFORM public.platform_owner_assert();
  IF p_restaurant_id IS NULL OR coalesce(p_confirm_phrase,'')<>'DELETE ORGANIZATION' THEN
    RAISE EXCEPTION 'PLATFORM_ORGANIZATION_CONFIRMATION_REQUIRED' USING ERRCODE='22023';
  END IF;
  IF length(coalesce(p_reason,''))>500 THEN
    RAISE EXCEPTION 'PLATFORM_ORGANIZATION_REASON_TOO_LONG' USING ERRCODE='22023';
  END IF;
  -- Locks the tenant row so concurrent new FK-linked writes cannot race
  -- past the recheck and get silently cascaded.
  SELECT * INTO v_org FROM public.restaurants WHERE id=p_restaurant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('deleted',false,'reason','not_found');
  END IF;
  IF p_confirm_name IS DISTINCT FROM v_org.name THEN
    RAISE EXCEPTION 'PLATFORM_ORGANIZATION_NAME_MISMATCH' USING ERRCODE='22023';
  END IF;
  -- Serialize with onboarding/profile changes to this target. Lock in a stable
  -- order and recheck before any mutation; existing unknown data still blocks.
  SELECT coalesce(array_agg(id),'{}'::uuid[]) INTO v_branches FROM public.branches WHERE restaurant_id=p_restaurant_id;
  PERFORM 1 FROM public.branches WHERE restaurant_id=p_restaurant_id ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.profiles p WHERE p.restaurant_id=p_restaurant_id OR p.organization_id=p_restaurant_id OR p.branch_id=ANY(v_branches)
    OR p.tenant_id IN (p_restaurant_id::text,v_org.org_id) ORDER BY p.id FOR UPDATE;
  -- Block concurrent report workers while checking the terminal state.
  PERFORM 1 FROM public.organization_report_email WHERE restaurant_id=p_restaurant_id FOR UPDATE;
  PERFORM 1 FROM public.report_email_deliveries WHERE restaurant_id=p_restaurant_id ORDER BY id FOR UPDATE;
  v_check:=public.platform_owner_organization_deletion_check(p_restaurant_id);
  IF NOT coalesce((v_check->>'eligible')::boolean,false) THEN
    RETURN jsonb_build_object('deleted',false,'reason','has_protected_records',
      'blockers',v_check->'blockers');
  END IF;

  -- Keep auth identity and profile; remove only stale tenant pointers.
  -- The existing protection trigger independently reasserts Platform Owner/MFA.
  v_previous_setting:=current_setting('app.platform_owner_user_mutation',true);
  PERFORM set_config('app.platform_owner_user_mutation','enabled',true);
  UPDATE public.profiles p SET restaurant_id=NULL,organization_id=NULL,branch_id=NULL,branch=NULL,tenant_id=NULL
   WHERE p.restaurant_id=p_restaurant_id OR p.organization_id=p_restaurant_id;
  GET DIAGNOSTICS v_detached=ROW_COUNT;
  PERFORM set_config('app.platform_owner_user_mutation',coalesce(v_previous_setting,''),true);

  -- Preserve delivery receipt metadata, without copying report payload or
  -- error strings. The existing platform audit survives tenant deletion.
  SELECT coalesce(jsonb_agg(to_jsonb(d)-ARRAY['payload','lease','last_error'] ORDER BY d.created_at,d.id),'[]'::jsonb)
    INTO v_email_history FROM public.report_email_deliveries d WHERE d.restaurant_id=p_restaurant_id;
  SELECT jsonb_build_object('last_accepted_at',e.last_accepted_at,'last_report_date',e.last_report_date)
    INTO v_email_settings FROM public.organization_report_email e WHERE e.restaurant_id=p_restaurant_id;
  IF jsonb_array_length(v_email_history)>0 OR v_email_settings IS NOT NULL THEN
    PERFORM public.platform_owner_log('organization_report_history_archived','organization',p_restaurant_id::text,NULL,
      jsonb_build_object('organization_id',v_org.id,'organization_name',v_org.name,'report_settings',v_email_settings,'delivery_receipts',v_email_history));
  END IF;
  -- Legacy sales_sources has no restaurant FK; delete only the exact tenant's
  -- verified system rows. FK RESTRICT protects references in other tenants.
  DELETE FROM public.sales_sources WHERE restaurant_id=p_restaurant_id::text AND is_system IS TRUE;
  GET DIAGNOSTICS v_seed_count=ROW_COUNT;
  -- Explicitly remove safe configuration rows whose FK uses NO ACTION.
  -- Everything else must be empty or CASCADE-protected by the DB schema.
  DELETE FROM public.app_settings WHERE restaurant_id=p_restaurant_id OR (restaurant_id IS NULL AND org_id=v_org.org_id);
  UPDATE public.restaurants SET branch_id=NULL WHERE id=p_restaurant_id AND branch_id IS NOT NULL;
  PERFORM set_config('app.platform_owner_empty_org_delete',p_restaurant_id::text,true);
  DELETE FROM public.restaurants WHERE id=p_restaurant_id;
  GET DIAGNOSTICS v_count=ROW_COUNT;
  PERFORM set_config('app.platform_owner_empty_org_delete','',true);
  IF v_count<>1 THEN
    RAISE EXCEPTION 'PLATFORM_ORGANIZATION_DELETE_FAILED' USING ERRCODE='P0001';
  END IF;

  -- Preserve audit evidence; the audit FK SET NULL on deleted restaurant.
  PERFORM public.platform_owner_log('organization_deleted','organization',
    p_restaurant_id::text,NULL,
    jsonb_build_object('organization_name',v_org.name,'organization_id',v_org.id,
      'org_code',v_org.org_code,'reason',p_reason,
      'branch_count',v_check->'branch_count',
      'mode','empty_tenant_permanent_delete','detached_profiles',v_detached,'archived_report_receipts',jsonb_array_length(v_email_history),'removed_system_sales_sources',v_seed_count));
  RETURN jsonb_build_object('deleted',true,'organization_id',v_org.id,
    'organization_name',v_org.name);
END;
$$;

REVOKE ALL ON FUNCTION public.platform_owner_delete_organization(uuid,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.platform_owner_delete_organization(uuid,text,text,text) TO authenticated;

COMMENT ON FUNCTION public.platform_owner_delete_organization(uuid,text,text,text) IS
'Platform Owner/MFA only. Permanently removes a verified empty tenant shell after exact typed confirmation; blocks any financial/operational or unclassified tenant/branch records. Archives accepted email delivery receipts; permits empty system configuration; detaches exclusively scoped profile pointers; never deletes auth.users or storage receipts.';
