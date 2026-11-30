// Read-only presentation: legacy paid status is not evidence of Treasury movement.
const cents = value => {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
};
export function summarizePayrollWorkspace(rows = []) {
  const totals = {estimated:0, approved:0, outstanding:0, legacyPaid:0, treasuryPaid:0, treasuryOutstanding:0, legacyOutstanding:0, bonuses:0, deductions:0, advances:0, count:0};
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
      const remaining = Math.max(0,amount-paid);
      totals.outstanding += remaining;
      if (row.settlement_currency && row.branch_id) totals.treasuryOutstanding += remaining;
      else totals.legacyOutstanding += remaining;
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
    && (!term || [row.employee_name,row.branch,row.branch_label].some(value => String(value || '').toLocaleLowerCase().includes(term))));
}

// Historical finalized/paid rows retain their recorded branch, never the employee's current assignment.
export function payrollBranchScope(row, employee, branches = []) {
  const historical = row?._saved && ['finalized','paid'].includes(row.status);
  const source = historical ? row : employee || row;
  const id = source?.branch_id;
  const key = historical ? null : source?.branch;
  const match = id ? branches.find(b => b.id === id) : key ? branches.find(b => (b.key || b.branch_key) === key) : null;
  return {
    branch: match?.key || match?.branch_key || (historical ? '' : key || ''),
    branch_label: match?.label || match?.name || '',
    branch_unresolved: !match,
  };
}
