import { financialPortalRows } from '@/lib/financialPortalRows';
import { postedClosings, latestPostedCount } from '@/lib/postedDrawerSummary';
import { isRecognizedPurchase } from '@/lib/purchaseRecognition';
import { isOpenDebtRecord } from '@/lib/debtLedgerSummary';
const recordedExpense = row => !['void','voided','cancelled','canceled','deleted','rejected','draft'].includes(String(row.status || '').toLowerCase());
/**
 * CEODashboard — Executive CEO Dashboard
 * Shows: Today's Revenue, Today's Purchases, Sales less purchases, Today's estimate,
 *        Monthly Revenue, Monthly estimate, Year Revenue, Year estimate,
 *        Receivable, Payable, Cash Register, Treasury, Inventory Value,
 *        Estimated margin, Expense Ratio, Purchase Ratio
 */
import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { supabase } from '@/api/supabaseClient';
import { useLanguage } from '@/lib/LanguageContext';
import { useTenant } from '@/lib/TenantContext';
import {
  calculateSalesRevenue,
  tagExpensesWithCategories,
} from '@/lib/helpers';
import { computeProcurementKPIs } from '@/lib/procurementEngine';
import PageHeader from '@/components/shared/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import BranchSelect from '@/components/shared/BranchSelect';
import {
  DollarSign, ShoppingCart, TrendingUp,
  Wallet, Package, CreditCard, Banknote, Activity,
  BarChart3, Target, Zap, ArrowUpRight, ArrowDownRight,
} from 'lucide-react';
import {
  format, startOfMonth, endOfMonth, startOfYear, endOfYear,
} from 'date-fns';

function KpiCard({ title, value, subtitle, icon: Icon, color = 'blue', trend = undefined }) {
  const colorMap = {
    blue:   { bg: 'bg-blue-50 dark:bg-blue-950/50',     icon: 'text-blue-600',    border: 'border-blue-100 dark:border-blue-900/60',    val: 'text-blue-700 dark:text-blue-400' },
    green:  { bg: 'bg-emerald-50 dark:bg-emerald-950/50', icon: 'text-emerald-600', border: 'border-emerald-100 dark:border-emerald-900/60', val: 'text-emerald-700 dark:text-emerald-400' },
    amber:  { bg: 'bg-amber-50 dark:bg-amber-950/50',   icon: 'text-amber-600',   border: 'border-amber-100 dark:border-amber-900/60',   val: 'text-amber-700 dark:text-amber-400' },
    red:    { bg: 'bg-red-50 dark:bg-red-950/50',       icon: 'text-red-600',     border: 'border-red-100 dark:border-red-900/60',      val: 'text-red-700 dark:text-red-400' },
    purple: { bg: 'bg-purple-50 dark:bg-purple-950/50', icon: 'text-purple-600',  border: 'border-purple-100 dark:border-purple-900/60', val: 'text-purple-700 dark:text-purple-400' },
    indigo: { bg: 'bg-indigo-50 dark:bg-indigo-950/50', icon: 'text-indigo-600',  border: 'border-indigo-100 dark:border-indigo-900/60', val: 'text-indigo-700 dark:text-indigo-400' },
    orange: { bg: 'bg-orange-50 dark:bg-orange-950/50', icon: 'text-orange-600',  border: 'border-orange-100 dark:border-orange-900/60', val: 'text-orange-700 dark:text-orange-400' },
    cyan:   { bg: 'bg-cyan-50 dark:bg-cyan-950/50',     icon: 'text-cyan-600',    border: 'border-cyan-100 dark:border-cyan-900/60',    val: 'text-cyan-700 dark:text-cyan-400' },
    slate:  { bg: 'bg-slate-50 dark:bg-slate-900/50',   icon: 'text-slate-600',   border: 'border-slate-200 dark:border-slate-700',     val: 'text-slate-700 dark:text-slate-300' },
  };
  const c = colorMap[color] || colorMap.blue;
  return (
    <Card className={`border ${c.border} transition-all duration-200`}>
      <CardContent className="p-3.5">
        <div className="flex items-start justify-between mb-2">
          <div className={`w-9 h-9 rounded-xl ${c.bg} flex items-center justify-center`}>
            <Icon className={`w-4 h-4 ${c.icon}`} />
          </div>
          {trend !== undefined && (
            <span className={`text-[10px] font-semibold flex items-center gap-0.5 ${trend >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
              {trend >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
              {Math.abs(trend).toFixed(1)}%
            </span>
          )}
        </div>
        <p className={`font-black text-lg leading-tight ${c.val}`}>{value}</p>
        <p className="text-[11px] font-medium text-muted-foreground mt-0.5 leading-tight">{title}</p>
        {subtitle && <p className="text-[10px] text-muted-foreground/70 mt-0.5 leading-tight">{subtitle}</p>}
      </CardContent>
    </Card>
  );
}

function SectionTitle({ children }) {
  return (
    <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mt-4 mb-2">{children}</p>
  );
}

export default function CEODashboard() {
  const { currency } = useLanguage();
  const { activeRestaurant } = useTenant();
  const [branch, setBranch] = useState('all');

  const fmt = (n) => `${currency}${(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const fmtPct = (n) => `${(n || 0).toFixed(1)}%`;

  const today      = format(new Date(), 'yyyy-MM-dd');
  const monthStart = format(startOfMonth(new Date()), 'yyyy-MM-dd');
  const monthEnd   = format(endOfMonth(new Date()), 'yyyy-MM-dd');
  const yearStart  = format(startOfYear(new Date()), 'yyyy-MM-dd');
  const yearEnd    = format(endOfYear(new Date()), 'yyyy-MM-dd');

  const enabled = !!activeRestaurant?.id;
  const orgFilter = activeRestaurant?.id ? { restaurant_id: activeRestaurant.id } : null;

  const branchFilter = (arr, field = 'branch') =>
    branch === 'all' ? arr : arr.filter(r => r[field] === branch);

  // ── Data Queries ─────────────────────────────────────────────────────────────
  const { data: todaySales = [], isLoading: loadingTodaySales, isError: todaySalesError } = useQuery({
    queryKey: ['ceo_sales_today', orgFilter, today, today],
    queryFn: () => financialPortalRows(supabase, 'daily_sales', activeRestaurant.id, today, today),
    staleTime: 15000, enabled,
  });

  const { data: monthSales = [], isLoading: loadingMonthSales, isError: monthSalesError } = useQuery({
    queryKey: ['ceo_sales_month', orgFilter, monthStart, monthEnd],
    queryFn: () => financialPortalRows(supabase, 'daily_sales', activeRestaurant.id, monthStart, monthEnd),
    staleTime: 60000, enabled,
    select: (data) => data.filter(s => s.date >= monthStart && s.date <= monthEnd),
  });

  const { data: yearSales = [], isLoading: loadingYearSales, isError: yearSalesError } = useQuery({
    queryKey: ['ceo_sales_year', orgFilter, yearStart, yearEnd],
    queryFn: () => financialPortalRows(supabase, 'daily_sales', activeRestaurant.id, yearStart, yearEnd),
    staleTime: 120000, enabled,
    select: (data) => data.filter(s => s.date >= yearStart && s.date <= yearEnd),
  });

  const { data: monthPurchases = [], isLoading: loadingPurchases, isError: monthPurchasesError } = useQuery({
    queryKey: ['ceo_purchases_month', activeRestaurant?.id, monthStart, monthEnd],
    queryFn: () => financialPortalRows(supabase, 'supplier_invoices', activeRestaurant.id, monthStart, monthEnd),
    staleTime: 60000, enabled,
  });

  const { data: yearPurchases = [], isLoading: yearPurchasesLoading, isError: yearPurchasesError } = useQuery({
    queryKey: ['ceo_purchases_year', activeRestaurant?.id, yearStart, yearEnd],
    queryFn: () => financialPortalRows(supabase, 'supplier_invoices', activeRestaurant.id, yearStart, yearEnd),
    staleTime: 120000, enabled,
  });

  const { data: allSupplierInvoices = [], isLoading: allSupplierInvoicesLoading, isError: allSupplierInvoicesError } = useQuery({
    queryKey: ['ceo_all_invoices', activeRestaurant?.id],
    queryFn: () => financialPortalRows(supabase, 'supplier_invoices', activeRestaurant.id),
    staleTime: 30000, enabled,
  });

  const { data: monthExpenses = [], isLoading: monthExpensesLoading, isError: monthExpensesError } = useQuery({
    queryKey: ['ceo_expenses_month', orgFilter, monthStart, monthEnd],
    queryFn: () => financialPortalRows(supabase, 'expenses', activeRestaurant.id, monthStart, monthEnd),
    staleTime: 60000, enabled,
    select: (data) => data.filter(e => e.date >= monthStart && e.date <= monthEnd),
  });

  const { data: yearExpenses = [], isLoading: yearExpensesLoading, isError: yearExpensesError } = useQuery({
    queryKey: ['ceo_expenses_year', orgFilter, yearStart, yearEnd],
    queryFn: () => financialPortalRows(supabase, 'expenses', activeRestaurant.id, yearStart, yearEnd),
    staleTime: 120000, enabled,
    select: (data) => data.filter(e => e.date >= yearStart && e.date <= yearEnd),
  });

  const { data: expenseCategories = [] } = useQuery({
    queryKey: ['ceo_exp_cats', activeRestaurant?.id],
    queryFn: () => base44.entities.ExpenseCategory
      ? base44.entities.ExpenseCategory.filter(
          activeRestaurant?.id ? { restaurant_id: activeRestaurant.id } : {}, 'sort_order', 500)
      : Promise.resolve([]),
    staleTime: 300000, enabled,
  });

  const { data: debtRecords = [], isLoading: debtRecordsLoading, isError: debtRecordsError } = useQuery({
    queryKey: ['ceo_debts', orgFilter],
    queryFn: () => financialPortalRows(supabase, 'debt_records', activeRestaurant.id),
    staleTime: 30000, enabled,
  });

  const { data: inventory = [], isLoading: inventoryLoading, isError: inventoryError } = useQuery({
    queryKey: ['ceo_inventory', orgFilter],
    queryFn: () => financialPortalRows(supabase, 'inventory', activeRestaurant.id),
    staleTime: 60000, enabled,
  });

  const { data: walletTransactions = [], isLoading: walletTransactionsLoading, isError: walletTransactionsError } = useQuery({
    queryKey: ['ceo_wallet', orgFilter],
    queryFn: () => financialPortalRows(supabase, 'wallet_transactions', activeRestaurant.id),
    staleTime: 30000, enabled,
  });

  // ── Calculations ─────────────────────────────────────────────────────────────
  const kpis = useMemo(() => {
    const bTodaySales  = branchFilter(postedClosings(todaySales));
    const bMonthSales  = branchFilter(postedClosings(monthSales));
    const bYearSales   = branchFilter(postedClosings(yearSales));
    const bMonthPurch  = branchFilter(monthPurchases.filter(isRecognizedPurchase));
    const bYearPurch   = branchFilter(yearPurchases.filter(isRecognizedPurchase));
    const bMonthExp    = branchFilter(monthExpenses.filter(recordedExpense), 'branch_key');
    const bYearExp     = branchFilter(yearExpenses.filter(recordedExpense), 'branch_key');
    const bInvoices    = branchFilter(allSupplierInvoices);
    const bInventory   = branchFilter(inventory);
    const bWallet      = branchFilter(walletTransactions);
    const bDebts       = branchFilter(debtRecords);

    // Today
    const todayRevenue = bTodaySales.reduce((s, r) => s + (calculateSalesRevenue(r, [])?.total || 0), 0);
    const todayPurchases = bMonthPurch.filter(p => p.date === today).reduce((s, p) => s + (Number(p.total_amount) || 0), 0);
    const todayGrossProfit = todayRevenue - todayPurchases;
    const taggedTodayExp = tagExpensesWithCategories(
      bMonthExp.filter(e => e.date === today),
      expenseCategories
    );
    const todayExpTotal = taggedTodayExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const todayNetProfit = todayGrossProfit - todayExpTotal;

    const cashRegister = latestPostedCount(bTodaySales);

    // Monthly
    const monthlyRevenue = bMonthSales.reduce((s, r) => s + (calculateSalesRevenue(r, [])?.total || 0), 0);
    const monthlyPurchases = bMonthPurch.reduce((s, p) => s + (Number(p.total_amount) || 0), 0);
    const taggedMonthExp = tagExpensesWithCategories(bMonthExp, expenseCategories);
    const monthlyExpenses = taggedMonthExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const monthlyGrossProfit = monthlyRevenue - monthlyPurchases;
    const monthlyProfit = monthlyGrossProfit - monthlyExpenses;

    // Yearly
    const yearRevenue = bYearSales.reduce((s, r) => s + (calculateSalesRevenue(r, [])?.total || 0), 0);
    const yearPurchasesTotal = bYearPurch.reduce((s, p) => s + (Number(p.total_amount) || 0), 0);
    const taggedYearExp = tagExpensesWithCategories(bYearExp, expenseCategories);
    const yearExpTotal = taggedYearExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const yearGrossProfit = yearRevenue - yearPurchasesTotal;
    const yearProfit = yearGrossProfit - yearExpTotal;

    // Ratios (monthly basis)
    const profitMargin = monthlyRevenue > 0 ? (monthlyProfit / monthlyRevenue) * 100 : 0;
    const expenseRatio = monthlyRevenue > 0 ? (monthlyExpenses / monthlyRevenue) * 100 : 0;
    const purchaseRatio = monthlyRevenue > 0 ? (monthlyPurchases / monthlyRevenue) * 100 : 0;

    // Receivable / Payable
    const receivable = bDebts
      .filter(d => d.type === 'receivable' && isOpenDebtRecord(d))
      .reduce((s, d) => s + (Number(d.remaining_amount) || 0), 0);

    const payableKpis = computeProcurementKPIs(bInvoices);
    const payable = payableKpis.outstandingPayables;

    // Treasury (wallet)
    const cashIn  = bWallet.filter(t => t.direction === 'in').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const cashOut = bWallet.filter(t => t.direction === 'out').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const treasury = cashIn - cashOut;

    // Inventory value
    const inventoryValue = bInventory.reduce((s, item) =>
      s + Number(item.total_value ?? ((item.quantity ?? 0) * (item.average_cost ?? item.unit_cost ?? item.avg_cost ?? item.cost_price ?? 0))), 0);

    return {
      todayRevenue, todayPurchases, todayGrossProfit, todayNetProfit,
      monthlyRevenue, monthlyProfit,
      yearRevenue, yearProfit,
      receivable, payable, cashRegister, treasury, inventoryValue,
      profitMargin, expenseRatio, purchaseRatio,
    };
  }, [todaySales, monthSales, yearSales, monthPurchases, yearPurchases, monthExpenses, yearExpenses,
      expenseCategories, debtRecords, allSupplierInvoices, inventory, walletTransactions, branch, today]);

  const isLoading = loadingTodaySales || loadingMonthSales || loadingYearSales || loadingPurchases || yearPurchasesLoading || allSupplierInvoicesLoading || monthExpensesLoading || yearExpensesLoading || debtRecordsLoading || inventoryLoading || walletTransactionsLoading;
  if (todaySalesError || monthSalesError || yearSalesError || monthPurchasesError || yearPurchasesError || allSupplierInvoicesError || monthExpensesError || yearExpensesError || debtRecordsError || inventoryError || walletTransactionsError) {
    return <div role="alert" className="p-4">Financial data unavailable. <button onClick={() => window.location.reload()}>Retry</button></div>;
  }

  return (
    <div className="min-w-0 space-y-3 pb-4 sm:space-y-4">
      <PageHeader title="CEO Dashboard" />

      <BranchSelect value={branch} onChange={setBranch} includeAll />

      {isLoading ? (
        <div className="owner-kpi-grid">
          {Array.from({ length: 16 }).map((_, i) => (
            <Card key={i} className="border border-border/50">
              <CardContent className="p-4">
                <div className="h-4 w-24 max-w-full bg-muted rounded mb-3 animate-pulse" />
                <div className="h-7 w-32 max-w-full bg-muted rounded mb-1 animate-pulse" />
                <div className="h-3 w-20 bg-muted rounded animate-pulse" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <>
          <SectionTitle>Today</SectionTitle>
          <div className="owner-kpi-grid">
            <KpiCard title="Today's Revenue" value={fmt(kpis.todayRevenue)} icon={DollarSign} color="blue" subtitle="All sales today" />
            <KpiCard title="Today's Purchases" value={fmt(kpis.todayPurchases)} icon={ShoppingCart} color="amber" subtitle="Approved invoices" />
            <KpiCard title="Sales less purchases" value={fmt(kpis.todayGrossProfit)} icon={TrendingUp} color={kpis.todayGrossProfit >= 0 ? 'green' : 'red'} subtitle="Revenue − Purchases" />
            <KpiCard title="Today's estimate" value={fmt(kpis.todayNetProfit)} icon={Activity} color={kpis.todayNetProfit >= 0 ? 'purple' : 'red'} subtitle="Sales − purchases − expenses" />
          </div>

          <SectionTitle>Monthly</SectionTitle>
          <div className="owner-kpi-grid">
            <KpiCard title="Monthly Revenue" value={fmt(kpis.monthlyRevenue)} icon={DollarSign} color="blue" subtitle="This month" />
            <KpiCard title="Monthly estimate" value={fmt(kpis.monthlyProfit)} icon={TrendingUp} color={kpis.monthlyProfit >= 0 ? 'green' : 'red'} subtitle="Purchase basis" />
          </div>

          <SectionTitle>Year to Date</SectionTitle>
          <div className="owner-kpi-grid">
            <KpiCard title="Year Revenue" value={fmt(kpis.yearRevenue)} icon={DollarSign} color="indigo" subtitle="YTD" />
            <KpiCard title="Year estimate" value={fmt(kpis.yearProfit)} icon={TrendingUp} color={kpis.yearProfit >= 0 ? 'green' : 'red'} subtitle="Purchase basis" />
          </div>

          <SectionTitle>Financial Position</SectionTitle>
          <div className="owner-kpi-grid">
            <KpiCard title="Receivable" value={fmt(kpis.receivable)} icon={CreditCard} color="cyan" subtitle="Open customer debts" />
            <KpiCard title="Payable" value={fmt(kpis.payable)} icon={Banknote} color="orange" subtitle="Outstanding to suppliers" />
            <KpiCard title="Cash Register" value={kpis.cashRegister == null ? "—" : fmt(kpis.cashRegister)} icon={Wallet} color="green" subtitle="Latest single closing today" />
            <KpiCard title="Treasury" value={fmt(kpis.treasury)} icon={Wallet} color="blue" subtitle="Wallet balance" />
            <KpiCard title="Inventory Value" value={fmt(kpis.inventoryValue)} icon={Package} color="amber" subtitle="Cost × quantity" />
          </div>

          <SectionTitle>Ratios (Monthly)</SectionTitle>
          <div className="owner-kpi-grid">
            <KpiCard title="Estimated margin" value={kpis.monthlyRevenue > 0 ? fmtPct(kpis.profitMargin) : "—"} icon={BarChart3} color="purple" subtitle="Estimate / Sales" />
            <KpiCard title="Expense Ratio" value={kpis.monthlyRevenue > 0 ? fmtPct(kpis.expenseRatio) : "—"} icon={Target} color="orange" subtitle="Exp / Sales" />
            <KpiCard title="Purchase Ratio" value={kpis.monthlyRevenue > 0 ? fmtPct(kpis.purchaseRatio) : "—"} icon={Zap} color="red" subtitle="Purch / Sales" />
          </div>
        </>
      )}
    </div>
  );
}
