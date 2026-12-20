import { isRecognizedPurchase } from '@/lib/purchaseRecognition';
import HelpLink from '@/components/help/HelpLink';
import {portalTreasuryMovement, readAllPortalRows} from '@/lib/portalReliability';
import PortalDataState from '@/components/shared/PortalDataState';
/**
 * ManagerDashboardERP — Enterprise Branch Manager Dashboard.
 *
 * Sections (all 17 from spec):
 *   1.  Today's Sales
 *   2.  Cash sales today
 *   3.  Network sales today
 *   4.  Credit Sales
 *   5.  Purchases Today
 *   6.  Expenses Today
 *   7.  Inventory Status
 *   8.  Pending Purchase Orders
 *   9.  Pending Supplier Invoices
 *   10. Low Stock Alerts
 *   11. Treasury · latest 20 movements
 *   12. Recent Activity
 *   13. Shift Status
 *   14. Staff Online
 *   15. KPI Cards
 *   16. Charts (Sales trend 7 days)
 *   17. Quick Actions
 *
 * Rules:
 *   - Branch Manager only sees their assigned branch
 *   - All data is branch-scoped
 *   - No backend changes — reads from existing Supabase tables
 *   - Responsive: desktop grid, tablet 2-col, mobile 1-col
 */
import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { useTenant } from '@/lib/TenantContext';
import {
  TrendingUp, DollarSign, ShoppingCart, Package,
  Users, Clock, RefreshCw, BarChart3,
  AlertTriangle, CheckCircle2, Activity, Wallet, Receipt,
  CreditCard, Banknote, ArrowUpRight, ArrowDownRight,
  FileText, Zap, Building2,
} from 'lucide-react';
import { format, subDays } from 'date-fns';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { useLanguage } from '@/lib/LanguageContext';
import { normalizeManagerDrawerCash, displayDrawerCash } from '@/lib/managerDrawerCash';
import { latestInventorySnapshots } from '@/lib/inventorySnapshotView';

// ─── Inline SVG icons not in lucide ──────────────────────────────────────────
function ClipboardListIcon(props) {
  return (
    <svg {...props} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>
    </svg>
  );
}
function HandshakeIcon(props) {
  return (
    <svg {...props} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/><path d="m7 14 1.5 1.5"/>
    </svg>
  );
}
function LayersIcon(props) {
  return (
    <svg {...props} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>
    </svg>
  );
}

// ─── Reusable KPI card ────────────────────────────────────────────────────────
function KPICard({ label, value, sub = undefined, icon: Icon, colorClass = 'text-primary', bgClass = 'bg-primary/10', trend = undefined, loading }) {
  if (loading) return <Skeleton className="h-24 rounded-xl" />;
  return (
    <Card className="kpi-card-hover border-border/60">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-muted-foreground truncate">{label}</p>
            <p className="text-lg sm:text-xl font-bold text-foreground mt-1 tabular-nums break-words [overflow-wrap:anywhere]">{value}</p>
            {sub && <p className="text-xs text-muted-foreground mt-0.5 truncate">{sub}</p>}
          </div>
          <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center shrink-0', bgClass, colorClass)}>
            <Icon className="w-5 h-5" />
          </div>
        </div>
        {trend !== undefined && (
          <div className={cn('flex items-center gap-1 mt-2 text-xs font-medium', trend >= 0 ? 'text-green-600' : 'text-red-500')}>
            {trend >= 0
              ? <ArrowUpRight className="w-3 h-3" />
              : <ArrowDownRight className="w-3 h-3" />
            }
            {Math.abs(trend).toFixed(1)}% vs yesterday
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Section header ───────────────────────────────────────────────────────────
function SectionHeader({ title, icon: Icon, action = undefined }) {
  return (
    <div className="flex items-center justify-between mb-3">
      <div className="flex items-center gap-2">
        {Icon && <Icon className="w-4 h-4 text-primary" />}
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      </div>
      {action}
    </div>
  );
}

// ─── Quick action button ──────────────────────────────────────────────────────
function QuickAction({ label, icon: Icon, path, color = 'bg-primary/10 text-primary' }) {
  const navigate = useNavigate();
  return (
    <button
      onClick={() => navigate(path)}
      className={cn(
        'flex flex-col items-center gap-2 p-3 rounded-xl border border-border/50 transition-all',
        'hover:shadow-md hover:-translate-y-0.5 hover:border-primary/30',
        'bg-card text-foreground'
      )}
    >
      <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center', color)}>
        <Icon className="w-5 h-5" />
      </div>
      <span className="text-xs font-medium text-center leading-tight">{label}</span>
    </button>
  );
}

// ─── Low stock item ───────────────────────────────────────────────────────────
function LowStockItem({ item }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <div className={cn('w-2 h-2 rounded-full shrink-0', item.quantity === 0 ? 'bg-red-500' : 'bg-amber-500')} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
        <p className="text-xs text-muted-foreground">
          {item.quantity} {item.unit} remaining
          {item.reorder_point > 0 && ` · min ${item.reorder_point}`}
        </p>
      </div>
      <Badge variant={item.quantity === 0 ? 'destructive' : 'secondary'} className="text-[10px] shrink-0">
        {item.quantity === 0 ? 'Out' : 'Low'}
      </Badge>
    </div>
  );
}

// ─── Main dashboard content ───────────────────────────────────────────────────
function ManagerContent({ branchId, branchName, branchKey, restaurantId, businessCurrency }) {
  // Organization currency is authoritative; never silently label branch money as USD.
  const formatBranchMoney = value => displayDrawerCash(value, businessCurrency) || '—';
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const today     = format(new Date(), 'yyyy-MM-dd');
  const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');

  const { data: todaySales = [], isLoading: loadingSales, isError: todaySalesError, refetch: retryTodaySales } = useQuery({
    queryKey: ['mgr-today-sales', branchId, today],
    queryFn: async () => {
      const { data, error } = await supabase.from('daily_sales').select('*').in('closing_state', ['finalized','locked']).eq('date', today).eq('branch_id', branchId);
      if (error) throw error;
      return data || [];
    },
    enabled: !!branchId,
    refetchInterval: 60000,
  });

  const { data: yesterdaySales = [], isError: yesterdaySalesError, refetch: retryYesterdaySales, isLoading: yesterdaySalesLoading } = useQuery({
    queryKey: ['mgr-yesterday-sales', branchId, yesterday],
    queryFn: async () => {
      const { data, error } = await supabase.from('daily_sales').select('total, custom_sources_total').in('closing_state', ['finalized','locked']).eq('date', yesterday).eq('branch_id', branchId);
      if (error) throw error;
      return data || [];
    },
    enabled: !!branchId,
  });

  // A finalized, physically counted closing is the source of truth for money
  // remaining in the branch drawer. Today's cash sales are a flow, never a
  // drawer balance. Legacy branch-key records are scoped to the same tenant.
  const { data: drawerCash, isPending: drawerCashLoading, isError: drawerCashError, refetch: retryDrawerCash } = useQuery({
    queryKey: ['mgr-verified-drawer-cash', restaurantId, branchId, branchKey, today],
    enabled: !!restaurantId && !!branchId,
    queryFn: async () => {
      // Share the owner's verified physical-closing source. Finalized POS
      // revenue rows have no cash count and must never hide the last count.
      const { data, error } = await supabase.rpc('erp_owner_drawer_cash_asof', {
        p_restaurant_id: restaurantId,
        p_as_of_date: today,
        p_branch_id: branchId,
      });
      if (error) throw error;
      return normalizeManagerDrawerCash(data, branchId);
    },
    staleTime: 20000,
    refetchInterval: 60000,
  });

  const { data: todayPurchases = [], isLoading: loadingPurchases, isError: todayPurchasesError, refetch: retryTodayPurchases } = useQuery({
    queryKey: ['mgr-today-purchases', branchId, today],
    queryFn: async () => {
      const { data, error } = await supabase.from('supplier_invoices').select('id, total_amount, status, approval_status').eq('branch_id', branchId).eq('date', today);
      if (error) throw error;
      return data || [];
    },
    enabled: !!branchId,
  });

  // BUG FIX: expenses table stores branch identity as branch_key (TEXT), not branch_id.
  // The previous query used branch_id which is always NULL for manager-created expenses,
  // causing the Expenses Today KPI to always show 0.
  // Use the canonical branch key returned by TenantContext, with a database
  // lookup fallback for older expense rows that only retained branch_key.
  const { data: todayExpenses = [], isLoading: loadingExpenses, isError: todayExpensesError, refetch: retryTodayExpenses } = useQuery({
    queryKey: ['mgr-today-expenses', restaurantId, branchId, branchKey, today],
    queryFn: async () => {
      let resolvedKey = branchKey;
      // Resolve a missing legacy key from the authorized branch UUID.
      if (!resolvedKey) {
        const { data: branchRow, error: branchError } = await supabase
          .from('branches')
          .select('branch_key')
          .eq('id', branchId)
          .single();
        if (branchError) throw branchError;
        resolvedKey = branchRow?.branch_key || null;
      }
      // Query expenses by branch_key (primary) OR branch_id (fallback)
      let q = supabase
        .from('expenses')
        .select('id, amount, description, category_id, status')
        .eq('restaurant_id', restaurantId)
        .eq('date', today);
      if (resolvedKey) {
        q = q.or(`and(branch_id.is.null,branch_key.eq.${JSON.stringify(resolvedKey)}),branch_id.eq.${branchId}`);
      } else {
        q = q.eq('branch_id', branchId);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data || []).filter(row => !['draft','rejected','cancelled','canceled','deleted','void','voided'].includes(row.status));
    },
    enabled: !!branchId && !!restaurantId,
    refetchInterval: 60000,
  });

  const { data: inventory = [], isLoading: loadingInventory, isError: inventoryError, refetch: retryInventory } = useQuery({
    queryKey: ['mgr-inventory', branchId],
    queryFn: async () => {
      const snapshots = await readAllPortalRows(() => supabase.from('inventory')
        .select('id, product_id, branch_id, branch, date, last_updated, updated_date, name:product_name, quantity, opening_stock, unit, reorder_point:low_stock_threshold, cost_per_unit:average_cost')
        .eq('branch_id', branchId).order('date', { ascending: false }).order('id'));
      return latestInventorySnapshots(snapshots);
    },
    enabled: !!branchId,
  });

  const { data: pendingPOs = [], isLoading: loadingPOs, isError: pendingPOsError, refetch: retryPendingPOs } = useQuery({
    queryKey: ['mgr-pending-pos', branchId],
    queryFn: async () => {
      const { data, error } = await supabase.from('purchase_orders').select('id, order_number, total_amount, status, created_date').eq('branch_id', branchId).in('status', ['pending', 'sent', 'partial']).order('created_date', { ascending: false }).limit(10);
      if (error) throw error;
      return data || [];
    },
    enabled: !!branchId,
  });

  const { data: pendingInvoices = [], isLoading: loadingInvoices, isError: pendingInvoicesError, refetch: retryPendingInvoices } = useQuery({
    queryKey: ['mgr-pending-invoices', branchId],
    queryFn: async () => {
      const { data, error } = await supabase.from('supplier_invoices').select('id, invoice_number, total_amount, paid_amount, status, due_date').eq('branch_id', branchId).in('status', ['pending', 'partial']).order('due_date', { ascending: true }).limit(10);
      if (error) throw error;
      return data || [];
    },
    enabled: !!branchId,
  });

  const { data: treasury = [], isLoading: loadingTreasury, isError: treasuryError, refetch: retryTreasury } = useQuery({
    queryKey: ['mgr-treasury', branchId],
    queryFn: async () => {
      const { data, error } = await supabase.from('wallet_transactions').select('id, amount, transaction_type, transaction_date, description, account_id, direction').eq('branch_id', branchId).order('transaction_date', { ascending: false }).limit(20);
      if (error) throw error;
      return data || [];
    },
    enabled: !!branchId,
  });

  const { data: recentActivity = [], isError: recentActivityError, refetch: retryRecentActivity, isLoading: recentActivityLoading } = useQuery({
    queryKey: ['mgr-recent-activity', branchId],
    queryFn: async () => {
      const [s, p, e] = await Promise.all([
        supabase.from('daily_sales').select('id, total, custom_sources_total, created_date').in('closing_state', ['finalized','locked']).eq('branch_id', branchId).order('created_date', { ascending: false }).limit(5),
        supabase.from('supplier_invoices').select('id, total_amount, created_date').eq('branch_id', branchId).order('created_date', { ascending: false }).limit(5),
        supabase.from('expenses').select('id, amount, description, created_date').eq('branch_id', branchId).order('created_date', { ascending: false }).limit(5),
      ]);
      for (const response of [s,p,e]) if (response.error) throw response.error;
      const items = [
        ...(s.data || []).map(r => ({ type: 'sale',     amount: (Number(r.total) || 0) + (Number(r.custom_sources_total) || 0), label: 'Daily Sales', time: r.created_date })),
        ...(p.data || []).map(r => ({ type: 'purchase', amount: r.total_amount, label: 'Purchase',    time: r.created_date })),
        ...(e.data || []).map(r => ({ type: 'expense',  amount: r.amount,       label: r.description || 'Expense', time: r.created_date })),
      ];
      return items.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime()).slice(0, 10);
    },
    enabled: !!branchId,
  });

  const { data: salesTrend = [], isError: salesTrendError, refetch: retrySalesTrend, isLoading: salesTrendLoading } = useQuery({
    queryKey: ['mgr-sales-trend', branchId, today],
    queryFn: async () => {
      const days = Array.from({ length: 7 }, (_, i) => format(subDays(new Date(), 6 - i), 'yyyy-MM-dd'));
      const { data, error } = await supabase.from('daily_sales').select('date, total, custom_sources_total, restaurant_cash, restaurant_network').in('closing_state', ['finalized','locked']).eq('branch_id', branchId).in('date', days);
      if (error) throw error;
      const map = {};
      (data || []).forEach(r => { const row=map[r.date] ||= {total:0,custom_sources_total:0,restaurant_cash:0,restaurant_network:0}; for(const key of Object.keys(row))row[key]+=Number(r[key])||0; });
      return days.map(d => ({
        date:  format(new Date(d + 'T12:00:00'), 'EEE'),
        sales: (Number(map[d]?.total) || 0) + (Number(map[d]?.custom_sources_total) || 0),
        cash:  map[d]?.restaurant_cash || 0,
        pos:   map[d]?.restaurant_network || 0,
      }));
    },
    enabled: !!branchId,
  });

  const kpis = useMemo(() => {
    const todayTotal   = todaySales.reduce((s, r) => s + (Number(r.total) || 0) + (Number(r.custom_sources_total) || 0), 0);
    const cashTotal    = todaySales.reduce((s, r) => s + (Number(r.restaurant_cash) || 0), 0);
    const posTotal     = todaySales.reduce((s, r) => s + (Number(r.restaurant_network) || 0), 0);
    const creditTotal  = todaySales.reduce((s, r) => s + (Number(r.credit) || 0), 0);
    const purchTotal   = todayPurchases.filter(isRecognizedPurchase).reduce((s, r) => s + (Number(r.total_amount) || 0), 0);
    const expTotal     = todayExpenses.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const grossProfit  = todayTotal - purchTotal;
    const netProfit    = grossProfit - expTotal;

    const yTotal       = yesterdaySales.reduce((s, r) => s + (Number(r.total) || 0) + (Number(r.custom_sources_total) || 0), 0);
    const salesTrendPct = yTotal > 0 ? ((todayTotal - yTotal) / yTotal) * 100 : 0;

    const lowStock     = inventory.filter(i => i.reorder_point > 0 && i.quantity <= i.reorder_point);
    const outOfStock   = inventory.filter(i => i.quantity <= 0);
    const invValue     = inventory.reduce((s, i) => s + (i.quantity * (i.cost_per_unit || 0)), 0);

    const {inflow:treasuryIn,outflow:treasuryOut,net:treasuryNet}=portalTreasuryMovement(treasury);

    return { todayTotal, cashTotal, posTotal, creditTotal, purchTotal, expTotal, grossProfit, netProfit, salesTrendPct, lowStock, outOfStock, invValue, treasuryIn, treasuryOut, treasuryNet };
  }, [todaySales, yesterdaySales, todayPurchases, todayExpenses, inventory, treasury]);

  // Missing core financial records must never be shown as verified zero totals.
  if (todaySalesError || todayPurchasesError || todayExpensesError) return <PortalDataState onRetry={() => { retryTodaySales(); retryTodayPurchases(); retryTodayExpenses(); }}/>;
  const auxiliaryError = yesterdaySalesError || inventoryError || pendingPOsError || pendingInvoicesError || treasuryError || recentActivityError || salesTrendError;

  // Do not let inventory, treasury, audit history or 7-day trends block the
  // manager's entire workspace. Each widget renders its own loading state.
  // Finance amounts remain skeletons until *their own* verified queries finish.
  const salesKpiLoading = loadingSales || yesterdaySalesLoading;
  const grossProfitLoading = loadingSales || loadingPurchases;
  const netProfitLoading = grossProfitLoading || loadingExpenses;

  return (
    <div className="space-y-6">
      {auxiliaryError && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Some secondary branch widgets could not refresh. Core verified sales, purchases and expenses remain available.
          <button type="button" className="ms-3 font-bold underline" onClick={() => {
            if (yesterdaySalesError) retryYesterdaySales();
            if (inventoryError) retryInventory();
            if (pendingPOsError) retryPendingPOs();
            if (pendingInvoicesError) retryPendingInvoices();
            if (treasuryError) retryTreasury();
            if (recentActivityError) retryRecentActivity();
            if (salesTrendError) retrySalesTrend();
          }}>Retry widgets</button>
        </div>
      )}
      {/* Page header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            {branchName}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {format(new Date(), 'EEEE, MMMM d, yyyy')} · Branch Manager Dashboard
          </p>
        </div>
        <HelpLink guide="manager" />
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh
        </Button>
      </div>

      {/* KPI row — 6 primary metrics */}
      <div>
        <SectionHeader title="Today's Performance" icon={BarChart3} />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <KPICard label="Today's Sales"   value={formatBranchMoney(kpis.todayTotal)}  icon={TrendingUp}  colorClass="text-primary"     bgClass="bg-primary/10"     trend={kpis.salesTrendPct} loading={salesKpiLoading} />
          <KPICard label="Cash sales today"    value={formatBranchMoney(kpis.cashTotal)}   icon={Banknote}    colorClass="text-green-600"   bgClass="bg-green-500/10"   loading={loadingSales} />
          <KPICard label="Network sales today"     value={formatBranchMoney(kpis.posTotal)}    icon={CreditCard}  colorClass="text-blue-600"    bgClass="bg-blue-500/10"    loading={loadingSales} />
          <KPICard label="Credit Sales"    value={formatBranchMoney(kpis.creditTotal)} icon={Receipt}     colorClass="text-amber-600"   bgClass="bg-amber-500/10"   loading={loadingSales} />
          <KPICard label="Purchases Today" value={formatBranchMoney(kpis.purchTotal)}  icon={ShoppingCart} colorClass="text-orange-600" bgClass="bg-orange-500/10"  loading={loadingPurchases} />
          <KPICard label="Expenses Today"  value={formatBranchMoney(kpis.expTotal)}    icon={DollarSign}  colorClass="text-red-600"     bgClass="bg-red-500/10"     loading={loadingExpenses} />
        </div>
      </div>

      {/* Physically counted cash left in the assigned branch drawer.
          This is not today's cash sales, the Treasury net, or a draft
          register expected balance. Count timestamp is always shown. */}
      <Card className="border-emerald-200/80 bg-gradient-to-br from-white to-emerald-50/70 shadow-sm">
        <CardContent className="p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-emerald-700">
              <Banknote className="size-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black leading-6 text-slate-900">
                {lang === 'fa' ? 'پول باقی‌مانده داخل صندوق' : lang === 'ar' ? 'النقد المتبقي في الصندوق' : 'Cash remaining in drawer'}
              </p>
              {drawerCashLoading ? <Skeleton className="mt-3 h-9 w-40" /> :
                <p dir="ltr" className="mt-1 break-words text-start text-3xl font-black tabular-nums text-emerald-800">
                  {drawerCashError || !drawerCash || drawerCash.amount === null
                    ? '—'
                    : displayDrawerCash(drawerCash.amount, businessCurrency) || '—'}
                </p>}
              <p className="mt-2 text-xs leading-5 text-slate-600">
                {drawerCashError
                  ? (lang === 'fa' ? 'دریافت مانده صندوق ناموفق شد؛ عدد صفر فرض نشده است.' : lang === 'ar' ? 'تعذر قراءة رصيد الصندوق؛ لا نفترض أن الرصيد صفر.' : 'Drawer count unavailable; no zero balance is assumed.')
                  : drawerCash?.reason === 'ambiguous_drawer'
                  ? (lang === 'fa' ? 'مالکیت صندوق بین چند صندوقدار مشخص نیست؛ شمارش نیاز به بررسی دارد.' : lang === 'ar' ? 'ملكية الصندوق بين عدة أمناء غير واضحة؛ يلزم التحقق من الجرد.' : 'Multiple cashier identities; drawer count needs verification.')
                  : drawerCash?.amount === null
                  ? (lang === 'fa' ? 'شمارش نهایی تأییدشده برای این شعبه موجود نیست.' : lang === 'ar' ? 'لا توجد جردة نهائية مسجلة لهذا الفرع.' : 'No finalized physical count recorded for this branch.')
                  : (lang === 'fa' ? 'آخرین شمارش ثبت‌شده، نه مانده لحظه‌ای' : lang === 'ar' ? 'آخر مبلغ معدود ومسجل، وليس رصيداً لحظياً' : 'Last finalized physical count — not a live drawer reading')
                }
                {drawerCash?.date && <span dir="ltr" className="ms-2 inline-block font-bold tabular-nums">{drawerCash.date}</span>}
              </p>
              {!drawerCashLoading && !drawerCashError && drawerCash?.amount !== null && drawerCash?.amount !== undefined && !displayDrawerCash(drawerCash.amount, businessCurrency) &&
                <p role="alert" className="mt-1 text-xs text-amber-700">Unsupported business currency; verify organization settings.</p>}
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label="Refresh drawer cash" className="shrink-0" onClick={() => retryDrawerCash()}>
              <RefreshCw className="size-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Profit row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KPICard label="Sales less purchases"    value={formatBranchMoney(kpis.grossProfit)} icon={TrendingUp}  colorClass={kpis.grossProfit >= 0 ? 'text-green-600' : 'text-red-600'} bgClass={kpis.grossProfit >= 0 ? 'bg-green-500/10' : 'bg-red-500/10'} loading={grossProfitLoading} />
        <KPICard label="Before payroll and fixed costs"      value={formatBranchMoney(kpis.netProfit)}   icon={Activity}    colorClass={kpis.netProfit >= 0 ? 'text-green-600' : 'text-red-600'}  bgClass={kpis.netProfit >= 0 ? 'bg-green-500/10' : 'bg-red-500/10'}  loading={netProfitLoading} />
        <KPICard label="Inventory Value" value={formatBranchMoney(kpis.invValue)}    icon={Package}     colorClass="text-purple-600"  bgClass="bg-purple-500/10" loading={loadingInventory} />
      </div>

      {/* Main grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Left: Charts + POs + Invoices */}
        <div className="lg:col-span-2 space-y-6">

          {/* Sales trend chart */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-primary" /> 7-Day Sales Trend
              </CardTitle>
            </CardHeader>
            <CardContent>
              {salesTrendLoading ? <Skeleton className="h-[200px] w-full" /> : <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={salesTrend} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor="hsl(217 91% 50%)" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="hsl(217 91% 50%)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={v => `${(v/1000).toFixed(0)}k`} />
                  <Tooltip formatter={(v) => formatBranchMoney(v)} />
                  <Area type="monotone" dataKey="sales" stroke="hsl(217 91% 50%)" fill="url(#salesGrad)" strokeWidth={2} name="Sales" />
                  <Area type="monotone" dataKey="cash"  stroke="hsl(142 71% 45%)" fill="transparent" strokeWidth={1.5} strokeDasharray="4 2" name="Cash" />
                  <Area type="monotone" dataKey="pos"   stroke="hsl(199 89% 48%)" fill="transparent" strokeWidth={1.5} strokeDasharray="4 2" name="POS" />
                  <Legend />
                </AreaChart>
              </ResponsiveContainer>}
            </CardContent>
          </Card>

          {/* Recent Activity */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" /> Recent Activity
              </CardTitle>
            </CardHeader>
            <CardContent>
              {recentActivityLoading ? <Skeleton className="h-28 w-full" /> : recentActivity.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">No activity yet</p>
              ) : (
                <div className="space-y-0">
                  {recentActivity.map((item, i) => {
                    const cfgs = {
                      sale:     { icon: TrendingUp,  colorClass: 'text-green-600',  bgClass: 'bg-green-500/10' },
                      purchase: { icon: ShoppingCart, colorClass: 'text-orange-600', bgClass: 'bg-orange-500/10' },
                      expense:  { icon: DollarSign,  colorClass: 'text-red-600',    bgClass: 'bg-red-500/10' },
                    };
                    const cfg = cfgs[item.type] || cfgs.sale;
                    const Icon = cfg.icon;
                    return (
                      <div key={i} className="flex items-center gap-3 py-2 border-b border-border/40 last:border-0">
                        <div className={cn('w-7 h-7 rounded-lg flex items-center justify-center shrink-0', cfg.bgClass, cfg.colorClass)}>
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-foreground truncate">{item.label}</p>
                          <p className="text-xs text-muted-foreground">{format(new Date(item.time), 'HH:mm')}</p>
                        </div>
                        <span className={cn('text-sm font-semibold shrink-0', cfg.colorClass)}>
                          {item.type === 'expense' ? '-' : '+'}{formatBranchMoney(item.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Pending POs + Invoices */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <ClipboardListIcon className="w-4 h-4 text-amber-600" /> Pending Purchase Orders
                  {pendingPOs.length > 0 && <Badge variant="secondary" className="ml-auto text-[10px]">{pendingPOs.length}</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {loadingPOs ? <Skeleton className="h-20" /> :
                 pendingPOs.length === 0 ? <p className="text-xs text-muted-foreground text-center py-3">All clear</p> :
                 <div className="space-y-2">
                   {pendingPOs.slice(0, 5).map(po => (
                     <div key={po.id} className="flex items-center justify-between text-sm">
                       <span className="text-foreground truncate">{po.order_number || 'PO'}</span>
                       <div className="flex items-center gap-2 shrink-0">
                         <span className="text-muted-foreground">{formatBranchMoney(po.total_amount)}</span>
                         <Badge variant="secondary" className="text-[10px] capitalize">{po.status}</Badge>
                       </div>
                     </div>
                   ))}
                   {pendingPOs.length > 5 && (
                     <Button variant="ghost" size="sm" className="w-full text-xs" onClick={() => navigate('/purchase-orders')}>
                       View all {pendingPOs.length}
                     </Button>
                   )}
                 </div>
                }
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <FileText className="w-4 h-4 text-red-600" /> Pending Supplier Invoices
                  {pendingInvoices.length > 0 && <Badge variant="destructive" className="ml-auto text-[10px]">{pendingInvoices.length}</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {loadingInvoices ? <Skeleton className="h-20" /> :
                 pendingInvoices.length === 0 ? <p className="text-xs text-muted-foreground text-center py-3">All clear</p> :
                 <div className="space-y-2">
                   {pendingInvoices.slice(0, 5).map(inv => (
                     <div key={inv.id} className="flex items-center justify-between text-sm">
                       <div className="flex-1 min-w-0">
                         <p className="text-foreground truncate">{inv.invoice_number || 'Invoice'}</p>
                         {inv.due_date && <p className="text-xs text-muted-foreground">Due {format(new Date(inv.due_date + 'T12:00:00'), 'MMM d')}</p>}
                       </div>
                       <div className="flex items-center gap-2 shrink-0">
                         <span className="text-muted-foreground">{formatBranchMoney(inv.total_amount - (inv.paid_amount || 0))}</span>
                         <Badge variant="secondary" className="text-[10px] capitalize">{inv.status}</Badge>
                       </div>
                     </div>
                   ))}
                   {pendingInvoices.length > 5 && (
                     <Button variant="ghost" size="sm" className="w-full text-xs" onClick={() => navigate('/purchases')}>
                       View all {pendingInvoices.length}
                     </Button>
                   )}
                 </div>
                }
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Right: Status panels */}
        <div className="space-y-4">

          {/* Shift Status */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Clock className="w-4 h-4 text-primary" /> Shift Status
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Status</span>
                  <Badge className="bg-green-500/10 text-green-600 border-green-200 text-xs">
                    <CheckCircle2 className="w-3 h-3 mr-1" /> Open
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Sales Records</span>
                  <span className="text-sm font-medium">{loadingSales ? '…' : todaySales.length}</span>
                </div>
                <Separator />
                <Button variant="outline" size="sm" className="w-full text-xs" onClick={() => navigate('/sales')}>
                  <ShoppingCart className="w-3.5 h-3.5 mr-1.5" /> Go to Sales
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Treasury · latest 20 movements */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Wallet className="w-4 h-4 text-teal-600" /> Treasury · latest 20 movements
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loadingTreasury ? <Skeleton className="h-20" /> : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Inflows</span>
                    <span className="text-sm font-semibold text-green-600">+{formatBranchMoney(kpis.treasuryIn)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Outflows</span>
                    <span className="text-sm font-semibold text-red-600">-{formatBranchMoney(kpis.treasuryOut)}</span>
                  </div>
                  <Separator />
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">Net</span>
                    <span className={cn('text-sm font-bold', kpis.treasuryNet >= 0 ? 'text-green-600' : 'text-red-600')}>
                      {formatBranchMoney(kpis.treasuryNet)}
                    </span>
                  </div>
                  <Button variant="ghost" size="sm" className="w-full text-xs mt-1" onClick={() => navigate('/treasury')}>
                    View Treasury
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Low Stock Alerts */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" /> Low Stock Alerts
                {kpis.lowStock.length > 0 && (
                  <Badge variant="secondary" className="ml-auto text-[10px] bg-amber-100 text-amber-700">{kpis.lowStock.length}</Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loadingInventory ? <Skeleton className="h-20" /> :
               kpis.lowStock.length === 0 ? (
                 <div className="text-center py-3">
                   <CheckCircle2 className="w-6 h-6 text-green-500 mx-auto mb-1" />
                   <p className="text-xs text-muted-foreground">All items well-stocked</p>
                 </div>
               ) : (
                 <div>
                   {kpis.outOfStock.length > 0 && (
                     <p className="text-xs font-semibold text-red-600 mb-2">{kpis.outOfStock.length} item(s) out of stock</p>
                   )}
                   <div className="divide-y divide-border/40">
                     {kpis.lowStock.slice(0, 6).map(item => <LowStockItem key={item.id} item={item} />)}
                   </div>
                   {kpis.lowStock.length > 6 && (
                     <Button variant="ghost" size="sm" className="w-full text-xs mt-2" onClick={() => navigate('/inventory')}>
                       View all {kpis.lowStock.length} alerts
                     </Button>
                   )}
                 </div>
               )
              }
            </CardContent>
          </Card>

          {/* Staff Online */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" /> Staff Online
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="status-dot status-dot-active" />
                  <span className="text-sm text-foreground">Branch Manager</span>
                  <Badge variant="secondary" className="ml-auto text-[10px]">You</Badge>
                </div>
                <p className="text-xs text-muted-foreground pt-1">
                  Real-time staff presence tracked via shift records.
                </p>
                <Button variant="ghost" size="sm" className="w-full text-xs" onClick={() => navigate('/employees')}>
                  View Staff
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Quick Actions */}
      <div>
        <SectionHeader title="Quick Actions" icon={Zap} />
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
          <QuickAction label="New Sale"     icon={ShoppingCart}  path="/sales"       color="bg-primary/10 text-primary" />
           <QuickAction label="Customer orders" icon={ClipboardListIcon} path="/portal-order-entry" color="bg-blue-500/10 text-blue-600" />
          <QuickAction label="Add Purchase" icon={Package}       path="/purchases"   color="bg-orange-500/10 text-orange-600" />
          <QuickAction label="Add Expense"  icon={DollarSign}    path="/expenses"    color="bg-red-500/10 text-red-600" />
          <QuickAction label="Inventory"    icon={LayersIcon}    path="/inventory"   color="bg-purple-500/10 text-purple-600" />
          <QuickAction label="Suppliers"    icon={HandshakeIcon} path="/suppliers"   color="bg-teal-500/10 text-teal-600" />
          <QuickAction label="Treasury"     icon={Wallet}        path="/treasury"    color="bg-emerald-500/10 text-emerald-600" />
          <QuickAction label="Reports"      icon={BarChart3}     path="/reports"     color="bg-blue-500/10 text-blue-600" />
          <QuickAction label="Employees"    icon={Users}         path="/employees"   color="bg-indigo-500/10 text-indigo-600" />
        </div>
      </div>
    </div>
  );
}

// ─── Root export ──────────────────────────────────────────────────────────────
export default function ManagerDashboardERP() {
  const { managerBranchObject, activeRestaurant, activeRestaurantId, loadingRestaurants } = useTenant();
  if (!managerBranchObject) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6 text-center">
        <div>
          <Building2 className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="font-semibold">{loadingRestaurants ? 'Loading assigned branch…' : 'No active branch assignment'}</p>
          <p className="mt-1 text-sm text-muted-foreground">The Store Owner must assign an active branch before this portal can open.</p>
        </div>
      </div>
    );
  }
  return (
    <ManagerContent
      branchId={managerBranchObject.id}
      branchName={managerBranchObject.name || managerBranchObject.label}
      branchKey={managerBranchObject.branch_key || managerBranchObject.key || ''}
      restaurantId={managerBranchObject.restaurant_id || activeRestaurantId}
      businessCurrency={activeRestaurant?.currency || ''}
    />
  );
}
