import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const read = path => readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
describe('ERP navigation performance contracts', () => {
  it('keeps PDF and summary modules off the Sales eager import path', () => {
    const s=read('pages/Sales.jsx');
    expect(s).not.toMatch(/^import.*from ['"]@\/lib\/exportUtils['"]/m);
    expect(s).toContain("await import('@/lib/exportUtils')");
    expect(s).toContain("await import('@/lib/salesInvoiceService')");
    for(const name of ['CustomerCollections','DailySummary','CashRegister','POSReconciliation'])
      expect(s).toContain("lazy(() => import('@/components/sales/"+name+"'))");
    expect(s).toContain('exportInFlight.current');
  });
  it('pauses dashboard reports when a cached workspace tab is hidden', () => {
    const s=read('pages/OwnerDashboard.jsx');
    expect(s).toContain('const enabled = !!(activeRestaurant?.id) && workspaceTabActive;');
    expect(s).toContain('useWorkspaceTabActive()');
    expect(s).toContain('useOwnerDashboardRealtime(activeRestaurant?.id, branches)');
  });
  it('does not request the optional credit item catalog until expanded, except existing items', () => {
    const s=read('components/sales/CustomerCreditSalesSource.jsx');
    expect(s).toContain('(invoiceItemsRequested || hasItemizedLines) && <CustomerCreditInvoiceItems');
    expect(s).toContain('if (event.currentTarget.open) setInvoiceItemsRequested(true)');
  });
});
