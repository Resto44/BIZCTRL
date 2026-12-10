import { describe, it, expect } from 'vitest';
import { EXPENSE_GROUPS, expenseGroupsForType, expenseGroupLabel, expenseGroupField, expenseCategoryPath } from '../src/lib/expenseGroups';

describe('non-posting expense classification', () => {
  it('keeps all group codes unique and translated', () => {
    expect(new Set(EXPENSE_GROUPS.map(g => g.code)).size).toBe(EXPENSE_GROUPS.length);
    expect(EXPENSE_GROUPS.every(g => g.en && g.ar && g.fa)).toBe(true);
    expect(expenseGroupsForType(true)).toHaveLength(9);
    expect(expenseGroupsForType(false)).toHaveLength(14);
  });
  it('rejects wrong accounting types and unknown groups', () => {
    expect(expenseGroupField('rent', true)).toBe('rent');
    expect(expenseGroupField('fuel', false)).toBe('fuel');
    expect(() => expenseGroupField('fuel', true)).toThrow();
    expect(() => expenseGroupField('rent', false)).toThrow();
    expect(() => expenseGroupField('unknown', false)).toThrow();
    expect(expenseGroupField('', true)).toBeNull();
  });
  it('preserves existing leaf names and IDs and localizes grouped labels', () => {
    const cat = { id: 'original-id', name: 'Restaurant rent', name_ar: 'إيجار المطعم', monthly_amount: 3000, expense_group_code: 'rent' };
    expect(expenseCategoryPath(cat, 'ar')).toBe('الإيجارات / إيجار المطعم');
    expect(expenseCategoryPath(cat, 'en')).toBe('Rent / Restaurant rent');
    expect(expenseCategoryPath({...cat, expense_group_code: null}, 'ar')).toBe('إيجار المطعم');
    expect(expenseGroupLabel('unknown','ar')).toBe('');
    expect(cat.id).toBe('original-id');
    expect(cat.monthly_amount).toBe(3000);
  });
});
