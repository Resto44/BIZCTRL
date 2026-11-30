import { describe,it,expect } from 'vitest';
import { summarizePayrollWorkspace,filterPayrollWorkspace } from '../src/lib/payrollWorkspaceSummary.js';
describe('Payroll workspace summary',()=>{
 const rows=[{employee_name:'Ahmed',branch:'Main',final_salary:3200.15,status:'finalized',_saved:true},{employee_name:'Sara',branch:'East',final_salary:4500.25,status:'paid',_saved:true},{employee_name:'Omar',branch:'Main',final_salary:2000.10},{employee_name:'Ali',branch:'Main',final_salary:500,status:'draft',_saved:true}];
 it('does not misrepresent drafts or manual paid flags as verified payments',()=>{
  expect(summarizePayrollWorkspace(rows)).toEqual({estimated:2500.10,approved:7700.40,outstanding:3200.15,legacyPaid:4500.25,treasuryPaid:0,bonuses:0,deductions:0,advances:0,count:4});
 });
 it('separates real Treasury postings from historical paid labels and calculates remaining',()=>{
  const result=summarizePayrollWorkspace([{_saved:true,status:'finalized',final_salary:3200,settlement_currency:'SAR',treasury_paid_amount:2000},{_saved:true,status:'paid',final_salary:2500,settlement_currency:'SAR',treasury_paid_amount:2500},{_saved:true,status:'paid',final_salary:1000}]);
  expect(result.treasuryPaid).toBe(4500);expect(result.outstanding).toBe(1200);expect(result.legacyPaid).toBe(1000);
 });
 it('filters case-insensitively without changing original summary',()=>{
  expect(filterPayrollWorkspace(rows,'MAIN','draft').map(r=>r.employee_name)).toEqual(['Omar','Ali']);
  expect(filterPayrollWorkspace(rows,'sara','paid')).toEqual([rows[1]]);
  expect(filterPayrollWorkspace(rows,'','finalized')).toEqual([rows[0]]);
 });
});
