import { supabase } from '@/api/supabaseClient';

async function rpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

const signedOutSnapshot = () => ({
  authenticated: false, authorized: false, mfa_required: false,
  mfa_verified: false, session_expired: true,
});

function isExpiredSessionError(error) {
  return Number(error?.status) === 401 || [
    'PGRST301', 'PGRST303', 'refresh_token_not_found',
    'refresh_token_already_used', 'session_not_found',
  ].includes(error?.code);
}

// The snapshot RPC intentionally cannot be executed by anonymous visitors.
// Check session presence before calling it; only the server may grant access.
export async function fetchPlatformOwnerSnapshot() {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    if (isExpiredSessionError(error)) return signedOutSnapshot();
    throw error;
  }
  if (!data?.session?.access_token) return signedOutSnapshot();
  try {
    return await rpc('platform_owner_session_snapshot');
  } catch (error) {
    if (isExpiredSessionError(error)) return signedOutSnapshot();
    throw error;
  }
}

export const platformOwnerApi = {
  snapshot: fetchPlatformOwnerSnapshot,
  dashboard: () => rpc('platform_owner_dashboard_metrics'),
  erpIntegritySnapshot: () => rpc('platform_owner_erp_integrity_snapshot'),
  controlCenter: () => rpc('platform_owner_control_center'),
  modules: () => rpc('platform_owner_list_modules'),
  organizations: (query, status, limit, offset) => rpc('platform_owner_list_organizations', { p_query: query || null, p_status: status || null, p_limit: limit, p_offset: offset }),
  cleanupOrganizations: (after = null) => rpc('platform_owner_cleanup_organizations', { p_after: after }),
  cleanupHistory: () => rpc('platform_owner_cleanup_history'),
  databaseCleanupPreview: (category = 'all') => rpc('platform_owner_cleanup_preview', { p_category: category }),
  runDatabaseCleanup: ({ category, token, confirmation, reason }) => rpc('platform_owner_run_cleanup', {
    p_category: category, p_preview_token: token, p_confirmation: confirmation, p_reason: reason,
  }),
  organizationDeletionCheck: (restaurantId) => rpc('platform_owner_organization_deletion_check', { p_restaurant_id: restaurantId }),
  deleteOrganization: (restaurantId, name, reason) => rpc('platform_owner_delete_organization', {
    p_restaurant_id: restaurantId, p_confirm_name: name,
    p_confirm_phrase: 'DELETE ORGANIZATION', p_reason: reason || null,
  }),
  users: (query, status, limit, offset) => rpc('platform_owner_list_users', { p_query: query || null, p_status: status || null, p_limit: limit, p_offset: offset }),
  subscriptions: (status, limit, offset) => rpc('platform_owner_list_subscriptions', { p_status: status || null, p_limit: limit, p_offset: offset }),
  payments: (status, limit, offset) => rpc('platform_owner_list_payments', { p_status: status || null, p_limit: limit, p_offset: offset }),
  plans: () => rpc('platform_owner_list_plans'),
  promotions: (limit, offset) => rpc('platform_owner_list_promotions', { p_limit: limit, p_offset: offset }),
  activity: (limit, offset) => rpc('platform_owner_list_activity_logs', { p_limit: limit, p_offset: offset }),
  manualPaymentSettings: () => rpc('platform_owner_manual_payment_settings'),
  reviewPayment: (paymentId, approve, note) => rpc('platform_owner_review_manual_payment', { p_payment_id: paymentId, p_approve: approve, p_note: note || null }),
  setUserStatus: (userId, status, reason) => rpc('platform_owner_set_user_status', { p_user_id: userId, p_status: status, p_reason: reason || null }),
  setOrganizationStatus: (restaurantId, active, reason) => rpc('platform_owner_set_organization_status', { p_restaurant_id: restaurantId, p_active: active, p_reason: reason || null }),
  setSubscriptionStatus: (restaurantId, action, reason) => rpc('platform_owner_set_subscription_status', { p_restaurant_id: restaurantId, p_action: action, p_reason: reason || null }),
  changeSubscriptionPlan: (restaurantId, planId, reason) => rpc('platform_owner_change_subscription_plan', { p_restaurant_id: restaurantId, p_plan_id: planId, p_reason: reason || null }),
  extendTrial: (restaurantId, days) => rpc('platform_owner_extend_trial', { p_restaurant_id: restaurantId, p_days: days }),
  featureOverride: (restaurantId, feature, enabled, reason) => rpc('platform_owner_set_feature_override', { p_restaurant_id: restaurantId, p_feature_key: feature, p_enabled: enabled, p_reason: reason || null }),
  saveManualPaymentSettings: (settings) => rpc('platform_owner_save_manual_payment_settings', {
    p_company_name: settings.companyName || null,
    p_bank_name: settings.bankName || null,
    p_account_holder: settings.accountHolder || null,
    p_iban: settings.iban || null,
    p_currency: settings.currency || 'USD',
    p_instructions: settings.instructions || null,
    p_payment_reference_rules: settings.paymentReferenceRules || null,
    p_is_active: Boolean(settings.isActive),
  }),
  savePlan: (plan) => rpc('platform_owner_upsert_plan', {
    p_plan_id: plan.id,
    p_display_name: plan.displayName || null,
    p_description: plan.description || null,
    p_monthly_price_cents: Number(plan.monthlyPriceCents || 0),
    p_yearly_price_cents: Number(plan.yearlyPriceCents || 0),
    p_currency: plan.currency || 'USD',
    p_billing_period_months: Number(plan.billingPeriodMonths || 1),
    p_trial_days: Number(plan.trialDays || 0),
    p_original_price_cents: Number(plan.originalPriceCents || 0),
    p_feature_flags: plan.featureFlags || [],
    p_limits: plan.limits || {},
    p_is_active: Boolean(plan.isActive),
    p_is_public: Boolean(plan.isPublic),
    p_sort_order: Number(plan.sortOrder || 0),
  }),
  saveModule: (module) => rpc('platform_owner_save_module', {
    p_feature_key: module.featureKey,
    p_display_name: module.displayName,
    p_category: module.category,
    p_enabled: Boolean(module.enabled),
    p_description: module.description || null,
    p_sort_order: Number(module.sortOrder || 0),
  }),
  saveTenantFeatureOverride: (override) => rpc('platform_owner_set_tenant_feature_override', {
    p_restaurant_id: override.restaurantId,
    p_feature_key: override.featureKey,
    p_enabled: Boolean(override.enabled),
    p_reason: override.reason || null,
    p_limit_overrides: override.limitOverrides || {},
    p_starts_at: override.startsAt || null,
    p_ends_at: override.endsAt || null,
  }),
  savePlatformSettings: (settings) => rpc('platform_owner_save_settings', { p_settings: settings || {} }),
  archiveUser: (userId, reason) => rpc('platform_owner_archive_user', { p_user_id: userId, p_reason: reason || null }),
  anonymizeUser: (userId, confirmation, reason) => rpc('platform_owner_anonymize_user', { p_user_id: userId, p_confirmation: confirmation, p_reason: reason || null }),
  savePromotion: (promotion) => rpc('platform_owner_save_promotion', {
    p_id: promotion.id || null,
    p_name: promotion.name || null,
    p_plan_id: promotion.planId || null,
    p_percent_off: promotion.percentOff ? Number(promotion.percentOff) : null,
    p_fixed_amount_cents: promotion.fixedAmountCents ? Number(promotion.fixedAmountCents) : null,
    p_starts_at: promotion.startsAt || null,
    p_ends_at: promotion.endsAt || null,
    p_max_redemptions: promotion.maxRedemptions ? Number(promotion.maxRedemptions) : null,
    p_first_time_only: Boolean(promotion.firstTimeOnly),
    p_coupon_code: promotion.couponCode || null,
    p_is_active: Boolean(promotion.isActive),
  }),
  paymentProofUrl: async (objectKey) => {
    if (!objectKey) throw new Error('PAYMENT_PROOF_NOT_AVAILABLE');
    const { data, error } = await supabase.storage.from('payment-proofs').createSignedUrl(objectKey, 60);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error('PAYMENT_PROOF_URL_UNAVAILABLE');
    return data.signedUrl;
  },
};
