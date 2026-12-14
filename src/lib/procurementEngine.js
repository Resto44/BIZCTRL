/**
 * Procurement Engine — Phase 7
 * Enterprise Accounts Payable & Inventory Integration Logic
 *
 * Handles:
 * - Invoice creation with approval workflow
 * - Inventory stock update on approval
 * - Supplier liability (debt record) creation
 * - Partial payment processing
 * - Cash flow integration
 * - Overdue detection
 */

import { supabase } from '@/api/supabaseClient';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { supplierOutstandingAmount } from './supplierOpenPayables.js';
import { readAllPortalRows } from './portalReliability.js';
import {normalizePurchaseInvoiceDates} from './purchaseInvoiceDates.js';

// ── Approval Threshold ─────────────────────────────────────────────────────
const AUTO_APPROVE_THRESHOLD = 5000;

// ── Status helpers ─────────────────────────────────────────────────────────
export function computeInvoiceStatus(totalAmount, paidAmount) {
  const remaining = (totalAmount || 0) - (paidAmount || 0);
  if (remaining <= 0) return 'paid';
  if (paidAmount > 0) return 'partial';
  return 'unpaid';
}

export function computeApprovalStatus(totalAmount) {
  return totalAmount < AUTO_APPROVE_THRESHOLD ? 'auto_approved' : 'pending';
}

// ── Canonical purchase calculations ─────────────────────────────────────────
// Money is persisted as numeric in Postgres and displayed at two decimals.  Keep
// the same precision at every client boundary so a stale or binary float value
// cannot become an accounting value downstream.
const MONEY_DECIMALS = 2;
const MONEY_FACTOR = 10 ** MONEY_DECIMALS;

function asFiniteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function roundMoney(value) {
  return Math.round((asFiniteNumber(value) + Number.EPSILON) * MONEY_FACTOR) / MONEY_FACTOR;
}

export function calcPurchaseLine({ quantity = 0, unit_cost = 0, discount = 0, tax = 0 } = {}) {
  const normalizedQuantity = Math.max(0, asFiniteNumber(quantity));
  const normalizedUnitCost = Math.max(0, asFiniteNumber(unit_cost));
  const normalizedDiscount = Math.max(0, asFiniteNumber(discount));
  const normalizedTax = Math.min(100, Math.max(0, asFiniteNumber(tax)));
  const baseLineAmount = roundMoney(normalizedQuantity * normalizedUnitCost);
  const discountAmount = roundMoney(Math.min(normalizedDiscount, baseLineAmount));
  const discountedAmount = roundMoney(baseLineAmount - discountAmount);
  const taxAmount = roundMoney(discountedAmount * (normalizedTax / 100));
  const lineTotal = roundMoney(discountedAmount + taxAmount);

  return {
    quantity: normalizedQuantity,
    unitCost: normalizedUnitCost,
    discountAmount,
    taxRate: normalizedTax,
    baseLineAmount,
    discountedAmount,
    taxAmount,
    lineTotal,
  };
}

export function calcLineTotal(line) {
  return calcPurchaseLine(line).lineTotal;
}

export function normalizePurchaseLine(line = {}) {
  const calculated = calcPurchaseLine(line);
  return {
    ...line,
    quantity: calculated.quantity,
    unit_cost: calculated.unitCost,
    discount: calculated.discountAmount,
    tax: calculated.taxRate,
    line_total: calculated.lineTotal,
  };
}

export function normalizePurchaseLines(items = []) {
  return (Array.isArray(items) ? items : []).map(normalizePurchaseLine);
}

export function calcInvoiceTotals(items = [], additionalCosts = []) {
  // Never trust line_total from component state or persisted JSON. Recalculate
  // every line from quantity, unit cost, discount, and tax in the one canonical
  // function so UI, save, payment validation, and inventory agree.
  const lines = normalizePurchaseLines(items);
  const subtotal = roundMoney(lines.reduce((sum, item) => sum + item.line_total, 0));
  const taxAmount = roundMoney(lines.reduce((sum, item) => sum + calcPurchaseLine(item).taxAmount, 0));
  const discountAmount = roundMoney(lines.reduce((sum, item) => sum + calcPurchaseLine(item).discountAmount, 0));
  const additionalTotal = roundMoney((Array.isArray(additionalCosts) ? additionalCosts : []).reduce(
    (sum, cost) => sum + Math.max(0, asFiniteNumber(cost?.amount)),
    0,
  ));
  const grandTotal = roundMoney(subtotal + additionalTotal);
  return { subtotal, taxAmount, discountAmount, additionalTotal, grandTotal, lines };
}

function assertValidInvoiceLines(items = [], additionalCosts = []) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('At least one purchase line item is required.');
  }

  items.forEach((item, index) => {
    const quantity = Number(item?.quantity);
    const unitCost = Number(item?.unit_cost);
    const discount = Number(item?.discount || 0);
    const tax = Number(item?.tax || 0);
    const lineLabel = `Line ${index + 1}`;

    if (!item?.product_id && !String(item?.product_name || '').trim()) {
      throw new Error(`${lineLabel} must include a product.`);
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error(`${lineLabel} quantity must be greater than zero.`);
    }
    if (!Number.isFinite(unitCost) || unitCost < 0) {
      throw new Error(`${lineLabel} unit cost cannot be negative.`);
    }
    if (!Number.isFinite(discount) || discount < 0 || discount > quantity * unitCost) {
      throw new Error(`${lineLabel} discount is invalid.`);
    }
    if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
      throw new Error(`${lineLabel} tax must be between 0 and 100 percent.`);
    }
  });

  if (!Array.isArray(additionalCosts) || additionalCosts.some((cost) => !Number.isFinite(Number(cost?.amount)) || Number(cost?.amount) < 0)) {
    throw new Error('Additional costs cannot be negative.');
  }
}

/**
 * Group one receiving session into legal, single-supplier purchase invoices.
 * Never write a multi-supplier invoice to supplier_invoices: supplier_id is the
 * ledger, payable, inventory provenance and payment authority boundary.
 * Caller must persist each group as its own canonical supplier invoice.
 */
export function groupPurchaseLinesBySupplier(items = [], suppliers = [], maximumSuppliers = 20) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Add at least one purchase item.');
  }
  const registered = new Map(
    (Array.isArray(suppliers) ? suppliers : [])
      .filter(supplier => supplier?.id && supplier?.name)
      .map(supplier => [String(supplier.id), supplier]),
  );
  const groups = new Map();
  items.forEach((item, index) => {
    const supplierId = String(item?.supplier_id || '').trim();
    const supplier = registered.get(supplierId);
    if (!supplier) throw new Error(`Line ${index + 1}: select a registered supplier for this item.`);
    const normalized = normalizePurchaseLine(item);
    if (!groups.has(supplierId)) groups.set(supplierId, {
      supplierId, supplierName: supplier.name, supplierEmail: supplier.email || null, items: [],
    });
    groups.get(supplierId).items.push(normalized);
    if (groups.size > maximumSuppliers) {
      throw new Error(`A single purchase batch supports at most ${maximumSuppliers} suppliers.`);
    }
  });
  return Array.from(groups.values()).map(group => ({
    ...group, totals: calcInvoiceTotals(group.items, []),
  }));
}

// ── Create / edit / approve purchase invoices ─────────────────────────────
// The database transaction performs the canonical totals, approval, inventory,
// price history and linked payable together. Never retry through legacy inserts.
async function savePurchaseInvoiceAtomic(payload, invoiceId, mode) {
  const {data,error}=await supabase.rpc('erp_save_purchase_invoice_atomic',{
    p_payload:payload,p_invoice_id:invoiceId||null,p_mode:mode,
  });
  if(error)throw new Error(error.message||'Purchase posting failed.');
  if(!data?.id)throw new Error('Purchase posting returned an invalid response. Check Purchase History before retrying.');
  return data;
}

export async function createPurchaseInvoice({invoiceData,items,additionalCosts,createdBy,mode='post'}) {
  if (mode !== 'draft') assertValidInvoiceLines(items, additionalCosts);
  const {grandTotal,subtotal,taxAmount,discountAmount}=calcInvoiceTotals(items, additionalCosts);
  const validDates = normalizePurchaseInvoiceDates(invoiceData);
  return savePurchaseInvoiceAtomic({
    ...invoiceData,
    ...validDates,
    items:items||[],additional_costs:additionalCosts||[],
    total_amount:grandTotal,subtotal,tax_amount:taxAmount,discount_amount:discountAmount,
  },null,mode);
}

export async function deletePurchaseInvoiceWithRollback(invoiceId) {
  const {data,error}=await supabase.rpc('delete_supplier_invoice_with_rollback',{p_invoice_id:invoiceId});
  if(error)throw new Error(`Purchase invoice deletion failed: ${error.message}`);
  return data;
}

export async function updatePurchaseInvoice({invoiceId,invoiceData,items,additionalCosts,createdBy,mode='draft'}) {
  if (mode !== 'draft') assertValidInvoiceLines(items, additionalCosts);
  const {grandTotal,subtotal,taxAmount,discountAmount}=calcInvoiceTotals(items, additionalCosts);
  const validDates = normalizePurchaseInvoiceDates(invoiceData);
  return savePurchaseInvoiceAtomic({
    ...invoiceData,
    ...validDates,
    items:items||[],additional_costs:additionalCosts||[],
    total_amount:grandTotal,subtotal,tax_amount:taxAmount,discount_amount:discountAmount,
  },invoiceId,mode);
}

export async function approveInvoice(invoiceId,createdBy) {
  return savePurchaseInvoiceAtomic({},invoiceId,'approve');
}

// ── Add Payment to Invoice ─────────────────────────────────────────────────
export async function addInvoicePayment({
  invoiceId,
  amount,
  paymentMethod,
  notes,
  date,
  createdBy,
}) {
  // 1. Get current invoice
  const { data: invoice, error: fetchError } = await supabase
    .from('supplier_invoices')
    .select('*')
    .eq('id', invoiceId)
    .single();

  if (fetchError) throw new Error(`Invoice fetch failed: ${fetchError.message}`);

  const paymentAmount = roundMoney(amount);
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const newPaidAmount = roundMoney(asFiniteNumber(invoice.paid_amount) + paymentAmount);
  const totalAmount = roundMoney(invoice.total_amount);
  if (newPaidAmount > totalAmount + 0.005) {
    throw new Error('Payment amount cannot exceed the outstanding invoice balance.');
  }

  const remaining = roundMoney(totalAmount - newPaidAmount);
  const newStatus = computeInvoiceStatus(totalAmount, newPaidAmount);
  const paymentDate = date || new Date().toISOString().split('T')[0];
  const isCash = !paymentMethod || paymentMethod === 'cash';

  // 2. Insert payment record
  // Only use columns that exist in the supplier_payments schema:
  // id, date, branch, supplier_id, supplier_name, amount, payment_method,
  // notes, created_by, created_date, updated_date, invoice_id, restaurant_id,
  // branch_id, tenant_id
  const { data: payment, error: payError } = await supabase
    .from('supplier_payments')
    .insert({
      invoice_id: invoiceId,
      supplier_id: invoice.supplier_id,
      supplier_name: invoice.supplier_name,
      branch: invoice.branch,
      amount: paymentAmount,
      payment_method: paymentMethod || 'cash',
      restaurant_id: invoice.restaurant_id || null,
      // RLS required scope fields — branch_id must be present for policy check
      branch_id: invoice.branch_id || null,
      tenant_id: invoice.tenant_id || null,
      notes,
      date: paymentDate,
      created_by: createdBy,
    })
    .select()
    .single();

  if (payError) throw new Error(`Payment creation failed: ${payError.message}`);

  // 3. Update invoice paid_amount and status
  await supabase
    .from('supplier_invoices')
    .update({
      paid_amount: newPaidAmount,
      status: newStatus,
      updated_date: new Date().toISOString(),
    })
    .eq('id', invoiceId);

  // 4. Update debt record if exists
  if (invoice.debt_record_id) {
    await supabase
      .from('debt_records')
      .update({
        paid_amount: newPaidAmount,
        remaining_amount: Math.max(0, remaining),
        status: newStatus === 'paid' ? 'paid' : 'partial',
        updated_date: new Date().toISOString(),
      })
      .eq('id', invoice.debt_record_id);
  }

  // 5. Create Treasury (WalletTransaction) record so the payment appears
  //    in the Treasury page and is included in dashboard refreshes.
  try {
    await supabase
      .from('wallet_transactions')
      .insert({
        transaction_date: paymentDate,
        transaction_type: 'branch_purchase_payment',
        flow_type: 'branch_purchase_payment',
        direction: 'out',
        wallet: 'branch_cash',
        branch: invoice.branch,
        amount: paymentAmount,
        payment_method: isCash ? 'cash' : 'network',
        description: `Supplier Payment — ${invoice.supplier_name || 'Supplier'} — Invoice ${invoice.invoice_number || invoiceId}`,
        reference_id: invoiceId,
        auto_generated: true,
        recorded_by: createdBy,
        created_by: createdBy,
        restaurant_id: invoice.restaurant_id || null,
      });
  } catch (txErr) {
    console.warn('[procurementEngine] WalletTransaction creation failed (non-fatal):', txErr.message);
  }

  // 6. Supplier balance is computed from supplier_invoices (no outstanding_balance column on suppliers).
  //    Nothing to update on the suppliers table — the ledger reads live from invoices.

  return { payment, newStatus, remaining: Math.max(0, remaining) };
}

// ── Overdue Detection ──────────────────────────────────────────────────────
export function getOverdueInfo(invoice) {
  const daysOverdue = invoice.due_date
    ? differenceInCalendarDays(new Date(), parseISO(invoice.due_date))
    : NaN;
  if (!Number.isFinite(daysOverdue) || daysOverdue <= 0 || supplierOutstandingAmount(invoice) <= 0) {
    return { isOverdue: false, daysOverdue: 0, color: null };
  }

  let color;
  if (daysOverdue <= 7) color = 'yellow';
  else if (daysOverdue <= 30) color = 'orange';
  else color = 'red';

  return { isOverdue: true, daysOverdue, color };
}

// ── Procurement KPIs ───────────────────────────────────────────────────────
export function readProcurementInvoices(scope) {
  if (!scope.restaurant_id && !scope.created_by) throw new Error('Purchase invoice scope is unavailable');
  return readAllPortalRows(() => {
    let query = supabase.from('supplier_invoices').select('*');
    if (scope.restaurant_id) query = query.eq('restaurant_id', scope.restaurant_id);
    else query = query.eq('created_by', scope.created_by);
    if (scope.branch) query = query.eq('branch', scope.branch);
    return query.order('date', { ascending: false }).order('id', { ascending: true });
  });
}

export function computeProcurementKPIs(invoices = []) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const thisMonthStart = today.substring(0, 7) + '-01';

  // KPI must include Approved supplier invoices only
  const approvedInvoices = invoices.filter(i =>
    !['draft', 'cancelled', 'canceled', 'void', 'voided', 'deleted', 'rejected'].includes(i.status) &&
    i.approval_status !== 'rejected' &&
    (['approved', 'auto_approved'].includes(i.approval_status) || ['approved', 'paid', 'partial'].includes(i.status))
  );

  // Use invoice transaction date (purchase date), never created_at
  const purchasesToday = approvedInvoices
    .filter(i => i.date === today)
    .reduce((s, i) => s + asFiniteNumber(i.total_amount), 0);

  const purchasesThisMonth = approvedInvoices
    .filter(i => i.date >= thisMonthStart && i.date <= today)
    .reduce((s, i) => s + asFiniteNumber(i.total_amount), 0);

  const outstandingPayables = roundMoney(approvedInvoices.reduce((sum, invoice) =>
    sum + supplierOutstandingAmount(invoice), 0));
  const overduePayables = roundMoney(approvedInvoices.reduce((sum, invoice) =>
    sum + (getOverdueInfo(invoice).isOverdue ? supplierOutstandingAmount(invoice) : 0), 0));

  // Top supplier by total spend (Approved only)
  const supplierSpend = Object.create(null);
  approvedInvoices.forEach(i => {
    const name = i.supplier_name || 'Unknown';
    supplierSpend[name] = (supplierSpend[name] || 0) + asFiniteNumber(i.total_amount);
  });
  const topSupplier = Object.entries(supplierSpend).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';

  // Most purchased product (Approved only)
  const productQty = Object.create(null);
  approvedInvoices.forEach(i => {
    (Array.isArray(i.items) ? i.items : []).forEach(item => {
      const name = item.product_name || 'Unknown';
      productQty[name] = (productQty[name] || 0) + asFiniteNumber(item.quantity);
    });
  });
  const mostPurchasedProduct = Object.entries(productQty).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';

  const avgPurchaseCost = approvedInvoices.length > 0
    ? approvedInvoices.reduce((s, i) => s + asFiniteNumber(i.total_amount), 0) / approvedInvoices.length
    : 0;

  const inventoryValueAdded = approvedInvoices
    .reduce((s, i) => s + asFiniteNumber(i.subtotal ?? i.total_amount), 0);

  return {
    purchasesToday,
    purchasesThisMonth,
    outstandingPayables,
    overduePayables,
    topSupplier,
    mostPurchasedProduct,
    avgPurchaseCost,
    inventoryValueAdded,
  };
}

// ── Distribute Additional Costs Proportionally ────────────────────────────
export function distributeAdditionalCosts(items = [], additionalCosts = []) {
  const normalizedItems = normalizePurchaseLines(items);
  const totalAdditional = roundMoney((Array.isArray(additionalCosts) ? additionalCosts : []).reduce(
    (sum, cost) => sum + Math.max(0, asFiniteNumber(cost?.amount)),
    0,
  ));
  if (totalAdditional === 0 || normalizedItems.length === 0) return normalizedItems;

  const subtotal = roundMoney(normalizedItems.reduce((sum, item) => sum + item.line_total, 0));
  if (subtotal === 0) return normalizedItems;

  // Allocate in integer minor units. A binary floating-point ratio can
  // fall just below an exact half-cent, unlike PostgreSQL numeric rounding.
  const subtotalCents = Math.round(subtotal * MONEY_FACTOR);
  const additionalCents = Math.round(totalAdditional * MONEY_FACTOR);
  if (!Number.isSafeInteger(subtotalCents) || !Number.isSafeInteger(additionalCents)) {
    throw new RangeError('Purchase cost allocation exceeds safe monetary precision.');
  }
  const denominator = BigInt(subtotalCents);
  const charge = BigInt(additionalCents);
  let cumulativeCents = 0n;
  let allocatedCents = 0n;
  return normalizedItems.map((item, index) => {
    cumulativeCents += BigInt(Math.round(item.line_total * MONEY_FACTOR));
    const targetCents = index === normalizedItems.length - 1
      ? charge
      : (2n * charge * cumulativeCents + denominator) / (2n * denominator);
    const allocatedCost = Number(targetCents - allocatedCents) / MONEY_FACTOR;
    allocatedCents = targetCents;
    return {
      ...item,
      allocated_additional_cost: allocatedCost,
      effective_unit_cost: roundMoney((item.line_total + allocatedCost) / item.quantity),
    };
  });
}
