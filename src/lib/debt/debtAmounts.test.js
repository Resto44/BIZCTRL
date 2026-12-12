import { describe, expect, it } from 'vitest';
import { debtAmounts } from './debtAmounts';

describe('debt entry and invoice preview', () => {
  it.each([['20', '21'], ['4.02', '4.03'], ['0', '0'], ['3', '-1'], ['3', '1.005'], ['1', 'invalid'], ['90071992547409.93', '1']])(
    'rejects total %s with payment %s',
    (total, paid) => expect(debtAmounts(total, paid)).toBeNull(),
  );

  it('computes partial balances in minor units', () => {
    expect(debtAmounts('0.30', '.10')).toEqual({
      total_amount: 0.3, paid_amount: 0.1, remaining_amount: 0.2, status: 'partial',
    });
  });

  it('distinguishes blank and full payments', () => {
    expect(debtAmounts(12, '')).toMatchObject({ remaining_amount: 12, status: 'open' });
    expect(debtAmounts('12.00', 12)).toMatchObject({ remaining_amount: 0, status: 'paid' });
  });
});
