// Only compare minor units, including multiple source rows for the same debtor.
export function exceededCustomerCredit(rows) {
  const totals = new Map();
  for (const row of rows) {
    if (!row.customer_id || !(Number(row.amount) > 0)) continue;
    const key = String(row.customer_id);
    const group = totals.get(key) || { used: 0, limit: Infinity };
    group.used += Math.round(Number(row.amount) * 100);
    group.limit = Math.min(group.limit, Math.round((Number(row.available_credit) || 0) * 100));
    if (!Number.isSafeInteger(group.used) || !Number.isSafeInteger(group.limit) || group.used > group.limit) return row;
    totals.set(key, group);
  }
  return null;
}

export function priorShiftCount(rows, restaurantId, scope) {
  if (!restaurantId || !scope?.branch_id || !scope.date || !scope.shift) return 0;
  const ids = new Set();
  for (const row of rows) {
    if (!row.id || row.restaurant_id !== restaurantId || row.closing_state !== 'finalized') continue;
    if (row.branch_id ? row.branch_id !== scope.branch_id : !scope.branch || row.branch !== scope.branch) continue;
    if ((row.business_date || row.date) === scope.date && row.shift === scope.shift) ids.add(row.id);
  }
  return ids.size;
}

export function completeClosingAmount(value) {
  const raw = String(value ?? '');
  return /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(raw) &&
    Number.isSafeInteger(Math.round(Number(raw) * 100));
}

export function closingVariance(rows) {
  let shortage = 0, overage = 0;
  for (const row of rows) {
    if (row.closing_state !== 'finalized') continue;
    const cents = Math.round(Number(row.cash_difference ?? 0) * 100);
    if (cents < 0) shortage -= cents;
    if (cents > 0) overage += cents;
  }
  return { cashShortage: shortage / 100, cashOverage: overage / 100 };
}

export function inSummaryBranch(row, branch, branchId) {
  if (branch === 'all') return true;
  if (!branchId || !branch) return false;
  return row.branch_id ? row.branch_id === branchId : (row.branch_key ?? row.branch) === branch;
}

// Allocate only what the finalized network total supports. Source payments
// without a device must not be attributed to an arbitrary card terminal.
export function networkSummary(rows) {
  const totals = new Map();
  const add = (id, cents) => {
    if (cents > 0) totals.set(id, (totals.get(id) || 0) + cents);
  };
  for (const sale of rows) {
    if (sale.closing_state !== 'finalized') continue;
    const total = Math.round(Number(sale.restaurant_network ?? sale.network ?? 0) * 100);
    let entries = sale.pos_entries_json;
    if (typeof entries === 'string') {
      try { entries = JSON.parse(entries); } catch { entries = null; }
    }
    const parts = (Array.isArray(entries) ? entries : []).map(e => ({
      id: e?.network_account_id || e?.device_id || 'unassigned',
      amount: Math.round(Number(e?.amount) * 100),
    })).filter(e => e.amount > 0);
    const allocated = parts.reduce((sum, e) => sum + e.amount, 0);
    if (!parts.length) add(sale.restaurant_network_account_id || 'unassigned', total);
    else if (allocated > total) add('unassigned', total);
    else {
      parts.forEach(e => add(e.id, e.amount));
      add('unassigned', total - allocated);
    }
  }
  return Object.fromEntries(Array.from(totals, ([id, cents]) => [id, cents / 100]));
}

export function networkDifference(actual, expected) {
  if (!completeClosingAmount(actual)) return null;
  return (Math.round(Number(actual) * 100) - Math.round(expected * 100)) / 100;
}
