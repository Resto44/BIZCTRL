import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {computeBranchSettlements,buildSettlementStatement} from '../src/lib/treasurySettlementPeriods.js';
const sql=readFileSync(new URL('../supabase/migrations/20261130150000_payroll_refund.sql',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/components/payroll/PayrollRefund.jsx',import.meta.url),'utf8');
describe('payroll refunds',()=>{
 it('validates actual return, owner, exact original, idempotency and ledger linkage',()=>{
  for(const guard of ['auth.uid() IS NULL','p_confirm IS DISTINCT FROM true','PAYROLL_OWNER_ONLY','reference_id=\'payroll:\'||r.id::text','PAYROLL_ALREADY_REFUNDED','payroll_reversal_original_unique','FOR UPDATE',"'owner_salary_refund','in'","status='finalized'",'FROM PUBLIC,anon'])expect(sql).toContain(guard);
  expect(sql.indexOf('INSERT INTO public.wallet_transactions')).toBeLessThan(sql.indexOf('UPDATE public.payroll_runs SET treasury_paid_amount'));
  expect(sql).not.toContain('DELETE FROM');
 });
 it('offsets the original salary expense in branch settlement and carries prior periods',()=>{
  const branches=[{id:'b',key:'main'}];
  const transactions=[{branch_id:'b',transaction_type:'owner_salary_payment',direction:'out',amount:400,transaction_date:'2026-10-31'},{branch_id:'b',transaction_type:'owner_salary_refund',direction:'in',amount:400,transaction_date:'2026-11-01'}];
  expect(computeBranchSettlements(transactions,branches).main.ownerExpenseForBranch).toBe(0);
  const s=buildSettlementStatement(transactions,branches,{start:'2026-11-01',end:'2026-11-30'}).main;
  expect(s.openingBalance).toBe(-400);expect(s.ownerExpenseForBranch).toBe(-400);expect(s.closingBalance).toBe(0);expect(s.history[0].ledgerRole).toBe('refund');
 });
 it('requires an explicit original payment and actual refund confirmation',()=>{
  expect(ui).toContain("supabase.rpc('erp_reverse_payroll_payment'");
  expect(ui).toContain('&&confirmed');expect(ui).toContain('request.current?.signature!==signature');
  expect(ui).toContain("!reversed.has('payroll:reverse:'+p.id)");
 });
});
