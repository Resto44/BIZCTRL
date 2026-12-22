// An explicit projection keeps generic REST responses independent of the
// owner-only legacy branch list. New columns require a scope review.
export const RESTAURANT_FIELDS = 'id,org_id,name,logo_url,address,currency,timezone,is_active,created_by,created_date,updated_date,business_mode,restaurant_id,branch_id,tenant_id,business_type,org_code,subscription_plan,is_initialized,settings';
