import { describe, expect, it } from 'vitest';
import { presentProfitLossExport, profitLossDisplayLabel, retailPurchaseEstimateNote } from '../src/services/analytics/profitLossPresentation.js';

const rows = [
  ['Financial Analysis', '2026-12-01 to 2026-12-02'], [],
  ['COGS', 80], ['Gross Profit', 20], ['Net Profit', 12], ['Net Margin %', 12],
  [], ['Branch Comparison', 'Sales', 'Gross Profit', 'Net Profit', 'Profit Margin %'],
  ['Net Profit', 100, 20, 12, 12],
];

describe('Retail purchase-based report estimate', () => {
  it('labels the P&L only for Retail and leaves existing restaurant rows untouched', () => {
    expect(profitLossDisplayLabel('COGS', true, 'en')).toBe('Purchase-based Cost Estimate');
    expect(profitLossDisplayLabel('COGS', false, 'en')).toBe('COGS');
    expect(presentProfitLossExport(rows, false, 'fa')).toBe(rows);
  });

  it('preserves exported data, row counts, branch names and column positions', () => {
    const result = presentProfitLossExport(rows, true, 'en');
    expect(result).toHaveLength(rows.length);
    expect(result[1][0]).toContain('instead of verified inventory COGS');
    expect(result[2]).toEqual(['Purchase-based Cost Estimate', 80]);
    expect(result[4]).toEqual(['Estimated Net Profit', 12]);
    expect(result[7]).toEqual(['Branch Comparison', 'Sales', 'Estimated Gross Profit', 'Estimated Net Profit', 'Estimated Profit Margin %']);
    expect(result[8]).toBe(rows[8]);
    expect(rows[2]).toEqual(['COGS', 80]);
  });

  it('supplies localized estimate disclosure and metric labels', () => {
    expect(retailPurchaseEstimateNote('ar')).toContain('تقدير');
    expect(retailPurchaseEstimateNote('fa')).toContain('برآورد');
    expect(profitLossDisplayLabel('Net Profit', true, 'ar')).toBe('صافي الربح التقديري');
    expect(profitLossDisplayLabel('Net Profit', true, 'fa')).toBe('سود خالص برآوردی');
  });
});
