import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../supabase/migrations/20261130143000_payroll_batch_settlement.sql',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/components/payroll/PayrollBatchPayment.jsx',import.meta.url),'utf8');
describe('payroll batch settlement',()=>{
 it('uses scoped owner-only atomic processing and unique employee month',()=>{
  for(const guard of ['CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_unique_employee_month','treasury_account_is_owner(p_restaurant)','p_confirm IS DISTINCT FROM true','item_count>100','PAYROLL_BATCH_DUPLICATE','restaurant_id=p_restaurant FOR UPDATE','ORDER BY (x->>\'run_id\')::uuid','payroll_private.record_payment','FROM PUBLIC,anon'])expect(sql).toContain(guard);
  expect(sql).not.toContain('EXCEPTION WHEN');
 });
 it('records selected full balances only after confirmation with stable ids',()=>{
  for(const guard of ['selected.includes(r.id)','chosen.length<=100','&&confirmed','request.current?.signature!==signature',"supabase.rpc('erp_record_payroll_batch'",'data.length!==entries.length'])expect(ui).toContain(guard);
 });
});
