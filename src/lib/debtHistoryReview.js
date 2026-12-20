// Negative legacy sale markers mirror the original debt. Keep refunds and
// unmatched entries visible. Never alter the stored payment or debt.
const cents = n => n == null || n === '' || !Number.isFinite(Number(n)) ? NaN : Math.round(Number(n)*100);
export function debtNeedsReview(row) {
  const total = cents(row.total_amount), paid = cents(row.paid_amount), remaining = cents(row.remaining_amount);
  return total < 0 || paid < 0 || paid > total || remaining < 0 || total !== paid + remaining
    || (row.status === 'paid' && remaining !== 0);
}

export function historyPayments(debts, payments) {
  const index = new Map(debts.filter(d => d.id).map(d => [d.id,d]));
  return payments.filter(p => {
    const d = index.get(p.debt_id);
    if (!d || d.type !== 'receivable' || d.party_type !== 'customer' || p.receipt_number || p.request_id) return true;
    if (['restaurant_id','branch_id','customer_id'].some(key => p[key] && d[key] && p[key] !== d[key])) return true;
    return !(cents(p.amount) < 0 && cents(p.amount) === -cents(d.total_amount)
      && /\bcredit sale\b/i.test(p.notes || '') && !/refund|revers|cancel|return/i.test(p.notes || ''));
  });
}
