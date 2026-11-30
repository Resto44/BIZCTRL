import { describe,it,expect } from 'vitest';
import { summarizePayrollWorkspace,filterPayrollWorkspace,payrollBranchScope } from '../src/lib/payrollWorkspaceSummary.js';
describe('Payroll workspace summary',()=>{
 const rows=[{employee_name:'Ahmed',branch:'Main',final_salary:3200.15,status:'finalized',_saved:true},{employee_name:'Sara',branch:'East',final_salary:4500.25,status:'paid',_saved:true},{employee_name:'Omar',branch:'Main',final_salary:2000.10},{employee_name:'Ali',branch:'Main',final_salary:500,status:'draft',_saved:true}];
 it('does not misrepresent drafts or manual paid flags as verified payments',()=>{
  expect(summarizePayrollWorkspace(rows)).toEqual({estimated:2500.10,approved:7700.40,outstanding:3200.15,legacyPaid:4500.25,treasuryPaid:0,treasuryOutstanding:0,legacyOutstanding:3200.15,bonuses:0,deductions:0,advances:0,count:4});
 });
 it('separates real Treasury postings from historical paid labels and calculates remaining',()=>{
  const result=summarizePayrollWorkspace([{_saved:true,status:'finalized',final_salary:3200,branch_id:'main',settlement_currency:'SAR',treasury_paid_amount:2000},{_saved:true,status:'paid',final_salary:2500,settlement_currency:'SAR',treasury_paid_amount:2500},{_saved:true,status:'paid',final_salary:1000}]);
  expect(result.treasuryPaid).toBe(4500);expect(result.outstanding).toBe(1200);expect(result.legacyPaid).toBe(1000);expect(result.treasuryOutstanding).toBe(1200);expect(result.legacyOutstanding).toBe(0);
 });
 it('filters case-insensitively without changing original summary',()=>{
  expect(filterPayrollWorkspace(rows,'MAIN','draft').map(r=>r.employee_name)).toEqual(['Omar','Ali']);
  expect(filterPayrollWorkspace(rows,'sara','paid')).toEqual([rows[1]]);
  expect(filterPayrollWorkspace(rows,'','finalized')).toEqual([rows[0]]);
 });
 it('preserves historical branch when staff transfer and never assigns an unknown historical branch',()=>{
  const branches=[{id:'old',key:'old_key',label:'Old Branch'},{id:'new',key:'new_key',label:'New Branch'}];
  const employee={branch_id:'new',branch:'new_key'};
  expect(payrollBranchScope({_saved:true,status:'finalized',branch_id:'old'},employee,branches)).toEqual({branch:'old_key',branch_label:'Old Branch',branch_unresolved:false});
  expect(payrollBranchScope({_saved:true,status:'finalized',branch_id:null},employee,branches)).toEqual({branch:'',branch_label:'',branch_unresolved:true});
  expect(payrollBranchScope({_saved:true,status:'draft'},employee,branches)).toEqual({branch:'new_key',branch_label:'New Branch',branch_unresolved:false});
  expect(filterPayrollWorkspace([{employee_name:'Demo',branch:'old_key',branch_label:'Old Branch'}],'old branch','all')).toHaveLength(1);
 });
 it('separates legacy amounts from payable amounts observed in live QA',()=>{
  const result=summarizePayrollWorkspace([{_saved:true,status:'finalized',final_salary:5000},{_saved:true,status:'finalized',branch_id:'old',settlement_currency:'SAR',final_salary:3200},{_saved:true,status:'finalized',branch_id:'new',settlement_currency:'SAR',final_salary:2200}]);
  expect(result.outstanding).toBe(10400);expect(result.treasuryOutstanding).toBe(5400);expect(result.legacyOutstanding).toBe(5000);
 });

});
