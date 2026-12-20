import { describe, expect, it } from 'vitest';
import { isRecognizedPurchase, supplierPaymentReview } from '../src/lib/purchaseRecognition';
import { supplierOutstandingAmount, canPaySupplierInvoice } from '../src/lib/supplierOpenPayables';
import { postedClosings, postedDrawerSummary } from '../src/lib/postedDrawerSummary';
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
