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

export function supplierPaymentReview(invoice) {
  if (!isRecognizedPurchase(invoice)) return false;
  const total = Number(invoice.total_amount);
  const paid = Number(invoice.paid_amount ?? invoice.amount_paid ?? 0);
  if (invoice.total_amount == null || invoice.total_amount === '' || !Number.isFinite(total) || !Number.isFinite(paid)) return true;
  const balance = Math.round(total * 100) - Math.round(paid * 100);
  const status = key(invoice.status);
  return paid < 0 || balance < 0 || (status === 'paid' && balance !== 0)
    || (status === 'partial' && (balance === 0 || paid === 0));
}
