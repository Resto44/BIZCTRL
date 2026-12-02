import { describe, it, expect } from 'vitest';
import { compareRetailClosing } from '../src/lib/retailClosingComparison';

const scope = { restaurant_id: 'tenant', branch_id: 'branch' };
const day = '2026-12-01';
const receipt = (id, amount, transaction_type = 'sale', changes = {}) =>
  ({ ...scope, id, business_date: day, net_total: amount, status: 'posted', transaction_type, ...changes });
const close = (id, amount, changes = {}) =>
  ({ ...scope, id, date: day, amount, closing_state: 'finalized', ...changes });
const compare = (receipts, closings) => compareRetailClosing({
  restaurantId: 'tenant', branchId: 'branch', day, receipts, closings, closingRevenue: (row) => row.amount,
});
describe('Retail comparison (not accounting)', () => {
  it('counts a receipt once, subtracts posted refunds and approved voids and excludes pending rows', () => {
    const sale = receipt('sale', 100.11);
    const refund = receipt('refund', 20.03, 'refund', { status: 'approved' });
    const voided = receipt('void', 5.02, 'void', { status: 'approved' });
    expect(compare([sale, sale, refund, voided, receipt('pending', 10, 'refund', { status: 'pending' })],
      [close('c1', 70.06), close('c1', 70.06)]))
      .toMatchObject({ pos: 75.06, closing: 70.06, posCount: 3, closingCount: 1, difference: 5, state: 'different' });
  });
  it('distinguishes a documented zero and a genuinely missing record', () => {
    expect(compare([receipt('s', 0)], [close('c', 0)])).toMatchObject({ difference: 0, state: 'equal' });
    expect(compare([receipt('s', 0)], [])).toMatchObject({ pos: 0, closing: null, difference: null, state: 'missingClosing' });
    expect(compare([], [close('c', 0)])).toMatchObject({ pos: null, closing: 0, difference: null, state: 'missingPos' });
    expect(compare([], [])).toMatchObject({ pos: null, closing: null, difference: null, state: 'missingBoth' });
  });
  it('does not attribute drafts, other tenants, branches, or dates to the selected scope', () => {
    expect(compare([
      receipt('s1', 10, 'sale', { branch_id: 'other' }),
      receipt('s2', 10, 'sale', { restaurant_id: 'other' }),
      receipt('s3', 10, 'sale', { business_date: '2026-12-02' }),
    ], [close('c1', 80, { branch_id: null }), close('c2', 20, { closing_state: 'draft' }),
      close('c3', 40, { restaurant_id: 'other' })])).toMatchObject({ state: 'missingBoth' });
  });
});
