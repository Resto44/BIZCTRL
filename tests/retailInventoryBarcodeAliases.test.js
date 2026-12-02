import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scanInventoryStock } from '@/lib/retailInventory';

const store = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/api/supabaseClient', () => ({ supabase: store }));
const context = { p_restaurant_id:'tenant-a', p_branch_id:'branch-a', p_warehouse_id:'warehouse-a' };
let query;
beforeEach(() => {
  vi.clearAllMocks();
  query = { select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(), or:vi.fn().mockReturnThis(), order:vi.fn().mockReturnThis(),
    range:vi.fn().mockResolvedValue({ data:[{ product_id:'product-a' }], count:1, error:null }) };
  store.from.mockReturnValue(query);
});
describe('scoped inventory barcode lookup', () => {
  it('preserves tenant, branch and warehouse filters and matches valid camera UPC/EAN aliases once', async () => {
    expect(await scanInventoryStock({ ...context, p_query:'036000291452' })).toEqual({ rows:[{ product_id:'product-a' }], total:1 });
    expect(store.from).toHaveBeenCalledWith('retail_inventory_stock');
    expect(query.eq.mock.calls).toEqual([['restaurant_id','tenant-a'],['branch_id','branch-a'],['warehouse_id','warehouse-a']]);
    expect(query.or.mock.calls).toEqual([['barcode.eq."00036000291452",barcode.eq."0036000291452",barcode.eq."036000291452",sku.eq."036000291452"']]);
  });
  it('uses GS1 product identity without adding the lot or SKU aliases to the query', async () => {
    await scanInventoryStock({ ...context, p_query:'(01)00036000291452(10)LOT-A' });
    expect(query.or.mock.calls).toEqual([['barcode.eq."00036000291452",barcode.eq."0036000291452",barcode.eq."036000291452"']]);
  });
  it('does not expand an invalid-check-digit code and refuses invalid GS1 or missing scope', async () => {
    await scanInventoryStock({ ...context, p_query:'036000291453' });
    expect(query.or.mock.calls).toEqual([['barcode.eq."036000291453",sku.eq."036000291453"']]);
    await expect(scanInventoryStock({ ...context, p_query:'(01)00036000291453' })).rejects.toThrow('Invalid GTIN check digit');
    await expect(scanInventoryStock({ p_query:'036000291452' })).rejects.toThrow('Invalid barcode or inventory scope.');
    expect(store.from).toHaveBeenCalledTimes(1);
  });
});
