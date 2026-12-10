import { describe,it,expect } from 'vitest';
import { resolveExpenseCategoryBranch, initialExpenseCategoryScope } from '../src/lib/expenseCategoryBranch';
import { expenseAllocationFields } from '../src/lib/expenseConfiguration';
const branches=[{id:'b1'},{id:'b2'}];
describe('expense category branch scope',()=>{
 it('stores shared categories once and selected branch categories by UUID',()=>{
  expect(resolveExpenseCategoryBranch('all',branches)).toBeNull();
  expect(resolveExpenseCategoryBranch('b2',branches)).toBe('b2');
  expect(initialExpenseCategoryScope('b1',branches)).toBe('b1');
  expect(initialExpenseCategoryScope(null,branches)).toBe('all');
 });
 it('rejects missing or unauthorized branch scope and manager organization-wide creation',()=>{
  expect(()=>resolveExpenseCategoryBranch('other',branches)).toThrow();
  expect(()=>resolveExpenseCategoryBranch('',branches)).toThrow();
  const scope={isBranchScoped:true,managerBranchId:'b1'};
  expect(()=>resolveExpenseCategoryBranch('all',branches,scope)).toThrow();
  expect(()=>resolveExpenseCategoryBranch('b2',branches,scope)).toThrow();
  expect(resolveExpenseCategoryBranch('b1',branches,scope)).toBe('b1');
  expect(initialExpenseCategoryScope(null,branches,true)).toBe('');
 });
 it('allows shared fixed classifications without assigning a monthly amount to every branch',()=>{
  expect(expenseAllocationFields({is_fixed:true,monthly_amount:0},resolveExpenseCategoryBranch('all',branches)).monthly_amount).toBe(0);
  expect(()=>expenseAllocationFields({is_fixed:true,monthly_amount:500},resolveExpenseCategoryBranch('all',branches))).toThrow();
  expect(expenseAllocationFields({is_fixed:true,monthly_amount:500},resolveExpenseCategoryBranch('b2',branches)).monthly_amount).toBe(500);
 });
});
