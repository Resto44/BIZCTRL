-- Only owners may receive the legacy branch list. Match the existing
-- restaurant row policies in addition to the canonical owner membership.
CREATE FUNCTION public.erp_owner_restaurants()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(owned) ORDER BY owned.created_date, owned.id), '[]'::jsonb)
  FROM (
    SELECT r.id, r.org_id, r.name, r.logo_url, r.address, r.currency, r.timezone, r.is_active, r.created_by, r.created_date, r.updated_date, r.business_mode, r.restaurant_id, r.branch_id, r.tenant_id, r.business_type, r.org_code, r.subscription_plan, r.is_initialized, r.settings, r.branches
    FROM public.restaurants r
    WHERE (SELECT auth.uid()) IS NOT NULL
      AND public.erp_is_approved_owner(r.id)
      AND (r.id = public.auth_user_org_id() OR public.erp_can_access_scope(r.id, NULL::uuid))
  ) AS owned
$$;
REVOKE ALL ON FUNCTION public.erp_owner_restaurants() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_owner_restaurants() TO authenticated;
