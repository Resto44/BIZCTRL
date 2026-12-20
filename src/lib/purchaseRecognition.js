// Recognition is independent of cash settlement. Retain the legacy fallback
// only for records without an explicit approval decision.
const key = value => String(value ?? '').trim().toLowerCase();
export function purchaseDecision(invoice) {
  const status = key(invoice?.status);
  const approval = key(invoice?.approval_status);
  if ([status, approval].some(v => ['cancelled','canceled','deleted','void','voided'].includes(v))) return 'cancelled';
  if ([status, approval].includes('rejected')) return 'rejected';
  if ([status, approval].includes('draft')) return 'draft';
  if (approval) return ['approved','auto_approved'].includes(approval) ? 'approved' : 'pending';
  if (['approved','paid','partial'].includes(status)) return 'approved';
  return status === 'pending' ? 'pending' : 'draft';
}
export const isRecognizedPurchase = invoice => purchaseDecision(invoice) === 'approved';

export function supplierReviewReason(invoice) {
  if (!isRecognizedPurchase(invoice)) return null;
  const total = Number(invoice.total_amount);
  const paid = Number(invoice.paid_amount ?? invoice.amount_paid ?? 0);
  if (invoice.total_amount == null || String(invoice.total_amount).trim() === '' ||
      !Number.isFinite(total) || !Number.isFinite(paid) || total < 0 || paid < 0) return 'invalid';
  const balance = Math.round(total * 100) - Math.round(paid * 100);
  const status = key(invoice.status);
  if (balance < 0) return 'overpaid';
  if (status === 'paid' && balance !== 0) return 'short';
  if (status === 'partial' && (balance === 0 || paid === 0)) return 'partial';
  return null;
}

export function supplierPaymentReview(invoice) {
  return supplierReviewReason(invoice) !== null;
}
