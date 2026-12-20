import { financialPortalRows } from '../src/lib/financialPortalRows';
import { supplierInvoiceTotals, supplierInvoiceCurrencyTotals } from '../src/lib/portalReliability';
import { supplierInvoicePaymentEvidence } from '../src/lib/supplierInvoicePaymentEvidence';
import { historyPayments, debtNeedsReview } from '../src/lib/debtHistoryReview';
import { describe, expect, it } from 'vitest';
import { isRecognizedPurchase, supplierPaymentReview } from '../src/lib/purchaseRecognition';
import { supplierOutstandingAmount, canPaySupplierInvoice } from '../src/lib/supplierOpenPayables';
import { latestPostedCount, postedClosings, postedDrawerSummary } from '../src/lib/postedDrawerSummary';
import { computePurchaseKPIs, calculateSalesRevenue } from '../src/lib/helpers';
import { buildPurchaseInvoiceDocument } from '../src/lib/purchaseInvoicePdf';

const invoice = {id:'i', restaurant_id:'r', branch_id:'b', supplier_id:'s',
  date:'2026-12-15', total_amount:120, paid_amount:25, status:'partial'};
describe('Portal recognition contracts', () => {
  it.each(['pending','draft','rejected','voided'])('does not post %s approval as a partial purchase', approval_status => {
    const row={...invoice,approval_status};
    expect(isRecognizedPurchase(row)).toBe(false);
    expect(computePurchaseKPIs([row],'all',row.date,row.date).todayAmt).toBe(0);
    expect(supplierOutstandingAmount(row)).toBe(0);
    expect(canPaySupplierInvoice(row)).toBe(false);
    expect(buildPurchaseInvoiceDocument(row).status).not.toBe('approved');
  });
  it('retains legacy and auto approvals while excluding reversals',()=>{
    expect(supplierOutstandingAmount(invoice)).toBe(95);
    expect(isRecognizedPurchase({...invoice,approval_status:'auto_approved',status:'pending'})).toBe(true);
    expect(isRecognizedPurchase({...invoice,approval_status:'approved',status:'cancelled'})).toBe(false);
  });
  it('flags contradictory payment data without opening paid invoices',()=>{
    for(const row of [{...invoice, status:'paid'},{...invoice,paid_amount:121},{...invoice,paid_amount:120}]){
      expect(supplierPaymentReview(row)).toBe(true);
      expect(canPaySupplierInvoice(row)).toBe(false);
    }
    expect(supplierPaymentReview(invoice)).toBe(false);
  });
  it('keeps locked totals fixed and ignores drafts',()=>{
    const rows=postedClosings(['draft','finalized','locked'].map(closing_state=>({closing_state,restaurant_cash:50})));
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(calculateSalesRevenue(row,[{system_key:'cash',included_in_revenue:false}]).total).toBe(50);
  });
  it('keeps an explicit zero and separates offsetting variances',()=>{
    expect(postedDrawerSummary([{actual_cash:0,closing_cash:100,expected_cash:10},{actual_cash:20,expected_cash:10}]))
      .toMatchObject({cashDiff:0,cashShortage:10,cashOverage:10,reconcStatus:null});
    expect(postedDrawerSummary([{closing_cash:90,expected_cash:null}]).cashDiff).toBeNull();
    expect(postedDrawerSummary([{actual_cash:10.21,expected_cash:10.20}]).cashDiff).toBe(0.01);
  });
});

describe('Cross-report regression matrix with isolated records', () => {
  it('reconciles 1,000 posted sales without re-adding source detail or reviving a zero cash bucket', () => {
    const rows = Array.from({length:1000},(_,i)=>({
      closing_state:'finalized', restaurant_cash:i%10, cash:1000, restaurant_network:25,
      credit:5, custom_sources_total:2, sales_sources_json:JSON.stringify([{amount:25}]),
    }));
    const total = postedClosings([...rows,{closing_state:'draft',cash:500}])
      .reduce((sum,row)=>sum+calculateSalesRevenue(row).total,0);
    expect(total).toBe(36500);
  });
  it('keeps 100 invoice approvals and payables consistent across two branches', () => {
    const rows=Array.from({length:100},(_,i)=>({...invoice,branch:i%2?'a':'b',
      id:String(i),approval_status:i%4===0?'pending':'approved'}));
    expect(computePurchaseKPIs(rows,'a',invoice.date,invoice.date).todayAmt).toBe(6000);
    expect(computePurchaseKPIs(rows,'b',invoice.date,invoice.date).todayAmt).toBe(3000);
    expect(rows.reduce((s,r)=>s+supplierOutstandingAmount(r),0)).toBe(7125);
  });
  it('checks 50 positive, negative and zero drawer differences in cents',()=>{
    for(let n=-25;n<25;n++){
      const result=postedDrawerSummary([{expected_cash:50,actual_cash:(5000+n)/100}]);
      expect(result.cashDiff).toBe(n/100);
      expect(result.cashShortage).toBe(Math.max(0,-n)/100);
      expect(result.cashOverage).toBe(Math.max(0,n)/100);
    }
  });
});

it('keeps a zero drawer distinct from sales, missing counts and draft amounts',()=>{
  const rows = [
    { closing_state:'finalized', date:'2026-12-01', closing_cash:40 },
    { closing_state:'locked', date:'2026-12-02', closing_cash:0, restaurant_cash:120 },
    { closing_state:'draft', date:'2026-12-03', closing_cash:100 },
  ];
  expect(latestPostedCount(rows)).toBe(0);
  expect(latestPostedCount([{closing_state:'finalized',cash:10}])).toBeNull();
  expect(latestPostedCount([])).toBeNull();
});

it('distinguishes 50 legacy receivable markers from payments, refunds and other branches',()=>{
  for(let i=1;i<=50;i++) {
    const debt={id:String(i),branch_id:'a',type:'receivable',party_type:'customer',total_amount:i,paid_amount:0,remaining_amount:i};
    const marker={debt_id:debt.id,branch_id:'a',notes:'Credit sale',amount:-i};
    const keep=[{...marker,amount:i},{...marker,notes:'Credit sale refund'},{...marker,branch_id:'b'},{...marker,receipt_number:'r'},{...marker,amount:-i-1}];
    expect(historyPayments([debt],[marker,...keep])).toEqual(keep);
    expect(debtNeedsReview(debt)).toBe(false);
    expect(debtNeedsReview({...debt,paid_amount:i+1,remaining_amount:-1})).toBe(true);
    expect(debtNeedsReview({...debt,remaining_amount:0})).toBe(true);
  }
});

it('never offsets approved invoices with other credits or pending purchases',()=>{
  const rows=[invoice,{...invoice,paid_amount:180},{...invoice,approval_status:'pending'}];
  expect(supplierInvoiceTotals(rows)).toEqual({invoiced:240,paid:205,outstanding:95});
  expect(supplierInvoicePaymentEvidence(rows[2]).posted).toBe(false);
  expect(supplierInvoicePaymentEvidence(rows[1]).historyNeedsReview).toBe(true);
  expect(supplierInvoicePaymentEvidence(invoice,[{id:'p',invoice_id:'i',amount:25.01}]).historyNeedsReview).toBe(true);
});
it('requires scope, reads all pages in stable order and fails on partial data', async()=>{
  const rows=Array.from({length:1251},(_,id)=>({id}));
  const db={from:()=>db,select:()=>db,eq:(k,v)=>{expect([k,v]).toEqual(['restaurant_id','r']);return db},
    gte:()=>db,lte:()=>db,order:k=>{expect(k).toBe('id');return db},
    range:(start,end)=>({data:rows.slice(start,end+1)})};
  expect(()=>financialPortalRows(db,'daily_sales',null)).toThrow();
  expect(await financialPortalRows(db,'daily_sales','r','2026-01-01','2026-12-31')).toEqual(rows);
  db.range=start=>start?{error:new Error('offline')}:{data:rows.slice(0,500)};
  await expect(financialPortalRows(db,'daily_sales','r')).rejects.toThrow('offline');
});

it('matches owner open balances and isolates disputed paid invoices by currency', () => {
  const rows = [
    {...invoice, currency:'SAR'},
    {...invoice, currency:'SAR', status:'paid', paid_amount:0},
    {...invoice, currency:'SAR', status:'paid', paid_amount:130},
    {...invoice, currency:'USD', status:'paid', paid_amount:119.99},
    {...invoice, currency:'USD', approval_status:'pending'},
  ];
  expect(supplierInvoiceCurrencyTotals(rows)).toEqual([
    {currency:'SAR', invoiced:360, paid:155, outstanding:95, reviewAmount:120},
    {currency:'USD', invoiced:120, paid:119.99, outstanding:0, reviewAmount:0.01},
  ]);
  expect(rows.slice(1).some(canPaySupplierInvoice)).toBe(false);
});
