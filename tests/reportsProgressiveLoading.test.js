import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildReportPurchasedProducts, buildFullSalesAnalyticsReport } from '../src/lib/fullSalesAnalyticsReport.js';
const source=readFileSync(new URL('../src/pages/Reports.jsx',import.meta.url),'utf8');
describe('Report progressive loading',()=>{
 it('renders filters before the financial readiness gate and excludes PDF-only requests from initial reads',()=>{
  const core=source.slice(source.indexOf('const isLoading ='),source.indexOf('const hasReportError ='));
  expect(core).toContain('loadingSales || loadingPurchases || loadingExpenses');
  for(const optional of ['loadingInventory','loadingMovements','loadingDebts','loadingWallet','loadingDriverEntries','loadingPdfDrivers'])expect(core).not.toContain(optional);
  expect(source).not.toContain('if (isLoading) {');
  expect(source.indexOf('data-testid="sales-report-controls"')).toBeLessThan(source.indexOf('{!isLoading && !hasReportError && <>'));
  expect(source).toContain('const secondaryEnabled = readEnabled && !isLoading && !hasReportError;');
  expect(source).toContain('const readEnabled = hasScope && workspaceTabActive;');
  expect(source).toContain('q.in(\'closing_state\', [\'finalized\',\'locked\'])');
 });
 it('does not show unavailable secondary figures as zero or export incomplete PDF data',()=>{
  expect(source).toContain('!walletReady || walletError ? reportDataStatus(walletError)');
  expect(source).toContain('!operationsReady ? reportDataStatus(operationReadError)');
  expect(source).not.toMatch(/^import.*from ['"]@\/lib\/salesAnalyticsPdf['"]/m);
  const exportHandler=source.slice(source.indexOf('const handleGeneratePDF'),source.indexOf('// ── PDF button'));
  for(const key of ['walletOptions','inventoryOptions','movementOptions','debtOptions','driverEntriesOptions','pdfDriversOptions'])
   expect(exportHandler).toContain('queryClient.fetchQuery('+key+')');
  expect(exportHandler).toContain("import('@/lib/salesAnalyticsPdf')");
  expect(exportHandler).toContain('reportScopeRef.current !== reportScope');
  expect(exportHandler.indexOf('await Promise.all')).toBeLessThan(exportHandler.indexOf('await generateSalesAnalyticsPDF'));
  expect(exportHandler).toContain('if (pdfInFlight.current) return;');
 });
 it('preserves approved product aggregation, units and missing cost semantics',()=>{
  const range={from:'2026-11-01',to:'2026-11-30'};
  const purchases=[
   {date:'2026-11-30',approval_status:'approved',items:[{product_id:'p',product_name:'Rice',unit:'kg',quantity:2,unit_cost:5},{product_id:'p',product_name:'Rice',unit:'bag',quantity:1,line_total:30}]},
   {date:'2026-11-29',approval_status:'auto_approved',items:JSON.stringify([{product_id:'p',product_name:'Rice',unit:'kg',quantity:3,line_total:15}])},
   {date:'2026-11-29',approval_status:'pending',items:[{product_id:'p',product_name:'Rice',unit:'kg',quantity:100,line_total:100}]},
   {date:'2026-10-01',approval_status:'approved',items:[{product_id:'p',product_name:'Rice',unit:'kg',quantity:100,line_total:100}]},
  ];
  expect(buildReportPurchasedProducts(purchases,range)).toEqual([
   {id:JSON.stringify(['p','bag']),name:'Rice',unit:'bag',quantity:1,cost:30},
   {id:JSON.stringify(['p','kg']),name:'Rice',unit:'kg',quantity:5,cost:25},
  ]);
 });
});
