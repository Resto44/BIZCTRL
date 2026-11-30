import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../supabase/migrations/20261130123000_payroll_treasury_settlement.sql',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/components/payroll/PayrollReport.jsx',import.meta.url),'utf8');
describe('Payroll Treasury settlement',()=>{
 it('authorizes owner and validates scope, currency, balance and actual-payment confirmation',()=>{
  for(const guard of ['auth.uid() IS NULL','p_confirm IS DISTINCT FROM true','PAYROLL_OWNER_ONLY','PAYROLL_LEGACY_RECONCILIATION_REQUIRED','currency=r.settlement_currency','branch_id IS NULL','FOR UPDATE','PAYROLL_INSUFFICIENT_FUNDS','PAYROLL_EXCEEDS_REMAINING','PAYROLL_ACCOUNT_CURRENCY_CONFLICT','FROM PUBLIC,anon'])expect(sql).toContain(guard);
 });
 it('posts linked ledger and paid amount atomically and makes payment immutable',()=>{
  expect(sql.indexOf('INSERT INTO public.wallet_transactions')).toBeLessThan(sql.indexOf('UPDATE public.payroll_runs SET treasury_paid_amount'));
  for(const guard of ["'owner_salary_payment','out'","'payroll:'||r.id::text",'PAYROLL_RECEIPT_ALREADY_USED','PAYROLL_TREASURY_IMMUTABLE','PAYROLL_FINALIZED_IMMUTABLE','PAYROLL_USE_SETTLEMENT_RPC',"CASE WHEN amount_paid=final_salary THEN 'paid' ELSE 'finalized' END"])expect(sql).toContain(guard);
  expect(sql).not.toContain('INSERT INTO public.expenses');
 });
 it('uses actual confirmation, a stable request and authoritative response instead of direct paid flag',()=>{
  expect(ui).toContain("supabase.rpc('erp_record_payroll_payment'");
  expect(ui).toContain('paymentLock.current');expect(ui).toContain('p_request:paymentRequest.current.id');
  expect(ui).toContain('paymentConfirmed');expect(ui).toContain('data?.id!==confirmPaid.id');
  expect(ui).not.toContain(".update({ status: 'paid' })");
 });
});
