// Read-only presentation: legacy paid status is not evidence of Treasury movement.
const cents = value => {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
};
export function summarizePayrollWorkspace(rows = []) {
  const totals = {estimated:0, approved:0, outstanding:0, legacyPaid:0, treasuryPaid:0, bonuses:0, deductions:0, advances:0, count:0};
  for (const row of rows) {
    if (!row) continue;
    totals.count++;
    const amount = cents(row.final_salary);
    if (row._saved && row.status === 'paid') {
      totals.approved += amount;
      if (row.settlement_currency) totals.treasuryPaid += cents(row.treasury_paid_amount);
      else totals.legacyPaid += amount;
    } else if (row._saved && row.status === 'finalized') {
      totals.approved += amount;
      const paid = row.settlement_currency ? cents(row.treasury_paid_amount) : 0;
      totals.treasuryPaid += paid;
      totals.outstanding += Math.max(0,amount-paid);
    } else {
      totals.estimated += amount;
    }
    totals.bonuses += cents(row.bonuses);
    totals.deductions += cents(row.deductions);
    totals.advances += cents(row.advances);
  }
  return Object.fromEntries(Object.entries(totals).map(([key,value]) => [key,key==='count'?value:value/100]));
}
export function filterPayrollWorkspace(rows, search, status) {
  const term = String(search || '').trim().toLocaleLowerCase();
  return rows.filter(row => (status === 'all' || (row.status || 'draft') === status)
    && (!term || [row.employee_name,row.branch].some(value => String(value || '').toLocaleLowerCase().includes(term))));
}
