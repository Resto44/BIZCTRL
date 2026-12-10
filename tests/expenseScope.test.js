import { describe,it,expect } from 'vitest';
import { expenseRowInScope, expenseCategoryOptions, effectiveExpenseCategory } from '../src/lib/expenseScope';
import { expenseMonthModel } from '../src/lib/expenseInvoiceMonthly';
const cats=[{id:'fixed',branch_id:'b1',is_fixed:true},{id:'variable',branch_id:'b2',is_fixed:false},{id:'shared',is_fixed:false},{id:'retired',is_fixed:false,is_active:false}];
describe('Expense branch filters',()=>{
 it('uses branch UUID before legacy key and rejects cross-branch and shared rows',()=>{
  expect(expenseRowInScope({branch_id:'b2',branch_key:'main'},'b1','main')).toBe(false);
  expect(expenseRowInScope({branch_id:'b1',branch_key:'old'},'b1','main')).toBe(true);
  expect(expenseRowInScope({branch_key:'main'},'b1','main')).toBe(true);
  expect(expenseRowInScope({branch_key:'all'},'b1','main')).toBe(false);
  expect(expenseRowInScope({branch_key:'all'},'all','main')).toBe(true);
 });
 it('filters categories by branch/type, preserves used retired categories and resets invalid selections',()=>{
  const options=expenseCategoryOptions(cats,{branchId:'b1',type:'variable',usedIds:['retired']});
  expect(options.map(c=>c.id)).toEqual(['shared','retired']);
  expect(effectiveExpenseCategory('variable',options)).toBe('all');
  expect(effectiveExpenseCategory('fixed',options)).toBe('all');
  expect(effectiveExpenseCategory('shared',options)).toBe('shared');
 });
 it('keeps full-month financial totals scoped to branch and separate from filter results',()=>{
  const rows=[
   {id:'a',branch_id:'b1',date:'2026-12-02',category_id:'fixed',amount:120},
   {id:'b',branch_key:'main',date:'2026-12-02',category_id:'shared',amount:50},
   {id:'c',branch_id:'b2',branch_key:'main',date:'2026-12-02',category_id:'variable',amount:900},
   {id:'d',branch_key:'all',date:'2026-12-02',amount:500},
   {id:'e',branch_id:'b1',date:'2026-12-02',status:'void',amount:90}
  ];
  const model=expenseMonthModel(rows,cats,{branchId:'b1',branchKey:'main',month:'2026-12',type:'variable'});
  expect(model.recordedTotal).toBe(170);
  expect(model.visible.map(r=>r.id)).toEqual(['b']);
 });
});
