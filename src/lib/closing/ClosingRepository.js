import { supabase } from '@/api/supabaseClient';

function newRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : value;
  } catch {
    // Preserve malformed legacy values so the server returns its typed
    // SALES_CLOSING_PAYLOAD_INVALID response instead of silently dropping data.
    return value;
  }
}

export function normalizeClosingPayload(payload, requestId) {
  const actualCash = payload.actual_cash ?? payload.actualCash ?? null;
  return {
    ...payload,
    request_id: requestId,
    business_date: payload.business_date || payload.date,
    actual_cash: actualCash === '' ? null : actualCash,
    // The transactional RPC consumes JSON arrays. Older callers may still carry
    // serialized values, so normalize them at the one persistence boundary.
    sales_sources_json: normalizeJsonArray(payload.sales_sources_json),
    payment_reconciliation_json: normalizeJsonArray(payload.payment_reconciliation_json),
    credit_entries_json: normalizeJsonArray(payload.credit_entries_json),
  };
}

const BUSINESS_MESSAGES = {
  CLOSING_POSTED_READ_ONLY: 'This closing was already posted. Check history before opening a new session.',
  SALES_CLOSING_SESSION_CHANGED: 'Another closing was saved. Reload the drawer balance before confirming this session.',
  SALES_CLOSING_HAS_LATER_SESSION: 'A later closing uses this drawer balance. Open a new session instead of changing the earlier count.',
  SHORTAGE_ATOMIC_SETTLEMENT_NOT_CONFIRMED: 'The server could not confirm the selected shortage settlement. No closing was committed.',
  SHORTAGE_WALLET_INSUFFICIENT: 'The selected wallet balance changed. Refresh balances and select another eligible source.',
  SHORTAGE_OWNER_WALLET_CHECK_REQUIRED: 'Verify the owner wallet balance before selecting external cash.',
  SHORTAGE_ALREADY_SETTLED_OR_PARTIAL: 'This shortage already has a settlement. Open Closing History before retrying.',
  SHORTAGE_AMOUNT_CHANGED: 'The shortage amount changed. Reload the closing before confirming the settlement.',
  SHORTAGE_SCOPE_OR_AMOUNT_CHANGED: 'The shortage no longer matches the verified closing. Reload the closing.',
  SHORTAGE_DATE_REVIEW_REQUIRED: 'Historical shortage funding requires an accounting review.',
  SHORTAGE_WALLET_SCOPE_INVALID: 'The selected wallet is not valid for this branch and business.',
  SHORTAGE_CURRENCY_CHANGED: 'The wallet currency no longer matches the business currency.',
  CLOSING_FUNDING_PENDING_RETRY: 'The previous confirmation is pending. Keep the original amounts and retry to avoid a duplicate transfer.',
  CLOSING_FUNDING_PREVIEW_CHANGED: 'The cash ledger changed. No wallet debit was saved. Reload the cash ledger and choose the wallet again.',
  CLOSING_FUNDING_INSUFFICIENT_BALANCE: 'The selected wallet has insufficient funds. Choose the other wallet or add funds.',
  CLOSING_FUNDING_CLOSED_PERIOD: 'A later shift is finalized. Open the current shift; this historical period cannot receive new funding.',
  CLOSING_OPEN_EXISTING: 'Open the existing closing for this date and shift before confirming funding.',

  SALES_CLOSING_AUTH_REQUIRED: 'Your session has expired. Sign in again before saving the Closing.',
  SALES_CLOSING_SCOPE_REQUIRED: 'Select the business, branch, date, shift, and cashier before saving the Closing.',
  SALES_CLOSING_BRANCH_CONTEXT_INVALID: 'The active branch is unavailable. Reload the authorized branch context before saving the Closing.',
  SALES_CLOSING_BRANCH_CONTEXT_MISMATCH: 'The Closing belongs to a different branch than the active branch. Reload the Closing context before saving.',
  SALES_CLOSING_PERMISSION_DENIED: 'You do not have permission to change this Closing.',
  SALES_CLOSING_STATE_INVALID: 'This Closing cannot be saved in its current state.',
  SALES_CLOSING_ACTUAL_CASH_REQUIRED: 'Actual cash is required before finalizing this Closing.',
  SALES_CLOSING_ACTUAL_CASH_INVALID: 'Enter the physically counted cash as zero or a positive amount with up to two decimal places.',
  SALES_CLOSING_OPENING_RECONCILIATION_REQUIRED: 'The opening drawer balance is not verified. Ask the owner to verify the physical opening count before closing.',
  SALES_CLOSING_CASH_LEDGER_OVERDRAWN: 'Expected drawer cash is negative. Reconcile posted cash movements and missing funding before closing.',
  SALES_CLOSING_UNPOSTED_OWNER_CASH_DENIED: 'Record owner funding through the authorized cash ledger. An unposted amount cannot be added to this Closing.',
  SALES_CLOSING_VARIANCE_NOTE_REQUIRED: 'Add a cash variance note before finalizing this Closing.',
  SALES_CLOSING_MANAGER_APPROVAL_REQUIRED: 'Manager approval is required for this cash variance.',
  SALES_CLOSING_FINALIZED_REQUIRED: 'Finalize the Closing before recording an owner settlement payment.',
  SALES_CLOSING_OWNER_SETTLEMENT_DENIED: 'Only an authorized manager or owner can record this owner settlement payment.',
  SALES_CLOSING_OWNER_SETTLEMENT_NOT_REQUIRED: 'No unpaid owner settlement is required for this Closing.',
  SALES_CLOSING_PAYLOAD_INVALID: 'The Closing details could not be processed. Review the entered sales sources and customer credit entries, then try again.',
  SALES_CLOSING_CREDIT_CUSTOMER_REQUIRED: 'Select an active Customer Master customer for every Today Credit amount.',
  SALES_CLOSING_CREDIT_CUSTOMER_INVALID: 'One or more selected credit customers are no longer active or do not belong to this branch.',
  SALES_CLOSING_CREDIT_LIMIT_EXCEEDED: 'Credit limit exceeded. Correct the Today Credit amount or perform an authorized manager override.',
  SALES_CLOSING_CREDIT_FINALIZED_IMMUTABLE: 'This shift already has posted customer credit. Open Closing History; a new closing cannot replace an existing customer debt.',
  SALES_CLOSING_CREDIT_OVERRIDE_DENIED: 'Only an authorized manager or owner can approve a credit-limit override.',
  SALES_CLOSING_VERSION_IMMUTABLE: 'The finalized Closing snapshot could not be created safely. Reload the Closing and try again.',
  CLOSING_NETWORK_ACCOUNT_INVALID: 'Choose an active Network Management account for each card amount in this branch.',
  CLOSING_NETWORK_AMOUNT_INVALID: 'Card amounts must be non-negative with at most two decimals.',
  CLOSING_NETWORK_ENTRIES_INVALID: 'Reload and review the network rows before saving.',
  SALES_CLOSING_FINALIZED_DRAFT_DENIED: 'This shift is already finalized. Open its record from Closing History to review it; a finalized closing cannot be overwritten as a draft.',
  CLOSING_ALREADY_EXISTS: 'An active draft Closing already exists for this branch, date, shift, and cashier.',
};

function resolveClosingErrorCode(error) {
  const technicalMessage = String(error?.message || '');
  const knownCode = Object.keys(BUSINESS_MESSAGES).find((code) => technicalMessage.includes(code));
  return knownCode || error?.code || 'CLOSING_SAVE_FAILED';
}

export function createClosingSaveError(error, requestId) {
  const code = resolveClosingErrorCode(error);
  /** @type {Error & {code?:string,details?:string|null,request_id?:string,requestId?:string,userMessage?:string}} */
  const structuredError = new Error(error?.message || 'Sales Closing save failed.');
  structuredError.name = 'ClosingSaveError';
  structuredError.code = code;
  structuredError.details = error?.details || error?.hint || error?.message || null;
  structuredError.request_id = requestId;
  structuredError.requestId = requestId;
  structuredError.userMessage = BUSINESS_MESSAGES[code]
    || 'The Closing service could not complete this request. Please retry using the reference shown below.';
  return structuredError;
}

export function closingErrorDetails(error) {
  if (!error) return null;
  return {
    code: error.code || 'CLOSING_SAVE_FAILED',
    message: error.message || 'Sales Closing save failed.',
    details: error.details || null,
    request_id: error.request_id || error.requestId || null,
  };
}

/**
 * Executes the sole persistence path for a Sales Closing. The server performs
 * permission checks, calculates final totals, writes source snapshots and audit
 * records, and treats the request ID as an idempotency key.
 */
const pendingFundedClosings = new Map();
function stableFundingPayload(payload) {
  const { request_id, finalized_at, closing_audit, ...stable } = payload;
  return JSON.stringify(stable);
}
export async function saveClosingSession({ payload, closingId = null, requestId = newRequestId() }) {
  let normalizedPayload = normalizeClosingPayload(payload, requestId);
  const pendingKey = `atomic-closing:${payload.restaurant_id}:${payload.branch_id}:${payload.date}:${payload.shift}:${payload.cashier_id}:${closingId || 'new'}`;
  let pending = pendingFundedClosings.get(pendingKey);
  try { pending ||= JSON.parse(sessionStorage.getItem(pendingKey)); } catch { /* Storage may be unavailable. */ }
  if (pending) {
    if (stableFundingPayload(pending.payload) !== stableFundingPayload(normalizedPayload)) {
      throw createClosingSaveError({message:'CLOSING_FUNDING_PENDING_RETRY'},pending.requestId);
    }
    requestId = pending.requestId;
    normalizedPayload = pending.payload;
  }
  const clearPending = () => { pendingFundedClosings.delete(pendingKey); try { sessionStorage.removeItem(pendingKey); } catch { /* Optional storage. */ } };
  if (normalizedPayload.wallet_funding || normalizedPayload.counted_shortage_funding) {
    const frozen = { payload: normalizedPayload, requestId };
    pendingFundedClosings.set(pendingKey,frozen);
    try { sessionStorage.setItem(pendingKey,JSON.stringify(frozen)); } catch { /* In-memory retry remains available. */ }
  }
  try {
    const rpcName = normalizedPayload.closing_state === 'finalized'
      ? (normalizedPayload.counted_shortage_funding ? 'erp_finalize_sales_closing_with_selected_shortage' : normalizedPayload.wallet_funding ? 'erp_finalize_sales_closing_with_funding' : 'erp_finalize_sales_closing')
      : 'erp_save_sales_closing_draft';
    const { data, error } = await supabase.rpc(rpcName, {
      p_payload: normalizedPayload,
      p_closing_id: closingId,
      p_request_id: requestId,
    });
    if (error) throw error;
    if (!data?.closing) throw new Error('The closing server did not return a saved record.');
    clearPending();
    return {
      ...data.closing,
      _idempotent: Boolean(data.idempotent),
      _finalizedTransition: Boolean(data.finalized_transition),
      _requestId: requestId,
    };
  } catch (error) {
    if (['P0001','42501','23514','22003','22P02'].includes(error.code)) clearPending();
    const structuredError = createClosingSaveError(error, requestId);
    console.error('[ClosingRepository] Sales Closing save failed', closingErrorDetails(structuredError));
    throw structuredError;
  }
}


/** Posts an owner settlement only after a finalized shortage has created a payable. */
export async function recordClosingOwnerPayment({ closingId, requestId = newRequestId() }) {
  try {
    const { data, error } = await supabase.rpc('erp_record_sales_closing_owner_payment', {
      p_closing_id: closingId,
      p_request_id: requestId,
    });
    if (error) throw error;
    return data;
  } catch (error) {
    const structuredError = createClosingSaveError(error, requestId);
    console.error('[ClosingRepository] Owner settlement payment failed', closingErrorDetails(structuredError));
    throw structuredError;
  }
}

export function closingSaveErrorMessage(error) {
  if (error?.userMessage) return error.userMessage;
  const code = resolveClosingErrorCode(error);
  return BUSINESS_MESSAGES[code]
    || 'The Closing service could not complete this request. Please retry using the reference shown below.';
}

export const closingRepository = {
  saveClosingSession,
  recordClosingOwnerPayment,
  closingSaveErrorMessage,
  closingErrorDetails,
};

export default closingRepository;
