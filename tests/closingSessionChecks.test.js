import { it, expect } from 'vitest';
import { completeClosingAmount, exceededCustomerCredit, priorShiftCount } from '../src/lib/closing/sessionChecks';

it('combines all credit sources per customer using cents', () => {
  const first = { customer_id:'a', available_credit:0.3, amount:'0.10' };
  const second = { ...first, amount:'0.20' };
  expect(exceededCustomerCredit([first,second])).toBeNull();
  expect(exceededCustomerCredit([first,second,first])).toBe(first);
  expect(exceededCustomerCredit([first,second,{...first,customer_id:'b'}])).toBeNull();
});
it('counts finalized records only for the current business date, tenant, branch and shift', () => {
  const scope = { branch_id:'b', branch:'west', date:'2026-12-16', shift:'Morning' };
  const row = {...scope, id:'1',restaurant_id:'org',closing_state:'finalized'};
  const excluded = [{business_date:'2026-12-15'}, {branch_id:'elsewhere'}, {shift:'Night'}, {restaurant_id:'other'}, {closing_state:'draft'}];
  expect(priorShiftCount([row,row,{...row,id:'2',branch_id:null},...excluded.map((x,i)=>({...row,id:String(i+3),...x}))], 'org',scope)).toBe(2);
});
it('distinguishes a physical zero from an incomplete count', () => {
  for (const n of ['0','00.50','.05','21.01']) expect(completeClosingAmount(n)).toBe(true);
  for (const n of ['',null,'1.','.','-1','2.003','1e6','999999999999999999']) expect(completeClosingAmount(n)).toBe(false);
});
