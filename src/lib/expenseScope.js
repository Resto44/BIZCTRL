import { isReportFixedCategory } from './expenseConfiguration';

export const expenseBranchKey = branch => branch?.branch_key || branch?.key || '';
export const expenseCategoryId = row => row?.expense_category_id || row?.category_id || '';
export function expenseRowInScope(row, branchId, branchKey) {
  if (!branchId || branchId === 'all') return true;
  return row.branch_id ? String(row.branch_id) === String(branchId) : Boolean(branchKey && row.branch_key === branchKey);
}
export function expenseCategoryOptions(categories, { branchId = undefined, type = 'all', usedIds = [] } = {}) {
  const used = new Set(usedIds);
  return categories.filter(c => c.id && (!branchId || branchId === 'all' || !c.branch_id || String(c.branch_id) === String(branchId))
    && (c.is_active !== false || used.has(c.id))
    && (type === 'all' || (type === 'fixed' ? isReportFixedCategory(c) : !isReportFixedCategory(c))));
}
export function effectiveExpenseCategory(value, options) {
  return value === 'all' || options.some(c => c.id === value) ? value : 'all';
}
