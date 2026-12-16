import { describe, it, expect } from 'vitest';
import { afterClosing, canResumeClosing, driverBucketAmount } from '../src/lib/closing/afterClosing';
import { cashReconciliationSnapshot } from '../src/lib/closing/CashReconciliationLedger';
import { networkSummary, completeClosingAmount } from '../src/lib/closing/sessionChecks';
import { BUSINESS_TEMPLATE_PRESETS } from '../src/lib/workspaceCustomization';

const driver = {payment_method:'split', cash_amount:49, network_amount:62, amount:111};
const record = {id:'session', closing_state:'finalized', closing_session_id:'old', shift:'Morning',
  cashier_id:'cashier', branch_id:'unit', branch:'west', business_date:'2026-12-16',
  restaurant_cash:94, restaurant_network:903, actual_cash:150, opening_cash:20, credit:0,
  sales_sources_json:[{driver_entries:[driver]}],pos_entries_json:[{device_id:'lane',amount:85}]};

describe('completed sales are never new input', () => {
  it('reconciles 997 without duplicating driver cash or losing 85 at the counter', () => {
    const cash = driverBucketAmount(driver,'cash');
    const card = driverBucketAmount(driver,'network');
    expect(record.restaurant_cash - cash).toBe(45);
    expect(networkSummary([record])).toEqual({lane:85,unassigned:818});
    const result = cashReconciliationSnapshot({openingCash:20, currentCashSales:45,actualCash:150,
      ledgerMovements:[{direction:'out',amount:264.4},{direction:'in',amount:300.4}],
      revenueEntries:[{payment_method:'cash',amount:cash},{payment_method:'card',amount:card},
        {payment_method:'card',amount:85},{payment_method:'online',amount:756}]});
    expect(result).toMatchObject({cashSales:94,nonCashSales:903,revenueToday:997,expectedCash:150,difference:0});
  });
  it('accepts only active drafts for editing', () => {
    for (const closing_state of ['draft','ready']) {
      const draft={...record,closing_state};
      expect(canResumeClosing(draft)).toBe(true);
      expect(afterClosing(draft)).toBeNull();
    }
    for (const closing_state of ['finalized','cancelled','locked','corrected',null])
      expect(canResumeClosing({...record,closing_state})).toBe(false);
    expect(afterClosing(null)).toBeNull();
    expect(completeClosingAmount('')).toBe(false);
    expect(completeClosingAmount('0')).toBe(true);
  });
  for (const [mode,preset] of Object.entries(BUSINESS_TEMPLATE_PRESETS)) {
    it(mode + ' template and closing defaults', () => {
      if (mode==='warehouse') {
        expect(preset.enabled_modules).not.toContain('sales');
        return;
      }
      expect(preset.enabled_modules).toContain('sales');
      const next=afterClosing({...record,credit:12,custom_sources_total:3,credit_entries_json:[{}]});
      expect(next).toMatchObject({date:record.business_date,branch_id:'unit',shift:'Morning',cashier_id:'cashier',
        restaurant_cash:0,restaurant_network:0,credit:0,custom_sources_total:0,actual_cash:null,
        sales_sources_json:[],pos_entries_json:[],credit_entries_json:[]});
      expect(next).not.toHaveProperty('closing_session_id');
      expect(next).not.toHaveProperty('id');
    });
  }
});
