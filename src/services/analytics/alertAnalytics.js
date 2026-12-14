/**
 * alertAnalytics.js — Compatibility shim.
 * Provides generateOperationalAlerts and ALERT_SEVERITY used by OperationalAlerts.
 */

import { readAllPortalRows } from '@/lib/portalReliability';
import { supabase } from '@/api/supabaseClient';
import { formatDate, getDateRange } from '@/lib/helpers';

export const ALERT_SEVERITY = {
  INFO: 'info',
  WARNING: 'warning',
  CRITICAL: 'critical',
};

export async function generateOperationalAlerts(restaurantId, branchId = null) {
  if (!restaurantId) throw new Error('Restaurant scope unavailable');
  const rows = (table, refine = q => q) => readAllPortalRows(() => {
    const query = supabase.from(table).select('*').eq('restaurant_id', restaurantId);
    return refine(branchId ? query.eq('branch_id', branchId) : query).order('id');
  });
  const alerts = [];
  try {
    const dr = getDateRange('month');
    const fromStr = formatDate(dr.from);
    const toStr = formatDate(dr.to);

    const period = q => q.gte('date', fromStr).lte('date', toStr);
    const [sales, expenses, inventory, purchases] = await Promise.all([
      rows('daily_sales', q => period(q).in('closing_state', ['finalized', 'locked'])),
      rows('expenses', period),
      rows('inventory'),
      rows('supplier_invoices', q => period(q).in('approval_status', ['approved', 'auto_approved'])),
    ]);

    const filteredSales = sales.filter(s => s.date >= fromStr && s.date <= toStr);
    const revenue = filteredSales.reduce((s, x) => s + Number(x.total || 0), 0);
    const creditSales = filteredSales.reduce((s, x) => s + Number(x.credit || 0), 0);
    const purchaseCost = purchases.reduce((s, x) => s + Number(x.total_amount || 0), 0);
    const expenseCost = expenses.filter(e => e.date >= fromStr && e.date <= toStr).reduce((s, x) => s + Number(x.amount || 0), 0);
    const netProfit = revenue - purchaseCost - expenseCost;

    // Credit ratio alert
    if (revenue > 0 && (creditSales / revenue) > 0.3) {
      alerts.push({
        id: 'high_credit',
        severity: ALERT_SEVERITY.WARNING,
        title: 'High Credit Sales',
        message: `Credit sales are ${((creditSales / revenue) * 100).toFixed(1)}% of revenue`,
        value: creditSales,
        threshold: revenue * 0.3,
      });
    }

    // Profit alert
    if (netProfit < 0) {
      alerts.push({
        id: 'negative_profit',
        severity: ALERT_SEVERITY.CRITICAL,
        title: 'Sales below purchases and expenses',
        message: 'Recorded sales are below purchases and expenses this month; this is not a net-profit calculation.',
        value: netProfit,
        threshold: 0,
      });
    }

    // Food cost alert
    if (revenue > 0 && (purchaseCost / revenue) > 0.4) {
      alerts.push({
        id: 'high_food_cost',
        severity: ALERT_SEVERITY.WARNING,
        title: 'High Purchase-to-Sales Ratio',
        message: `Purchase cost is ${((purchaseCost / revenue) * 100).toFixed(1)}% of revenue`,
        value: purchaseCost,
        threshold: revenue * 0.4,
      });
    }

    // Low stock alerts
    const lowStockItems = inventory.filter(i => i.low_stock_threshold != null && Number(i.quantity || 0) <= Number(i.low_stock_threshold));
    if (lowStockItems.length > 0) {
      alerts.push({
        id: 'low_stock',
        severity: ALERT_SEVERITY.WARNING,
        title: 'Low Stock',
        message: `${lowStockItems.length} items below reorder level`,
        value: lowStockItems.length,
        threshold: 0,
        items: lowStockItems.map(i => i.product_name || i.name || ''),
      });
    }
  } catch (e) {
    throw e;
  }
  return alerts;
}
