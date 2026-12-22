-- Apply after the compatible web client is live. Keep write grants and RLS.
REVOKE SELECT ON public.restaurants FROM authenticated, anon;
GRANT SELECT (id,org_id,name,logo_url,address,currency,timezone,is_active,created_by,created_date,updated_date,business_mode,restaurant_id,branch_id,tenant_id,business_type,org_code,subscription_plan,is_initialized,settings) ON public.restaurants TO authenticated;
