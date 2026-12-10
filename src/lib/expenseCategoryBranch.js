export function resolveExpenseCategoryBranch(value, branches = [], {isBranchScoped = false, managerBranchId = null} = {}) {
  if (value === 'all') {
    if (isBranchScoped) throw Error('Shared categories require organization access.');
    return null;
  }
  if (!value || !branches.some(b => b.id === value) || (isBranchScoped && value !== managerBranchId)) throw Error('Select an authorized branch.');
  return value;
}
export function initialExpenseCategoryScope(branchId, branches = [], isBranchScoped = false) {
  if (branchId && branches.some(b => b.id === branchId)) return branchId;
  return isBranchScoped ? '' : 'all';
}
