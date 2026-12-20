import { supplierOutstandingAmount } from './supplierOpenPayables.js';
import { isRecognizedPurchase } from './purchaseRecognition.js';

export function supplierPortalPosted(row) {
  // Reports can receive projected rows with neither status field.
  return (!row.status && !row.approval_status) || isRecognizedPurchase(row);
}
export function portalAccountState(user) {
  if (!user) return 'signed-out';
  const states=[user.status,user.approval_status].map(value=>String(value||'').toLowerCase());
  if(user.is_active===false || states.some(value=>['suspended','rejected','disabled','archived'].includes(value))) return 'blocked';
  return states.includes('pending')?'pending':'ready';
}
export function portalTreasuryMovement(rows) {
  return rows.reduce((result,row)=>{
    const amount=Number(row.amount)||0;
    const signed=row.direction==='out'?-Math.abs(amount):amount;
    if(signed<0)result.outflow-=signed;else result.inflow+=signed;
    result.net+=signed;return result;
  },{inflow:0,outflow:0,net:0});
}
export function supplierInvoiceTotals(rows) {
  let invoiced=0, paid=0, outstanding=0;
  for (const row of rows.filter(supplierPortalPosted)) {
    const face=Math.round((Number(row.total_amount)||0)*100);
    const payment=row.paid_amount==null && row.status==='paid' ? face : Math.round((Number(row.paid_amount)||0)*100);
    invoiced+=face;
    paid+=payment;
    outstanding+=Math.max(0,face-payment);
  }
  return {invoiced:invoiced/100,paid:paid/100,outstanding:outstanding/100};
}
export async function readAllPortalRows(queryFactory,pageSize=500) {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error('Invalid page size');
  const rows=[];
  for(let offset=0;;offset+=pageSize){
    const {data,error}=await queryFactory().range(offset,offset+pageSize-1);
    if(error)throw error;
    if (!Array.isArray(data)) throw new Error('Invalid portal data response');
    const page=data;rows.push(...page);
    if(page.length<pageSize)return rows;
  }
}

// Never combine different currencies into a single apparent balance.
export function supplierInvoiceCurrencyTotals(rows) {
  const groups = new Map();
  for (const row of rows) {
    const currency = row.currency || 'Unspecified currency';
    if (!groups.has(currency)) groups.set(currency, []);
    groups.get(currency).push(row);
  }
  return [...groups].map(([currency, invoices]) => {
    const totals = supplierInvoiceTotals(invoices);
    // A paid flag with a short receipt requires reconciliation, never another payment.
    // Keep projected rows without status fields on the legacy reporting path.
    const openCents = invoices.reduce((sum, row) => {
      const amount = row.status || row.approval_status
        ? supplierOutstandingAmount(row) : supplierInvoiceTotals([row]).outstanding;
      return sum + Math.round(amount * 100);
    }, 0);
    const gap = Math.round(totals.outstanding * 100) - openCents;
    return {currency, ...totals, outstanding: openCents / 100,
      ...(gap > 0 ? {reviewAmount: gap / 100} : {})};
  });
}
