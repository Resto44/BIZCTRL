import { supabase } from '@/api/supabaseClient';
import { equivalentProductBarcodes, parseReceivingBarcode } from '@/lib/barcodeScanner';

export const INVENTORY_PAGES = [
  { key: 'overview', path: '/inventory' },
  { key: 'stock', path: '/inventory/stock' },
  { key: 'operations', path: '/inventory/operations' },
  { key: 'control', path: '/inventory/control' },
];
export const EMPTY_INVENTORY = Object.freeze({ summary: {}, warehouses: [], branches: [], expiry: [], movements: [], replenishment: [], purchase_orders: [], documents: { total: 0, rows: [] } });
export async function inventoryRPC(name, params) {
  const { data, error } = await supabase.rpc(`erp_retail_inventory_${name}`, params);
  if (error) throw error;
  return data;
}

// Exact scanner lookup on the existing security-invoker inventory view.
// Keep the organization and optional branch/warehouse predicates outside OR.
export async function scanInventoryStock({ p_restaurant_id, p_branch_id, p_warehouse_id, p_query, p_page = 1, p_page_size = 30 }) {
  if (!p_restaurant_id) throw new Error('Invalid barcode or inventory scope.');
  const parsed = parseReceivingBarcode(p_query);
  const code = parsed.code;
  const literal = value => '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const size = Math.min(100, Math.max(1, Number(p_page_size) || 30));
  const offset = (Math.max(1, Number(p_page) || 1) - 1) * size;
  let query = supabase.from('retail_inventory_stock').select('*', { count: 'exact' }).eq('restaurant_id', p_restaurant_id);
  if (p_branch_id) query = query.eq('branch_id', p_branch_id);
  if (p_warehouse_id) query = query.eq('warehouse_id', p_warehouse_id);
  const predicates = equivalentProductBarcodes(parsed).map(value => 'barcode.eq.' + literal(value));
  // Only the literal scanner input can be a SKU, never a zero-padded alias.
  if (!parsed.gtin) {
    for (const sku of new Set([code, code.toUpperCase()])) predicates.push('sku.eq.' + literal(sku));
  }
  const { data, count, error } = await query.or(predicates.join(','))
    .order('name').order('branch_name').order('warehouse_name').order('id').range(offset, offset + size - 1);
  if (error) throw error;
  return { total: count ?? data?.length ?? 0, rows: data || [] };
}

export function productName(product, lang = 'en') {
  return product?.[`name_${lang}`] || product?.name || product?.product_name || product?.sku || '—';
}
export function parseOrderItems(items) {
  if (typeof items === 'string') { try { items = JSON.parse(items); } catch { return []; } }
  return Array.isArray(items) ? items : [];
}
export function documentActions(doc, { owner, edit, purchase, userId, branchId }) {
  if (!doc || !edit) return [];
  const source = !branchId || doc.branch_id === branchId;
  const destination = !branchId || doc.destination_branch_id === branchId;
  const actions = [];
  if (doc.kind === 'count' && doc.status === 'draft' && source) actions.push('save_count', 'submit');
  if (doc.status === 'requested' && source) {
    if (doc.kind === 'receipt' && purchase) actions.push('receive');
    else if (doc.kind !== 'receipt' && owner) actions.push('approve', 'reject');
  }
  if (doc.kind === 'transfer' && doc.status === 'approved' && source) actions.push('dispatch');
  if (doc.kind === 'transfer' && doc.status === 'in_transit' && destination) actions.push('receive');
  if (['draft', 'requested', 'approved'].includes(doc.status) && source && (owner || doc.created_by === userId) && !(doc.kind === 'reorder' && doc.status === 'approved')) actions.push('cancel');
  return actions;
}
export function validateInventoryLines(kind, lines) {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 100) return 'Select 1–100 products.';
  if (lines.some((l) => !l.product_id || !Number.isFinite(Number(l.quantity)) || Number(l.quantity) === 0 || (kind !== 'adjustment' && Number(l.quantity) < 0) || !Number.isFinite(Number(l.unit_cost)) || Number(l.unit_cost) < 0)) return 'Enter valid quantities and costs.';
  return null;
}
export function csvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  const text = String(value ?? '');
  return `"${(/^[=+\-@\t\r]/.test(text) ? "'" : '') + text.replaceAll('"', '""')}"`;
}
