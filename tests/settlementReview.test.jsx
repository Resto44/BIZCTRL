// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import PurchaseInvoiceList from '../src/components/purchases/PurchaseInvoiceList';
import DebtCard from '../src/components/debts/DebtCard';
import { supplierReviewReason } from '../src/lib/purchaseRecognition';
import { debtNeedsReview } from '../src/lib/debtHistoryReview';

const ctx = vi.hoisted(() => ({lang:'en',currency:'SAR'}));
vi.mock('@/lib/LanguageContext', () => ({useLanguage:()=>ctx}));
vi.mock('@/lib/AuthContext', () => ({useAuth:()=>({user:{id:'qa'}})}));
vi.mock('@/lib/RoleContext', () => ({ROLES:{OWNER:'owner'},useRole:()=>({role:'owner'})}));
vi.mock('@/api/supabaseClient', () => ({supabase:{}}));
const invoice = {id:'i',supplier_id:'s',restaurant_id:'r',branch_id:'b',currency:'SAR',
  status:'partial',approval_status:'approved',total_amount:100,paid_amount:99.99};
const list = row => renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>
  <PurchaseInvoiceList invoices={[row]} onPayInvoice={vi.fn()}/>
</QueryClientProvider>);
describe('Settlement review',()=>{
  it.each([['en','Marked paid'],['fa','وضعیت پرداخت کامل'],['ar','الفاتورة مسددة']])('flags a short receipt in %s without offering payment',(lang,label)=>{
    ctx.lang=lang;
    const html=list({...invoice,status:'paid'});
    expect(html).toContain(label);
    expect(html).not.toMatch(/>Pay<|>پرداخت<|>دفع</);
  });
  it('shows one halala remaining in the invoice currency',()=>{
    ctx.lang='en';
    const html=list({...invoice,currency:'AED'});
    expect(html).toContain('AED 0.01');
    expect(html).not.toContain('invoice-review-reason');
  });
  it('separates full, excess and unapproved payments',()=>{
    expect(supplierReviewReason({...invoice,paid_amount:100})).toBe('partial');
    expect(supplierReviewReason({...invoice,paid_amount:101})).toBe('overpaid');
    expect(supplierReviewReason({...invoice,paid_amount:101,approval_status:'rejected'})).toBeNull();
  });
  it('withholds the payment button for inconsistent debt but keeps the verified debt payable',()=>{
    ctx.lang='en';
    const debt={...invoice,type:'receivable',party_type:'customer',remaining_amount:0.01};
    expect(renderToStaticMarkup(<DebtCard debt={debt}/>)).toContain('Record Payment');
    const blocked=renderToStaticMarkup(<DebtCard debt={{...debt,remaining_amount:75}}/>);
    expect(blocked).toContain('Check the principal');
    expect(blocked).not.toContain('Record Payment');
    const missing=renderToStaticMarkup(<DebtCard debt={{...debt,remaining_amount:null,due_date:'invalid'}}/>);
    expect(missing).toContain('—');
    expect(missing).not.toContain('Record Payment');
    expect(debtNeedsReview({...debt,status:'paid'})).toBe(true);
    expect(debtNeedsReview({...debt,paid_amount:-1,remaining_amount:101})).toBe(true);
  });
});
