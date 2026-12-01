-- Read-only Platform Owner cleanup inventory. Reuses the canonical deletion
-- preflight and never runs a cleanup/delete. Each scan is bounded to 20 tenants.
CREATE SCHEMA IF NOT EXISTS platform_cleanup_private;
REVOKE ALL ON SCHEMA platform_cleanup_private FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA platform_cleanup_private TO authenticated;

CREATE OR REPLACE FUNCTION platform_cleanup_private.scan_organizations(p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET row_security=off AS $$
DECLARE v_items jsonb:='[]'::jsonb; v_total bigint; v_last uuid; v_more boolean; v_row record; v_check jsonb;
BEGIN
 PERFORM public.platform_owner_assert();
 SELECT count(*) INTO v_total FROM public.restaurants;
 FOR v_row IN SELECT r.id,r.name FROM public.restaurants r
   WHERE p_after IS NULL OR r.id>p_after ORDER BY r.id LIMIT 20
 LOOP
   v_check:=public.platform_owner_organization_deletion_check(v_row.id);
   v_items:=v_items||jsonb_build_array(jsonb_build_object('id',v_row.id,'name',v_row.name,
    'found',coalesce((v_check->>'found')::boolean,false),
    'eligible',coalesce((v_check->>'eligible')::boolean,false),
    'branch_count',v_check->'branch_count','blockers',coalesce(v_check->'blockers','[]'::jsonb)));
   v_last:=v_row.id;
 END LOOP;
 SELECT EXISTS(SELECT 1 FROM public.restaurants r WHERE v_last IS NOT NULL AND r.id>v_last) INTO v_more;
 RETURN jsonb_build_object('total',v_total,'items',v_items,'next_cursor',CASE WHEN v_more THEN v_last ELSE NULL END,'scan_time',clock_timestamp());
END;
$$;
REVOKE ALL ON FUNCTION platform_cleanup_private.scan_organizations(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION platform_cleanup_private.scan_organizations(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.platform_owner_cleanup_organizations(p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT platform_cleanup_private.scan_organizations(p_after);
$$;
REVOKE ALL ON FUNCTION public.platform_owner_cleanup_organizations(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.platform_owner_cleanup_organizations(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION platform_cleanup_private.recent_history()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET row_security=off AS $$
BEGIN
 PERFORM public.platform_owner_assert();
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.created_at DESC,h.id DESC),'[]'::jsonb)
 FROM (SELECT id,created_at,actor_user_id,action,resource_id,
    details->>'organization_name' organization_name,details->>'category' category,
    details->>'deleted_total' deleted_total,details->>'reason' reason
   FROM public.platform_owner_activity_logs
   WHERE action IN ('database_cleanup','organization_deleted')
   ORDER BY created_at DESC,id DESC LIMIT 20) h);
END;
$$;
REVOKE ALL ON FUNCTION platform_cleanup_private.recent_history() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION platform_cleanup_private.recent_history() TO authenticated;
CREATE OR REPLACE FUNCTION public.platform_owner_cleanup_history()
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT platform_cleanup_private.recent_history();
$$;
REVOKE ALL ON FUNCTION public.platform_owner_cleanup_history() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.platform_owner_cleanup_history() TO authenticated;
