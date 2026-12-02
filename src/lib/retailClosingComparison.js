// Comparison only. Never treat an absent source as zero or feed this into accounting totals.
export function compareRetailClosing({ restaurantId, branchId, day, receipts, closings, closingRevenue }) {
  const scoped = (row, column) => String(row.restaurant_id) === String(restaurantId)
    && String(row.branch_id) === String(branchId) && row[column] === day;
  if (!restaurantId || !branchId || !day) throw new Error('A business, branch and day are required');
  const seenReceipts = new Set();
  const seenClosings = new Set();
  let posMinor = 0;
  let closingMinor = 0;
  const minor = (value) => {
    if (value == null || value === '' || !Number.isSafeInteger(Math.round(Number(value) * 100))) {
      throw new Error('Invalid reconciliation amount');
    }
    return Math.round(Number(value) * 100);
  };
  for (const row of receipts) {
    if (!scoped(row, 'business_date') || !['posted', 'approved'].includes(row.status)
      || !['sale','refund','void'].includes(row.transaction_type) || !row.id || seenReceipts.has(row.id)) continue;
    seenReceipts.add(row.id);
    posMinor += (row.transaction_type === 'sale' ? 1 : -1) * minor(row.net_total);
  }
  for (const row of closings) {
    if (!scoped(row, 'date') || row.closing_state !== 'finalized' || !row.id || seenClosings.has(row.id)) continue;
    seenClosings.add(row.id);
    closingMinor += minor(closingRevenue(row));
  }
  const posCount = seenReceipts.size;
  const closingCount = seenClosings.size;
  const difference = posCount && closingCount ? (posMinor - closingMinor) / 100 : null;
  return { pos: posCount ? posMinor / 100 : null, closing: closingCount ? closingMinor / 100 : null,
    posCount, closingCount, difference,
    state: difference != null ? (difference === 0 ? 'equal' : 'different') : posCount ? 'missingClosing' : closingCount ? 'missingPos' : 'missingBoth' };
}
