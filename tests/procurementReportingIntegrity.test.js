import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeProcurementKPIs, getOverdueInfo, readProcurementInvoices } from '../src/lib/procurementEngine';
import { supabase } from '@/api/supabaseClient';

vi.mock('@/api/supabaseClient', () => ({ supabase: { from: vi.fn() } }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('procurement reporting integrity', () => {
  const invoice = { date: '2026-12-06', status: 'partial', approval_status: 'approved', due_date: '2026-12-05', total_amount: '120.00', paid_amount: '20.00' };
  it('keeps credits separate from other payables and excludes future purchases from month to date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 6, 0, 1));
    const rows = [invoice, { ...invoice, total_amount: '10', paid_amount: '30' }, { ...invoice, status: 'cancelled' }, { ...invoice, date: '2027-01-01', status: 'paid' }];
    expect(computeProcurementKPIs(rows)).toMatchObject({ purchasesToday: 130, purchasesThisMonth: 130, overduePayables: 100, outstandingPayables: 100 });
    expect(getOverdueInfo(invoice).daysOverdue).toBe(1);
    expect(getOverdueInfo({ ...invoice, due_date: 'invalid' }).isOverdue).toBe(false);
  });
  it('reads every page within the selected restaurant and branch, and propagates read errors', async () => {
    const q = {select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn()};
    supabase.from.mockReturnValue(q);
    q.range.mockResolvedValueOnce({data: Array(500).fill(invoice)}).mockResolvedValueOnce({data:[invoice]});
    const scope = {restaurant_id:'restaurant-A', branch:'R01'};
    expect(await readProcurementInvoices(scope)).toHaveLength(501);
    expect(q.eq).toHaveBeenCalledWith('restaurant_id', 'restaurant-A');
    expect(q.eq).toHaveBeenCalledWith('branch','R01');
    expect(q.range).toHaveBeenLastCalledWith(500,999);
    q.range.mockResolvedValueOnce({error:new Error('unavailable')});
    await expect(readProcurementInvoices(scope)).rejects.toThrow('unavailable');
    expect(() => readProcurementInvoices({branch:'R01'})).toThrow('scope');
  });
});
