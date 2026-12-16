import { dailyClosingDefaults } from './CashReconciliationLedger';
import { driverSourceEntryAmounts } from '../salesSourceClosingLifecycle';

export function canResumeClosing(record) {
  return Boolean(record?.id && ['draft', 'ready'].includes(record.closing_state));
}

// Whitelist session context only. The server resolves opening cash from the
// verified predecessor, and the remounted form creates a new session UUID.
export function afterClosing(saved) {
  if (!saved?.id || saved.closing_state !== 'finalized') return null;
  return dailyClosingDefaults({
    date: saved.business_date || saved.date, branch: saved.branch, branchId: saved.branch_id,
    shift: saved.shift, cashierId: saved.cashier_id || saved.cashier_employee_id,
    cashierName: saved.cashier_name,
  });
}

export function driverBucketAmount(entry, bucket) {
  const amounts = driverSourceEntryAmounts(entry);
  return bucket === 'cash' ? amounts.cash : bucket === 'network' ? amounts.network : 0;
}
