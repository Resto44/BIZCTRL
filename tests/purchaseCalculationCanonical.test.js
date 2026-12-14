// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import {
  calcInvoiceTotals,
  calcLineTotal,
  computeInvoiceStatus,
  distributeAdditionalCosts,
  normalizePurchaseLine,
} from '../src/lib/procurementEngine.js';

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8');

const line = (overrides = {}) => ({
  product_id: 'product-1',
  product_name: 'Test product',
  quantity: 1,
  unit_cost: 0,
  discount: 0,
  tax: 0,
  ...overrides,
});

describe('canonical purchase calculation flow', () => {
  it('recalculates a line from quantity and unit cost even when stored line_total is stale', () => {
    const item = line({ quantity: 2, unit_cost: 125, line_total: 0 });

    expect(calcLineTotal(item)).toBe(250);
    expect(normalizePurchaseLine(item).line_total).toBe(250);
    expect(calcInvoiceTotals([item]).subtotal).toBe(250);
    expect(calcInvoiceTotals([item]).grandTotal).toBe(250);
  });

  it('recalculates multiple edited lines and removal from source values', () => {
    const first = line({ product_id: 'one', quantity: 2, unit_cost: 125, line_total: 0 });
    const second = line({ product_id: 'two', quantity: 3, unit_cost: 80, line_total: 999 });
    const third = line({ product_id: 'three', quantity: 1, unit_cost: 50 });

    expect(calcInvoiceTotals([first, second, third])).toMatchObject({ subtotal: 540, grandTotal: 540 });
    expect(calcInvoiceTotals([first, third])).toMatchObject({ subtotal: 300, grandTotal: 300 });
    expect(calcInvoiceTotals([{ ...first, quantity: 4 }])).toMatchObject({ subtotal: 500, grandTotal: 500 });
    expect(calcInvoiceTotals([{ ...first, unit_cost: 80 }])).toMatchObject({ subtotal: 160, grandTotal: 160 });
  });

  it('applies fixed discount before tax and includes additional costs exactly once', () => {
    const totals = calcInvoiceTotals(
      [line({ quantity: 2, unit_cost: 125, discount: 10, tax: 15 })],
      [{ type: 'delivery', amount: 50 }],
    );

    expect(totals).toMatchObject({
      subtotal: 276,
      discountAmount: 10,
      taxAmount: 36,
      additionalTotal: 50,
      grandTotal: 326,
    });
  });

  it('rounds decimal money consistently without binary-float artifacts', () => {
    const totals = calcInvoiceTotals([line({ quantity: 3, unit_cost: 83.333, tax: 0 })]);

    expect(totals.subtotal).toBe(250);
    expect(totals.grandTotal).toBe(250);
  });

  it('allocates additional costs to inventory lines while reconciling exactly to document costs', () => {
    const allocated = distributeAdditionalCosts(
      [line({ product_id: 'one', quantity: 2, unit_cost: 125 }), line({ product_id: 'two', quantity: 3, unit_cost: 80 })],
      [{ type: 'delivery', amount: 50 }],
    );

    expect(allocated.map((item) => item.allocated_additional_cost)).toEqual([25.51, 24.49]);
    expect(allocated.reduce((sum, item) => sum + item.allocated_additional_cost, 0)).toBe(50);
    expect(allocated[0].effective_unit_cost).toBe(137.76);
    expect(allocated[1].effective_unit_cost).toBe(88.16);
  });

  it('keeps landed-cost shares nonnegative when several lines round upward', () => {
    const items = Array.from({ length: 4 }, () => line({ quantity: 1, unit_cost: 1, discount: 0, tax: 0 }));
    const allocated = distributeAdditionalCosts(items, [{ amount: 0.02 }]);
    expect(allocated.map(item => item.allocated_additional_cost)).toEqual([0.01, 0, 0.01, 0]);
    expect(allocated.map(item => item.effective_unit_cost)).toEqual([1.01, 1, 1.01, 1]);
  });

  it('matches PostgreSQL numeric half-up allocation at exact half-cent ties', () => {
    const items = [line({ unit_cost: 0.69 }), line({ unit_cost: 0.09 })];
    const charges = [{ amount: 1.17 }];
    const allocated = distributeAdditionalCosts(items, charges);
    expect(allocated.map(item => item.allocated_additional_cost)).toEqual([1.04, 0.13]);
    expect(allocated.map(item => item.effective_unit_cost)).toEqual([1.73, 0.22]);
    const reversed = distributeAdditionalCosts([...items].reverse(), charges);
    expect(reversed.map(item => item.allocated_additional_cost)).toEqual([0.14, 1.03]);
  });

  it('reconciles nonnegative shares for uneven lines with discounts and tax', () => {
    const items = [
      line({ quantity: 1.5, unit_cost: 2, discount: 0.25, tax: 15 }),
      line({ quantity: 2, unit_cost: 0.79 }),
      line({ quantity: 1, unit_cost: 0 }),
      line({ quantity: 3, unit_cost: 0.25 }),
    ];
    const charges = [{ amount: 0.03 }, { amount: 0.08 }];
    const allocated = distributeAdditionalCosts(items, charges);
    expect(allocated.map(item => item.allocated_additional_cost)).toEqual([0.06, 0.03, 0, 0.02]);
    expect(allocated.reduce((sum, item) => sum + Math.round(item.allocated_additional_cost * 100), 0)).toBe(11);
    expect(distributeAdditionalCosts(items, [])).toEqual(items.map(normalizePurchaseLine));
  });

  it('posts purchase approvals atomically from the enterprise command center', async () => {
    const page = await source('../src/pages/EnterprisePurchaseCommandCenter.jsx');
    expect(page).toContain('approveInvoice(inv.id, undefined)');
    expect(page).not.toContain(".update({ approval_status: 'approved', status: 'approved' })");
    expect(page).toContain("'inventory', 'debt_records'");
    const engine = await source('../src/lib/procurementEngine.js');
    expect(engine).toContain("return savePurchaseInvoiceAtomic({},invoiceId,'approve')");
  });

  it('uses the canonical grand total for payment state', () => {
    const { grandTotal } = calcInvoiceTotals([line({ quantity: 2, unit_cost: 125 })], [{ type: 'delivery', amount: 50 }]);

    expect(grandTotal).toBe(300);
    expect(computeInvoiceStatus(grandTotal, 200)).toBe('partial');
    expect(computeInvoiceStatus(grandTotal, 300)).toBe('paid');
  });

  it('renders and saves form lines through the canonical calculator rather than stale line_total state', async () => {
    const form = await source('../src/components/purchases/PurchaseInvoiceForm.jsx');

    expect(form).toContain('normalizePurchaseLine(i)');
    expect(form).toContain('{calcLineTotal(item).toLocaleString');
    // Both ordinary numeric edits and brand-aware product changes must still
    // pass through the same monetary normalization function.
    expect(form).toContain('return normalizePurchaseLine({ ...item, [field]: value });');
    expect(form).toContain('return normalizePurchaseLine(selectPurchaseProduct(item, value));');
    expect(form).toContain('return normalizePurchaseLine(clearPurchaseProductForFilter(item, field, value));');
    expect(form).toContain('const cleanItems = items.map(({ _id, _ocr_confidence, ...i }) => normalizePurchaseLine(i));');
    expect(form).toContain("onInput={e => updateNumericItem('quantity', e)}");
    expect(form).toContain("onInput={e => updateNumericItem('unit_cost', e)}");
    expect(form).toContain("onInput={e => updateNumericItem('discount', e)}");
    expect(form).toContain("onInput={e => updateNumericItem('tax', e)}");
  });

  it('enforces totals from JSON line data in the database before saving or paying an invoice', async () => {
    const migration = await source('../src/supabase/20260826_purchase_invoice_canonical_totals.sql');

    expect(migration).toContain('erp_recalculate_supplier_invoice_totals');
    expect(migration).toContain("NEW.total_amount := round(v_subtotal + v_additional_total, 2);");
    expect(migration).toContain("RAISE EXCEPTION 'PURCHASE_INVOICE_OVERPAYMENT'");
    expect(migration).toContain('BEFORE INSERT OR UPDATE OF items, additional_costs, subtotal, tax_amount, discount_amount, total_amount, paid_amount');
  });
});
