import { buildReportPurchasedProducts } from '@/lib/fullSalesAnalyticsReport';
import { fetchReportStockConsumption } from '@/lib/reportStockConsumption';
/**
 * Reports.jsx — ERP Sales Analytics Dashboard
 *
 * All calculations come exclusively from salesAnalyticsEngine.js.
 * 9 sections: Executive Summary, Sales Performance, Payment Analytics,
 * Additional Sources, Network Analytics, Branch Performance,
 * Cost Control, Profit Analysis, PDF Report.
 */

import React, { useState, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWorkspaceTabActive } from '@/lib/WorkspaceTabVisibilityContext';
import { supabase } from '@/api/supabaseClient';
import { useLanguage } from '@/lib/LanguageContext';
import { useTenant } from '@/lib/TenantContext';
import { useBranchScope } from '@/lib/BranchScopeContext';
import { useSalesSources } from '@/hooks/useSalesSources';
import PageHeader from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, Legend, AreaChart, Area,
} from 'recharts';
import {
  TrendingUp, Minus, DollarSign, BarChart3,
  ShoppingCart, CreditCard, Wifi, Building2, AlertTriangle,
  FileText, Loader2, CheckCircle2, ArrowUpRight, ArrowDownRight,
  ChevronDown, ChevronUp, Activity, Target, Package,
} from 'lucide-react';
import {
  computeExecutiveSummary,
  computeSalesPerformance,
  computeNetworkAnalytics,
  computeBranchPerformance,
  computeCostControl,
  computeProfitAnalysis,
  generateRecommendations,
} from '@/services/salesAnalyticsEngine';
import { buildOperationsPdfReport } from '@/lib/operationsPdfReport';
import { PDF_REPORT_FIELDS } from '@/lib/pdfReportFields';
import PaymentAnalyticsERP from '@/components/reports/PaymentAnalyticsERP';
import { SALES_REPORT_PERIODS, salesReportDateRange, buildSalesReportSnapshot, salesReportGrowth } from '@/lib/salesReportPeriod';
import { formatPct } from '@/lib/helpers';
import { format } from 'date-fns';

// ─── Color palette ────────────────────────────────────────────────────────────
const COLORS = ['#2563eb', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmtC(val, currency) { return `${currency} ${Number(val || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`; }
function fmtP(val) { return formatPct(val); }
function growthColor(v) {
  if (v === null || v === undefined) return 'text-muted-foreground';
  return v >= 0 ? 'text-emerald-600' : 'text-red-500';
}
function growthIcon(v) {
  if (v === null || v === undefined) return <Minus className="w-3 h-3" />;
  return v >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />;
}

// ─── Section wrapper ──────────────────────────────────────────────────────────
function Section({ title, icon: Icon, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mb-4">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between bg-primary text-primary-foreground px-4 py-2.5 rounded-t-lg font-semibold text-sm"
      >
        <span className="flex items-center gap-2">
          {Icon && <Icon className="w-4 h-4" />}
          {title}
        </span>
        {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {open && (
        <div className="border border-t-0 rounded-b-lg p-3 bg-background">
          {children}
        </div>
      )}
    </div>
  );
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────
function KPICard({ label, value, sub, trend, icon: Icon, color = 'blue' }) {
  const colorMap = {
    blue:   'bg-blue-50 border-blue-100 dark:bg-blue-950/40 dark:border-blue-900/70',
    green:  'bg-emerald-50 border-emerald-100 dark:bg-emerald-950/40 dark:border-emerald-900/70',
    amber:  'bg-amber-50 border-amber-100 dark:bg-amber-950/40 dark:border-amber-900/70',
    red:    'bg-red-50 border-red-100 dark:bg-red-950/40 dark:border-red-900/70',
    purple: 'bg-purple-50 border-purple-100 dark:bg-purple-950/40 dark:border-purple-900/70',
    cyan:   'bg-cyan-50 border-cyan-100 dark:bg-cyan-950/40 dark:border-cyan-900/70',
    slate:  'bg-slate-50 border-slate-100 dark:bg-slate-900/60 dark:border-slate-700',
  };
  const iconColorMap = {
    blue: 'text-blue-500', green: 'text-emerald-500', amber: 'text-amber-500',
    red: 'text-red-500', purple: 'text-purple-500', cyan: 'text-cyan-500', slate: 'text-slate-400',
  };
  return (
    <div className={`rounded-lg border p-3 ${colorMap[color] || colorMap.blue}`}>
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground truncate">{label}</p>
          <p className="text-base font-bold text-foreground mt-0.5 truncate">{value}</p>
          {sub && <p className="text-xs text-muted-foreground mt-0.5 truncate">{sub}</p>}
          {trend !== undefined && trend !== null && (
            <div className={`flex items-center gap-0.5 text-xs mt-1 font-medium ${growthColor(trend)}`}>
              {growthIcon(trend)}
              <span>{Math.abs(trend).toFixed(1)}% vs prev</span>
            </div>
          )}
        </div>
        {Icon && <Icon className={`w-5 h-5 flex-shrink-0 ${iconColorMap[color] || iconColorMap.blue}`} />}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function Reports() {
  const { t, currency, lang, dir } = useLanguage();
  const queryClient = useQueryClient();
  const workspaceTabActive = useWorkspaceTabActive();
  const pdfInFlight = useRef(false);
  const { branches, activeRestaurant, isBranchScoped } = useTenant();
  const {
    selectedBranchId,
    selectedBranchKey,
    selectedBranchLabel,
    isAllBranches,
    setSelectedBranchId,
  } = useBranchScope();
  const [reportPeriod, setReportPeriod] = useState('today');
  const reportRange = useMemo(() => salesReportDateRange(reportPeriod), [reportPeriod]);
  const earliestReportDate = useMemo(() => `${new Date().getFullYear() - 1}-01-01`, []);
  const todayReportDate = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);
  const ui = ({
    en: {branch:'Branch', all:'All branches', selected:'Showing data for', period:'Report period', today:'Today', yesterday:'Yesterday', week:'This week', month:'This month', year:'This year', from:'From', to:'To', confirmed:'Finalized sales only', netMargin:'Net margin', grossMargin:'Gross margin', cost:'Approved purchases', variable:'Variable expenses', fixed:'Allocated fixed costs', transactions:'Finalized closings', average:'Average daily sales', sales:'Sales', cash:'Cash sales', network:'Network sales', credit:'Credit sales', other:'Other revenue', growth:'Compared with prior period', noGrowth:'No comparable previous sales', warning:'This report excludes drafts and cash handovers. Network and credit are part of sales, not additional revenue.', reference:'More sections below show calendar-based historical analytics.', error:'Report data could not be loaded. Export is disabled until data is available.', periodTitle:'Selected period summary'},
    ar: {branch:'الفرع',all:'جميع الفروع',selected:'عرض بيانات',period:'فترة التقرير',today:'اليوم',yesterday:'أمس',week:'هذا الأسبوع',month:'هذا الشهر',year:'هذه السنة',from:'من',to:'إلى',confirmed:'مبيعات معتمدة فقط',netMargin:'هامش الربح الصافي',grossMargin:'هامش الربح الإجمالي',cost:'المشتريات المعتمدة',variable:'المصروفات المتغيرة',fixed:'المصاريف الثابتة الموزعة',transactions:'الإقفالات المعتمدة',average:'متوسط المبيعات اليومية',sales:'المبيعات',cash:'المبيعات النقدية',network:'مبيعات الشبكة',credit:'المبيعات الآجلة',other:'مصادر أخرى',growth:'مقارنة بالفترة السابقة',noGrowth:'لا توجد مبيعات سابقة للمقارنة',warning:'يستبعد التقرير المسودات والتسويات النقدية. الشبكة والآجل ضمن المبيعات وليسا دخلاً إضافياً.',reference:'الأقسام أدناه تعرض تحليلات تاريخية حسب التقويم.',error:'تعذر تحميل بيانات التقرير. تم تعطيل التصدير مؤقتًا.',periodTitle:'ملخص الفترة المحددة'},
    fa: {branch:'شعبه',all:'تمام شعبه‌ها',selected:'نمایش اطلاعات',period:'دوره گزارش',today:'امروز',yesterday:'دیروز',week:'این هفته',month:'این ماه',year:'امسال',from:'از',to:'تا',confirmed:'فقط فروشات نهایی',netMargin:'حاشیه فایده خالص',grossMargin:'حاشیه فایده ناخالص',cost:'خریدهای تأییدشده',variable:'مصارف متغیر',fixed:'سهم مصارف ثابت',transactions:'بستن‌های نهایی فروش',average:'میانگین روزانه فروش',sales:'فروشات',cash:'فروشات نقد',network:'فروشات شبکه',credit:'فروشات نسیه',other:'منابع دیگر',growth:'مقایسه با دوره پیشین',noGrowth:'فروشات قابل مقایسه موجود نیست',warning:'پیش‌نویس و تحویل وجه نقد در فروش شامل نیست. شبکه و نسیه بخشی از فروش‌اند.',reference:'بخش‌های پایین تحلیل تاریخی ماه و سال تقویمی را نشان می‌دهند.',error:'اطلاعات گزارش کامل بارگذاری نشد. خروجی PDF موقتاً غیرفعال است.',periodTitle:'خلاصه دوره انتخاب‌شده'},
  })[lang] || null;
  const copy = ui || {branch:'Branch', all:'All branches', selected:'Showing data for', period:'Report period', today:'Today', yesterday:'Yesterday', week:'This week', month:'This month', year:'This year', from:'From', to:'To', confirmed:'Finalized sales only', netMargin:'Net margin', grossMargin:'Gross margin', cost:'Approved purchases', variable:'Variable expenses', fixed:'Allocated fixed costs', transactions:'Finalized closings', average:'Average daily sales', sales:'Sales', cash:'Cash sales', network:'Network sales', credit:'Credit sales', other:'Other revenue', growth:'Compared with prior period', noGrowth:'No comparable previous sales', warning:'Confirmed closings only.', reference:'Historical calendar views below.', error:'Report data unavailable', periodTitle:'Selected period summary'};
  const { revenueSources, isLoading: loadingSources, error: sourcesError } = useSalesSources({
    branchId: isAllBranches ? undefined : selectedBranchId,
  });

  // Reports inherit the same tenant-authorized UUID selection as the Owner dashboard.
  // A branch UUID is always combined with the active restaurant ID; there is no
  // branch-name fallback and no independent report-page selection state.
  const hasScope = Boolean(activeRestaurant?.id && (isAllBranches || selectedBranchId));
  const readEnabled = hasScope && workspaceTabActive;
  // Every page is tenant + authorized branch scoped. The old 2,000-row limit
  // silently truncated year reports; page by 500 and fail closed on errors.
  const fetchReportRows = async (table, legacyColumn = 'branch', orderColumn = 'date', filter = q => q) => {
    if (!activeRestaurant?.id) return [];
    const load = async applyScope => {
      const all = [];
      for (let offset = 0; offset < 50000; offset += 500) {
        const end = orderColumn === 'transaction_date' ? `${todayReportDate}T23:59:59.999` : todayReportDate;
        let q = supabase.from(table).select('*').eq('restaurant_id', activeRestaurant.id)
          .gte(orderColumn, earliestReportDate).lte(orderColumn, end)
          .order(orderColumn, { ascending: false }).order('id', { ascending: false });
        q = applyScope(filter(q)).range(offset, offset + 499);
        const { data, error } = await q;
        if (error) throw error;
        all.push(...(data || []));
        if ((data || []).length < 500) return all;
      }
      throw new Error('Report row limit reached. Narrow the selected branch or date range.');
    };
    if (isAllBranches) return load(q=>q);
    if (!selectedBranchId) return [];
    const [canonical, legacy] = await Promise.all([
      load(q=>q.eq('branch_id',selectedBranchId)),
      legacyColumn && selectedBranchKey ? load(q=>q.is('branch_id',null).eq(legacyColumn,selectedBranchKey)) : Promise.resolve([]),
    ]);
    return Array.from(new Map([...canonical,...legacy].map(row=>[row.id,row])).values());
  };

  // Static balances are intentionally NOT filtered by the sales period.
  // Inventory and open debt are as-of-now snapshots; stock movements, by contrast,
  // are period-filtered. Every read carries tenant+branch isolation.
  const fetchOperationsRows = async (table, {legacyColumn = 'branch', dateColumn=null, isTimestamp=false}={}) => {
    if (!activeRestaurant?.id) return [];
    const load = async scope => {
      const records=[];
      for(let offset=0;offset<50000;offset+=500){
        let q=supabase.from(table).select('*').eq('restaurant_id',activeRestaurant.id)
          .order('id',{ascending:false});
        if(dateColumn){
          q=q.gte(dateColumn,isTimestamp?`${reportRange.from}T00:00:00`:reportRange.from)
            .lte(dateColumn,isTimestamp?`${reportRange.to}T23:59:59.999`:reportRange.to);
        }
        const {data,error}=await scope(q).range(offset,offset+499);
        if(error)throw error;
        records.push(...(data||[]));
        if((data||[]).length<500)return records;
      }
      throw new Error('ERP PDF source row limit exceeded; select a narrower branch or period.');
    };
    if(isAllBranches)return load(q=>q);
    if(!selectedBranchId)return [];
    const [canonical,legacy]=await Promise.all([
      load(q=>q.eq('branch_id',selectedBranchId)),
      legacyColumn && selectedBranchKey
        ? load(q=>q.is('branch_id',null).eq(legacyColumn,selectedBranchKey))
        : Promise.resolve([]),
    ]);
    return Array.from(new Map([...canonical,...legacy].map(row=>[row.id,row])).values());
  };

  // ── Data fetching ──────────────────────────────────────────────────────────
  const { data: sales = [], isLoading: loadingSales, isError: salesError } = useQuery({
    queryKey: ['sales', 'reports', activeRestaurant?.id, selectedBranchId],
    queryFn: async () => (await fetchReportRows('daily_sales', 'branch', 'date', q => q.in('closing_state', ['finalized','locked']))).filter(row => ['finalized','locked'].includes(row.closing_state)),
    staleTime: 120000,
    enabled: readEnabled,
  });

  // Driver collections are a verified SUBSET of finalized Sales Closing.
  // Failed or truncated driver reads block PDF export rather than claim zero.
  const driverEntriesOptions = {
    queryKey:['pdf_driver_sales_entries',activeRestaurant?.id,selectedBranchId,earliestReportDate,todayReportDate],
    queryFn:()=>fetchReportRows('driver_sales_entries',null),
    staleTime:60000,
  };
  const pdfDriversOptions = {
    queryKey:['pdf_drivers',activeRestaurant?.id,selectedBranchId],
    queryFn:()=>fetchOperationsRows('drivers',{legacyColumn:null}),
    staleTime:60000,
  };

  const { data: purchases = [], isLoading: loadingPurchases, isError: purchasesError } = useQuery({
    queryKey: ['purchases_erp', activeRestaurant?.id, selectedBranchId],
    queryFn: async () => {
      if (!activeRestaurant?.id) return [];
      return (await fetchReportRows('supplier_invoices')).filter(invoice =>
        ['approved','auto_approved'].includes(invoice.approval_status)
          || (!invoice.approval_status && ['approved','paid','partial'].includes(invoice.status))
      );
    },
    staleTime: 120000,
    enabled: readEnabled,
  });

  const { data: expenses = [], isLoading: loadingExpenses, isError: expensesError } = useQuery({
    queryKey: ['expenses', 'reports', activeRestaurant?.id, selectedBranchId],
    queryFn: () => fetchReportRows('expenses', 'branch_key'),
    staleTime: 120000,
    enabled: readEnabled,
  });

  const walletOptions = {
    queryKey: ['wallet_transactions', 'reports', activeRestaurant?.id, selectedBranchId],
    queryFn: () => fetchReportRows('wallet_transactions', 'branch', 'transaction_date'),
    staleTime: 60000,
  };

  // Expense categories — needed for fixed vs variable proration
  const { data: expenseCategories = [], isLoading: loadingCategories, isError: categoriesError } = useQuery({
    queryKey: ['expense_categories_reports',activeRestaurant?.id,selectedBranchId],
    queryFn: async () => {
      const {data,error}=await supabase.from('expense_categories').select('*')
        .eq('restaurant_id',activeRestaurant.id);
      if(error)throw error;
      return (data||[]).filter(c=>isAllBranches||!c.branch_id||String(c.branch_id)===String(selectedBranchId));
    },
    staleTime: 300000,
    enabled: readEnabled,
  });

  // The first screen requires only finalized sales, approved purchases,
  // expenses, expense categories and the canonical revenue source configuration.
  const isLoading = !hasScope || loadingSales || loadingPurchases || loadingExpenses || loadingSources || loadingCategories;
  const hasReportError = Boolean(salesError || purchasesError || expensesError || categoriesError || sourcesError);
  const secondaryEnabled = readEnabled && !isLoading && !hasReportError;
  const inventoryOptions = {
    queryKey:['report_inventory_snapshot',activeRestaurant?.id,selectedBranchId],
    queryFn:()=>fetchOperationsRows('inventory'),staleTime:60000,
  };
  const movementOptions = {
    queryKey:['report_stock_movements',activeRestaurant?.id,selectedBranchId,reportRange.from,reportRange.to],
    queryFn:()=>fetchReportStockConsumption({db:supabase,restaurantId:activeRestaurant.id,
      branchId:isAllBranches?null:selectedBranchId,range:reportRange}),
    staleTime:60000,
  };
  const debtOptions = {
    queryKey:['report_open_debts_snapshot',activeRestaurant?.id,selectedBranchId],
    queryFn:()=>fetchOperationsRows('debt_records'),staleTime:60000,
  };
  const {data:walletTransactions=[],isSuccess:walletReady,isError:walletError}=useQuery({...walletOptions,enabled:secondaryEnabled});
  const {data:reportInventory=[],isSuccess:inventoryReady,isError:inventoryError}=useQuery({...inventoryOptions,enabled:secondaryEnabled});
  const {data:reportStockMovements=[],isSuccess:movementsReady,isError:movementsError}=useQuery({...movementOptions,enabled:secondaryEnabled});
  const operationsReady = inventoryReady && movementsReady && !inventoryError && !movementsError;
  const operationReadError = inventoryError || movementsError;
  const reportDataStatus = (error) => (
    <p role={error?'alert':'status'} className="rounded-lg border p-3 text-sm text-muted-foreground">
      {error ? copy.error : t('loading')}
    </p>
  );

  const periodSnapshot = useMemo(() => buildSalesReportSnapshot({
    sales,purchases,expenses,expenseCategories,revenueSources,
    from:reportRange.from,to:reportRange.to,
    groupBy:reportRange.type==='year'?'month':'day',
  }),[sales,purchases,expenses,expenseCategories,revenueSources,reportRange]);
  const previousSnapshot = useMemo(() => buildSalesReportSnapshot({
    sales,purchases,expenses,expenseCategories,revenueSources,
    from:reportRange.previousFrom,to:reportRange.previousTo,
    groupBy:reportRange.type==='year'?'month':'day',
  }),[sales,purchases,expenses,expenseCategories,revenueSources,reportRange]);
  const periodGrowth = salesReportGrowth(periodSnapshot,previousSnapshot);
  // ── Analytics computations (all from engine) ───────────────────────────────
  const executive = useMemo(
    () => computeExecutiveSummary(sales, purchases, expenses, revenueSources, walletTransactions, expenseCategories),
    [sales, purchases, expenses, revenueSources, walletTransactions, expenseCategories]
  );

  const performance = useMemo(
    () => computeSalesPerformance(sales, revenueSources),
    [sales, revenueSources]
  );

  const network = useMemo(
    () => computeNetworkAnalytics(sales, walletTransactions),
    [sales, walletTransactions]
  );

  const scopedBranches = useMemo(
    () => (isAllBranches
      ? (branches || [])
      : (branches || []).filter((branch) => String(branch.id) === String(selectedBranchId)))
      .map(b => ({...b, key:b.branch_key || b.key || String(b.id),label:b.name || b.label || b.branch_key || String(b.id)})), 
    [branches, isAllBranches, selectedBranchId],
  );

  // Finance and operations pages both use the same period selection; the
  // branch rows cannot contain data outside the report's authorized scope.
  const operationsReport = useMemo(()=>operationsReady ? buildOperationsPdfReport({
    branches:scopedBranches,sales,purchases,expenses,expenseCategories,
    inventory:reportInventory,inventoryTransactions:reportStockMovements,
    range:reportRange,revenueSources,
  }) : null,[operationsReady,scopedBranches,sales,purchases,expenses,expenseCategories,reportInventory,
      reportStockMovements,reportRange,revenueSources]);

  const branchPerf = useMemo(
    () => computeBranchPerformance(scopedBranches, sales, purchases, expenses, revenueSources, expenseCategories),
    [scopedBranches, sales, purchases, expenses, revenueSources, expenseCategories]
  );

  const cost = useMemo(
    () => computeCostControl(sales, purchases, expenses, revenueSources, expenseCategories),
    [sales, purchases, expenses, revenueSources, expenseCategories]
  );

  const profit = useMemo(
    () => computeProfitAnalysis(sales, purchases, expenses, revenueSources, expenseCategories),
    [sales, purchases, expenses, revenueSources, expenseCategories]
  );

  const recommendations = useMemo(
    () => generateRecommendations(executive, cost, branchPerf),
    [executive, cost, branchPerf]
  );

  const productQtyAnalytics = useMemo(() => ({
    monthlyProducts:buildReportPurchasedProducts(purchases,reportRange).map(p=>({productId:p.id,productName:p.name,totalQuantity:p.quantity,unit:p.unit,totalCost:p.cost})),
  }),[purchases,reportRange]);

  // ── PDF Generation ─────────────────────────────────────────────────────────
  const [pdfStatus, setPdfStatus] = useState('idle');
  const [pdfError, setPdfError] = useState(null);
  // This is a presentation preference for an authorized export, not a role permission.
  const [customPdf, setCustomPdf] = useState({ scope:null, enabled:false, fields:PDF_REPORT_FIELDS.map(f=>f.id), hideUnavailable:false });
  const pdfTenant = activeRestaurant?.id || null;
  const pdfConfig = customPdf.scope===pdfTenant ? customPdf : {scope:pdfTenant,enabled:false,fields:PDF_REPORT_FIELDS.map(f=>f.id),hideUnavailable:false};
  const changePdf = patch => setCustomPdf({...pdfConfig,...patch});
  const pdfTr = (en,fa,ar) => lang==='fa'?fa:lang==='ar'?ar:en;
  const emptyPdf = pdfConfig.enabled && !pdfConfig.fields.length;

  const reportScope = JSON.stringify([activeRestaurant?.id,selectedBranchId,reportRange.from,reportRange.to]);
  const reportScopeRef = useRef(reportScope);
  reportScopeRef.current = reportScope;

  const handleGeneratePDF = async () => {
    if (hasReportError || isLoading) return;
    if (emptyPdf) return;
    if (pdfInFlight.current) return;
    pdfInFlight.current = true;
    setPdfStatus('generating');setPdfError(null);
    try {
      // PDF-only sources are fetched only after an explicit export request.
      // Shared queries reuse any in-flight on-screen fetch and cached data.
      const [pdfWallet,pdfInventory,pdfMovements,reportDebts,driverSalesEntries,pdfDrivers,{generateSalesAnalyticsPDF},{buildFullSalesAnalyticsReport}] = await Promise.all([
        queryClient.fetchQuery(walletOptions),
        queryClient.fetchQuery(inventoryOptions),
        queryClient.fetchQuery(movementOptions),
        queryClient.fetchQuery(debtOptions),
        queryClient.fetchQuery(driverEntriesOptions),
        queryClient.fetchQuery(pdfDriversOptions),
        import('@/lib/salesAnalyticsPdf'),
        import('@/lib/fullSalesAnalyticsReport'),
      ]);
      if (reportScopeRef.current !== reportScope) { setPdfStatus('idle'); return; }
      const operationsReport = buildOperationsPdfReport({
        branches:scopedBranches,sales,purchases,expenses,expenseCategories,
        inventory:pdfInventory,inventoryTransactions:pdfMovements,
        customerDebts:reportDebts,range:reportRange,revenueSources,
      });
      const fullAnalytics = buildFullSalesAnalyticsReport({
        sales,purchases,walletTransactions:pdfWallet,driverSalesEntries,drivers:pdfDrivers,snapshot:periodSnapshot,previousSnapshot,
        operationsReport,range:reportRange,revenueSources,branches:scopedBranches,lang,historyAvailable:true,
      });
      await generateSalesAnalyticsPDF({
        snapshot:periodSnapshot,previousSnapshot,growth:periodGrowth,
        range:reportRange, branchLabel:isAllBranches?copy.all:selectedBranchLabel,
        businessName:activeRestaurant?.name || 'BizCTRL', currency, lang, dir,
        operationsReport,fullAnalytics,
        customFields:pdfConfig.enabled?pdfConfig.fields:null,hideUnavailable:pdfConfig.hideUnavailable,
      });
      setPdfStatus('done');
    } catch (e) {
      console.error('PDF report generation failed',e);
      setPdfError(e.message || 'PDF generation failed');
      setPdfStatus('error');
    } finally {
      pdfInFlight.current = false;
    }
  };

  // ── PDF button ─────────────────────────────────────────────────────────────
  const PDFButton = (
    <Button
      size="sm"
      onClick={handleGeneratePDF}
      disabled={pdfStatus === 'generating' || hasReportError || isLoading || emptyPdf}
      variant={pdfStatus === 'done' ? 'outline' : 'default'}
      className={`gap-1.5 ${pdfStatus === 'done' ? 'text-emerald-600 border-emerald-300' : ''}`}
    >
      {pdfStatus === 'generating' ? (
        <><Loader2 className="w-4 h-4 animate-spin" />{t('generating_pdf')}</>
      ) : pdfStatus === 'done' ? (
        <><CheckCircle2 className="w-4 h-4" />{t('pdf_ready')}</>
      ) : (
        <><FileText className="w-4 h-4" />{t('generate_pdf_report')}</>
      )}
    </Button>
  );

  return (
    <div className="max-w-full overflow-x-hidden px-3 pb-8">
      <PageHeader title={t('erp_analytics')} action={PDFButton} />
      <details className="mb-4 rounded-xl border bg-card p-3" data-testid="custom-pdf-settings">
        <summary className="cursor-pointer font-semibold text-sm">{pdfTr('Customize PDF','تنظیمات PDF','تخصيص PDF')}</summary>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={pdfConfig.enabled} onChange={e=>changePdf({enabled:e.target.checked})} />
          {pdfTr('Use custom financial summary instead of full analytics','گزارش مالی سفارشی به جای تحلیل جامع','استخدام الملخص المالي المخصص بدلاً من التحليلات الكاملة')}
        </label>
        {pdfConfig.enabled && <div className="mt-3 space-y-3">
          <p className="text-xs text-muted-foreground">{pdfTr('Only selected metrics will be included. Charts and detailed tables are not part of this custom summary. Settings apply to this session.','فقط شاخص‌های انتخابی درج می‌شوند. نمودار و جدول تفصیلی در این خلاصه نیست. تنظیمات برای همین جلسه است.','تُدرج المؤشرات المحددة فقط. لا يتضمن هذا الملخص الرسوم والجداول التفصيلية. الإعدادات لهذه الجلسة.')}</p>
          <div className="flex flex-wrap gap-2 items-center">
            <Button type="button" size="sm" variant="outline" onClick={()=>changePdf({fields:PDF_REPORT_FIELDS.map(f=>f.id)})}>{pdfTr('Select all','انتخاب همه','تحديد الكل')}</Button>
            <Button type="button" size="sm" variant="outline" onClick={()=>changePdf({fields:[]})}>{pdfTr('Clear all','حذف همه انتخاب‌ها','إلغاء تحديد الكل')}</Button>
            <span className="text-xs text-muted-foreground">{pdfConfig.fields.length} / {PDF_REPORT_FIELDS.length}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {PDF_REPORT_FIELDS.map(f=><label key={f.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
              <span>{f.labels[lang]||f.labels.en}</span>
              <input type="checkbox" role="switch" checked={pdfConfig.fields.includes(f.id)} onChange={e=>changePdf({fields:e.target.checked?[...pdfConfig.fields,f.id]:pdfConfig.fields.filter(id=>id!==f.id)})} />
            </label>)}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={pdfConfig.hideUnavailable} onChange={e=>changePdf({hideUnavailable:e.target.checked})}/>
            {pdfTr('Hide unavailable values (keep recorded zero)','پنهان کردن مقادیر ناموجود (صفر ثبت‌شده باقی بماند)','إخفاء القيم غير المتاحة (مع إبقاء الصفر المسجل)')}
          </label>
          {emptyPdf&&<p role="alert" className="text-sm text-red-600">{pdfTr('Select at least one field.','حداقل یک فیلد انتخاب کنید.','حدد حقلاً واحداً على الأقل.')}</p>}
        </div>}
      </details>
      <div data-testid="sales-report-controls" className="mb-4 rounded-2xl border border-blue-100 bg-gradient-to-br from-white to-blue-50/40 p-3 shadow-sm dark:border-blue-900/60 dark:from-slate-950 dark:to-blue-950/30 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
          <div className="min-w-0">
            <label htmlFor="sales-analytics-branch" className="mb-1.5 block text-xs font-semibold text-foreground">{copy.branch}</label>
            <Select value={selectedBranchId} onValueChange={setSelectedBranchId}>
              <SelectTrigger id="sales-analytics-branch" className="w-full bg-background">
                <SelectValue placeholder={copy.branch} />
              </SelectTrigger>
              <SelectContent>
                {!isBranchScoped && <SelectItem value="all">{copy.all}</SelectItem>}
                {(branches || []).filter(b=>b.id).map((branch) => (
                  <SelectItem key={branch.id} value={String(branch.id)}>{branch.name || branch.label || branch.branch_key || branch.key}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0">
            <p className="mb-1.5 text-xs font-semibold text-foreground">{copy.period}</p>
            <div className="rounded-xl border bg-background px-3 py-2 text-xs text-muted-foreground">
              <p className="font-bold text-foreground">{isAllBranches ? copy.all : selectedBranchLabel}</p>
              <p className="mt-1 tabular-nums" dir="ltr">{reportRange.from} — {reportRange.to}</p>
            </div>
          </div>
        </div>
        <div role="group" aria-label={copy.period} data-testid="sales-report-periods" className="mt-3 grid grid-cols-5 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900">
          {SALES_REPORT_PERIODS.map(period => (
            <button key={period} type="button" onClick={() => setReportPeriod(period)}
              aria-pressed={reportPeriod === period} data-testid={`sales-period-${period}`}
              className={`min-w-0 rounded-xl px-1 py-2 text-[11px] font-semibold transition sm:text-sm ${reportPeriod===period ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              {copy[period]}
            </button>
          ))}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-3.5" />{copy.confirmed}</p>
      </div>

      {pdfError && (
        <div className="mb-3 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-600 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300">
          {pdfError}
        </div>
      )}

      {hasReportError && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{copy.error}</div>}
      {isLoading && !hasReportError && <div role="status" className="rounded-xl border bg-background p-4"><div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t('loading')}</div><div className="mt-3 h-24 animate-pulse rounded-xl bg-muted" /></div>}
      {!isLoading && !hasReportError && <>
      <Section title={copy.periodTitle} icon={Activity} defaultOpen>
        <div data-testid="sales-period-summary" className="space-y-3">
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-700 p-4 text-white shadow-lg shadow-blue-700/10">
            <div className="flex flex-wrap justify-between gap-2 text-xs text-blue-100">
              <span>{copy[reportPeriod]} · {isAllBranches ? copy.all : selectedBranchLabel}</span>
              <span className="tabular-nums" dir="ltr">{reportRange.from} — {reportRange.to}</span>
            </div>
            <p className="mt-2 text-xs font-bold text-blue-100">{copy.sales}</p>
            <p data-testid="period-sales" className="mt-1 break-words text-[clamp(1.7rem,5vw,2.4rem)] font-black tabular-nums" dir="ltr">{fmtC(periodSnapshot.sales,currency)}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-white/15 px-2.5 py-1">{copy.growth}: {periodGrowth === null ? '—' : `${periodGrowth>=0?'+':''}${periodGrowth.toFixed(1)}%`}</span>
              <span className="rounded-full bg-white/15 px-2.5 py-1">{copy.transactions}: {periodSnapshot.finalizedClosings}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            <KPICard label={copy.cost} value={fmtC(periodSnapshot.purchases,currency)} icon={ShoppingCart} color="amber" />
            <KPICard label={t('gross_profit')} value={fmtC(periodSnapshot.grossProfit,currency)} icon={Target} color={periodSnapshot.grossProfit>=0?'green':'red'} />
            <KPICard label={t('net_profit')} value={fmtC(periodSnapshot.netProfit,currency)} icon={Target} color={periodSnapshot.netProfit>=0?'green':'red'} />
            <KPICard label={copy.netMargin} value={periodSnapshot.netMargin===null?'—':`${periodSnapshot.netMargin.toFixed(1)}%`} icon={Activity} color={periodSnapshot.netProfit>=0?'cyan':'red'} />
            <KPICard label={copy.variable} value={fmtC(periodSnapshot.variableExpenses,currency)} icon={Minus} color="slate" />
            <KPICard label={copy.fixed} value={fmtC(periodSnapshot.fixedDeduction,currency)} icon={Minus} color="slate" />
            <KPICard label={copy.grossMargin} value={periodSnapshot.grossMargin===null?'—':`${periodSnapshot.grossMargin.toFixed(1)}%`} icon={TrendingUp} color="blue" />
            <KPICard label={copy.average} value={fmtC(periodSnapshot.averageDailySales,currency)} icon={BarChart3} color="purple" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <KPICard label={copy.cash} value={fmtC(periodSnapshot.cash,currency)} color="green" />
            <KPICard label={copy.network} value={fmtC(periodSnapshot.network,currency)} color="blue" />
            <KPICard label={copy.credit} value={fmtC(periodSnapshot.credit,currency)} color="purple" />
            <KPICard label={copy.other} value={fmtC(periodSnapshot.other,currency)} color="slate" />
          </div>
          {periodSnapshot.breakdown.length>1 && <div className="rounded-xl border bg-card p-3">
            <p className="mb-2 text-xs font-semibold text-foreground">{t('daily_sales_trend')}</p>
            <ResponsiveContainer width="100%" height={170}>
              <BarChart data={periodSnapshot.breakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{fontSize:9}} tickFormatter={d=>d.slice(reportPeriod==='year'?5:5)} />
                <YAxis tick={{fontSize:9}} />
                <Tooltip formatter={value=>fmtC(value,currency)} />
                <Bar dataKey="sales" fill="#2563eb" radius={[3,3,0,0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>}
          <p className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs leading-relaxed text-slate-600 dark:border-blue-950 dark:bg-blue-950/20 dark:text-slate-300">{copy.warning}</p>
        </div>
      </Section>
      <p className="mb-3 text-[11px] text-muted-foreground">{copy.reference}</p>

      {/* ── 2. SALES PERFORMANCE ─────────────────────────────────────────── */}
      <Section title={t('sales_performance')} icon={TrendingUp}>
        {/* Best/Worst/Peak row */}
        <div className="grid grid-cols-3 gap-2 mb-3">
          <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-2 text-center dark:border-emerald-900/70 dark:bg-emerald-950/40">
            <p className="text-xs text-muted-foreground">{t('best_day')}</p>
            <p className="text-sm font-bold text-emerald-700 truncate">{performance.bestDay ? `${performance.bestDay.date?.slice(5)} — ${fmtC(performance.bestDay.total, currency)}` : '—'}</p>
          </div>
          <div className="rounded-lg border border-red-100 bg-red-50 p-2 text-center dark:border-red-900/70 dark:bg-red-950/40">
            <p className="text-xs text-muted-foreground">{t('worst_day')}</p>
            <p className="text-sm font-bold text-red-600 truncate">{performance.worstDay ? `${performance.worstDay.date?.slice(5)} — ${fmtC(performance.worstDay.total, currency)}` : '—'}</p>
          </div>
          <div className="rounded-lg border border-blue-100 bg-blue-50 p-2 text-center dark:border-blue-900/70 dark:bg-blue-950/40">
            <p className="text-xs text-muted-foreground">{t('peak_day')}</p>
            <p className="text-sm font-bold text-blue-700">{performance.peakDay || '—'}</p>
            <p className="text-xs text-muted-foreground">{t('growth_direction')}: <span className={growthColor(performance.growthDirection === 'up' ? 1 : -1)}>{t(`growth_${performance.growthDirection}`)}</span></p>
          </div>
        </div>

        {/* Daily Sales Trend */}
        {performance.dailyTrend.length > 0 && (
          <div className="mb-3">
            <p className="text-xs font-semibold text-muted-foreground mb-1">{t('daily_sales_trend')}</p>
            <ResponsiveContainer width="100%" height={160}>
              <AreaChart data={performance.dailyTrend}>
                <defs>
                  <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.15} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={d => d?.slice(5) || ''} />
                <YAxis tick={{ fontSize: 9 }} tickFormatter={v => `${currency}${(v / 1000).toFixed(0)}k`} />
                <Tooltip formatter={v => fmtC(v, currency)} labelFormatter={l => l} />
                <Area type="monotone" dataKey="total" stroke="#2563eb" strokeWidth={2} fill="url(#colorSales)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Monthly Sales Trend */}
        {performance.monthlyTrend.length > 0 && (
          <div className="mb-3">
            <p className="text-xs font-semibold text-muted-foreground mb-1">{t('monthly_sales_trend')}</p>
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={performance.monthlyTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 9 }} />
                <YAxis tick={{ fontSize: 9 }} tickFormatter={v => `${currency}${(v / 1000).toFixed(0)}k`} />
                <Tooltip formatter={v => fmtC(v, currency)} />
                <Bar dataKey="total" fill="#2563eb" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Year Comparison */}
        {performance.yearComparison.some(d => d.currentYear > 0 || d.prevYear > 0) && (
          <div>
            <p className="text-xs font-semibold text-muted-foreground mb-1">{t('year_comparison')}</p>
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={performance.yearComparison}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 9 }} />
                <YAxis tick={{ fontSize: 9 }} tickFormatter={v => `${currency}${(v / 1000).toFixed(0)}k`} />
                <Tooltip formatter={v => fmtC(v, currency)} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Bar dataKey="currentYear" fill="#2563eb" name="Current Year" radius={[2, 2, 0, 0]} />
                <Bar dataKey="prevYear" fill="#94a3b8" name="Prev Year" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Section>

      {/* ── 3. ERP PAYMENT ANALYTICS ───────────────────────────────────── */}
      <Section title={t('payment_analytics')} icon={CreditCard}>
        <PaymentAnalyticsERP
          sales={sales}
          revenueSources={revenueSources}
          snapshot={periodSnapshot}
          range={reportRange}
          currency={currency}
          lang={lang}
        />
      </Section>

      {/* ── 5. NETWORK ANALYTICS ─────────────────────────────────────────── */}
      <Section title={t('network_analytics_section')} icon={Wifi}>
        {!walletReady || walletError ? reportDataStatus(walletError) : <>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-2">
          <KPICard label={t('today_network')}     value={fmtC(network.todayNetwork, currency)}     icon={Wifi}    color="blue" />
          <KPICard label={t('yesterday_network')} value={fmtC(network.yesterdayNetwork, currency)} icon={Wifi}    color="slate" />
          <KPICard label={t('month_network')}     value={fmtC(network.monthNetwork, currency)}     icon={Wifi}    color="cyan" />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <KPICard label={t('settled')}            value={fmtC(network.settled, currency)}    icon={CheckCircle2} color="green" />
          <KPICard label={t('pending_settlement')} value={fmtC(network.pending, currency)}    icon={AlertTriangle} color={network.pending > 0 ? 'amber' : 'green'} />
          <KPICard label={t('net_difference')}     value={fmtC(network.difference, currency)} icon={Minus}        color={network.difference >= 0 ? 'blue' : 'red'} />
        </div>
        </>}
      </Section>

      {/* ── 6. BRANCH PERFORMANCE ────────────────────────────────────────── */}
      {branchPerf.length > 0 && (
        <Section title={t('branch_performance')} icon={Building2}>
          {/* Best / Weakest highlight */}
          {branchPerf.length >= 2 && (
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div className="p-2 bg-emerald-50 border border-emerald-100 rounded-lg">
                <p className="text-xs text-muted-foreground">{t('best_branch')}</p>
                <p className="font-bold text-emerald-700 text-sm truncate">{branchPerf[0]?.label}</p>
                <p className="text-xs text-emerald-600">{fmtC(branchPerf[0]?.profit, currency)} {t('profit')}</p>
              </div>
              <div className="rounded-lg border border-red-100 bg-red-50 p-2 dark:border-red-900/70 dark:bg-red-950/40">
                <p className="text-xs text-muted-foreground">{t('weakest_branch')}</p>
                <p className="font-bold text-red-600 text-sm truncate">{branchPerf[branchPerf.length - 1]?.label}</p>
                <p className="text-xs text-red-500">{fmtC(branchPerf[branchPerf.length - 1]?.profit, currency)} {t('profit')}</p>
              </div>
            </div>
          )}

          {/* Branch table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-muted/30">
                  <th className="text-left py-1.5 px-2 font-semibold">{t('branch')}</th>
                  <th className="text-right py-1.5 px-2 font-semibold">{t('revenue')}</th>
                  <th className="text-right py-1.5 px-2 font-semibold">{t('purchase_cost')}</th>
                  <th className="text-right py-1.5 px-2 font-semibold">{t('total_expenses')}</th>
                  <th className="text-right py-1.5 px-2 font-semibold">{t('net_profit')}</th>
                  <th className="text-right py-1.5 px-2 font-semibold">{t('margin')}</th>
                </tr>
              </thead>
              <tbody>
                {branchPerf.map((b, i) => (
                  <tr key={b.key} className="border-b last:border-0 hover:bg-muted/20">
                    <td className="py-1.5 px-2 font-medium">
                      {i === 0 && <span className="text-emerald-500 mr-1">▲</span>}
                      {i === branchPerf.length - 1 && branchPerf.length > 1 && <span className="text-red-400 mr-1">▼</span>}
                      {b.label}
                    </td>
                    <td className="text-right py-1.5 px-2">{fmtC(b.revenue, currency)}</td>
                    <td className="text-right py-1.5 px-2">{fmtC(b.purchase, currency)}</td>
                    <td className="text-right py-1.5 px-2">{fmtC(b.expense, currency)}</td>
                    <td className={`text-right py-1.5 px-2 font-bold ${b.profit >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>{fmtC(b.profit, currency)}</td>
                    <td className="text-right py-1.5 px-2">
                      <Badge variant={b.margin >= 15 ? 'default' : b.margin >= 5 ? 'secondary' : 'destructive'} className="text-xs">
                        {fmtP(b.margin)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Branch bar chart */}
          {branchPerf.length > 0 && (
            <div className="mt-3">
              <ResponsiveContainer width="100%" height={140}>
                <BarChart data={branchPerf}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                  <YAxis tick={{ fontSize: 9 }} tickFormatter={v => `${currency}${(v / 1000).toFixed(0)}k`} />
                  <Tooltip formatter={v => fmtC(v, currency)} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Bar dataKey="revenue" fill="#2563eb" name={t('revenue')} radius={[2, 2, 0, 0]} />
                  <Bar dataKey="profit" fill="#10b981" name={t('profit')} radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Section>
      )}

      {/* ── 7. COST CONTROL ──────────────────────────────────────────────── */}
      <Section title={t('cost_control')} icon={AlertTriangle}>
        <div className="grid grid-cols-3 gap-2 mb-2">
          <KPICard
            label={t('food_cost_pct')}
            value={fmtP(cost.foodCostPct)}
            sub={`Prev: ${fmtP(cost.prevFoodCostPct)}`}
            color={cost.foodCostPct > 40 ? 'red' : cost.foodCostPct > 30 ? 'amber' : 'green'}
          />
          <KPICard
            label={t('purchase_ratio')}
            value={fmtP(cost.purchaseRatio)}
            color={cost.purchaseRatio > 40 ? 'red' : cost.purchaseRatio > 30 ? 'amber' : 'green'}
          />
          <KPICard
            label={t('expense_ratio')}
            value={fmtP(cost.expenseRatio)}
            sub={`Prev: ${fmtP(cost.prevExpenseRatio)}`}
            color={cost.expenseRatio > 35 ? 'red' : cost.expenseRatio > 25 ? 'amber' : 'green'}
          />
        </div>
        {cost.alerts.length > 0 && (
          <div className="space-y-1">
            {cost.alerts.map((alert, i) => (
              <div key={i} className={`flex items-center gap-2 p-2 rounded text-xs ${alert.severity === 'critical' ? 'bg-red-50 border border-red-200 text-red-700' : 'bg-amber-50 border border-amber-200 text-amber-700'}`}>
                <AlertTriangle className="w-3 h-3 flex-shrink-0" />
                <span>{t('cost_alert')}: {alert.type === 'food_cost' ? t('food_cost_pct') : t('expense_ratio')} {alert.delta ? `+${alert.delta.toFixed(1)}% vs prev` : `${alert.value?.toFixed(1)}%`}</span>
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* ── 8. PROFIT ANALYSIS ───────────────────────────────────────────── */}
      <Section title={t('profit_analysis')} icon={Target}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
          <KPICard label={t('revenue')}       value={fmtC(profit.revenue, currency)}      icon={DollarSign} color="blue" />
          <KPICard label={t('purchase_cost')} value={fmtC(profit.purchaseCost, currency)} icon={ShoppingCart} color="amber" />
          <KPICard label={t('total_expenses')} value={fmtC(profit.expenses, currency)}    icon={AlertTriangle} color="amber" />
          <KPICard label={t('gross_profit')}  value={fmtC(profit.grossProfit, currency)}  icon={Target} color="green" />
          <KPICard label={t('net_profit')}    value={fmtC(profit.netProfit, currency)}    icon={Target} color={profit.netProfit >= 0 ? 'green' : 'red'} />
          <KPICard label={t('profit_margin')} value={fmtP(profit.margin)}                 icon={Activity} color="cyan" />
        </div>

        {/* Profit Trend */}
        {profit.profitTrend.length > 1 && (
          <div>
            <p className="text-xs font-semibold text-muted-foreground mb-1">{t('profit_trend')}</p>
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={profit.profitTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={d => d?.slice(5) || ''} />
                <YAxis tick={{ fontSize: 9 }} tickFormatter={v => `${currency}${(v / 1000).toFixed(0)}k`} />
                <Tooltip formatter={v => fmtC(v, currency)} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Line type="monotone" dataKey="sales"  stroke="#2563eb" strokeWidth={2} dot={false} name={t('revenue')} />
                <Line type="monotone" dataKey="profit" stroke="#10b981" strokeWidth={2} dot={false} name={t('profit')} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Section>

      {/* ── 9. PRODUCT CONSUMPTION ANALYTICS ────────────────────────────── */}
      <Section title={lang==='fa'?'خرید کالا و مصرف واقعی انبار':lang==='ar'?'مشتريات الأصناف والاستهلاك الفعلي':'Product purchases & actual consumption'} icon={Package}>
        {productQtyAnalytics.monthlyProducts.length > 0 && (
          <div className="mb-3">
            <p className="text-xs font-semibold text-muted-foreground mb-2">{lang==='fa'?'کالاهای خریداری‌شده در دوره':lang==='ar'?'الأصناف المشتراة في الفترة':'Products purchased in selected period'}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-1.5 px-2 font-semibold">#</th>
                    <th className="text-left py-1.5 px-2 font-semibold">{t('product')}</th>
                    <th className="text-right py-1.5 px-2 font-semibold">{t('quantity')}</th>
                    <th className="text-right py-1.5 px-2 font-semibold">{t('unit')}</th>
                    <th className="text-right py-1.5 px-2 font-semibold">{lang==='fa'?'هزینه خرید':lang==='ar'?'تكلفة الشراء':'Purchase cost'}</th>
                  </tr>
                </thead>
                <tbody>
                  {productQtyAnalytics.monthlyProducts.slice(0, 15).map((p, i) => (
                    <tr key={p.productId} className={i % 2 === 0 ? 'bg-muted/20' : ''}>
                      <td className="py-1.5 px-2 text-muted-foreground">{i + 1}</td>
                      <td className="py-1.5 px-2 font-medium truncate max-w-[120px]">{p.productName}</td>
                      <td className="py-1.5 px-2 text-right font-bold text-purple-700">
                        {p.totalQuantity % 1 === 0 ? p.totalQuantity : p.totalQuantity.toFixed(2)}
                      </td>
                      <td className="py-1.5 px-2 text-right text-muted-foreground">{p.unit}</td>
                      <td className="py-1.5 px-2 text-right font-semibold">{p.totalCost==null?'—':fmtC(p.totalCost, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {productQtyAnalytics.monthlyProducts.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-4">{lang==='fa'?'جزئیات کالاهای خریداری‌شده موجود نیست.':lang==='ar'?'لا توجد تفاصيل للأصناف المشتراة.':'No purchased product line items.'}</p>
        )}
        <div className="mt-3 border-t pt-3 space-y-2">
          <p className="text-xs font-semibold">{lang==='fa'?'مصرف و فروش ثبت‌شدهٔ انبار':lang==='ar'?'الاستهلاك والبيع المسجل للمخزون':'Recorded inventory usage and sales'}</p>
          <p className="text-xs text-muted-foreground">{lang==='fa'?'خریداری به معنی مصرف نیست. واحدهای متفاوت جمع نمی‌شوند.':lang==='ar'?'الشراء لا يعني الاستهلاك. لا تُجمع الوحدات المختلفة.':'Purchases are not consumption. Different units are kept separate.'}</p>
          {!operationsReady ? reportDataStatus(operationReadError) : operationsReport.consumption.length ? operationsReport.consumption.map(p=>(
            <div key={p.id+':'+p.unit} className="flex flex-wrap justify-between gap-2 text-xs border-b py-2">
              <strong>{p.name}</strong><span>{lang==='fa'?'مصرف':lang==='ar'?'مستهلك':'Used'}: {p.usedQuantity} {p.unit}</span>
              <span>{lang==='fa'?'فروش':lang==='ar'?'مباع':'Sold'}: {p.soldQuantity} {p.unit}</span>
            </div>
          )):<p className="text-xs text-muted-foreground">{lang==='fa'?'مصرف در این دوره ثبت نشده؛ خروج انبار یا دستور غذا را ثبت کنید.':lang==='ar'?'لا استهلاك مسجل في الفترة؛ سجّل الصرف أو الوصفات.':'No usage recorded in this period; record stock-out or recipes.'}</p>}
        </div>
      </Section>

      {/* ── 10. PDF ERP REPORT ───────────────────────────────────────────── */}
      <Section title={t('generate_pdf_report')} icon={FileText}>
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {lang==='fa'?'گزارش ۳ صفحه‌ای: دو صفحه مالی؛ صفحه سوم تحلیل شبکه و فروش راننده‌ها':lang==='ar'?'تقرير من ٣ صفحات: صفحتان ماليتان؛ الصفحة الثالثة للشبكة ومبيعات السائقين':'Three-page report: two finance pages and Network + Driver Sales analytics on page three'}
          </p>
          {/* Recommendations preview */}
          {recommendations.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-semibold">{t('recommendations')}</p>
              {recommendations.map((rec, i) => (
                <div key={i} className={`flex items-start gap-2 p-2 rounded text-xs ${
                  rec.severity === 'critical' ? 'bg-red-50 border border-red-200 text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300' :
                  rec.severity === 'warning'  ? 'bg-amber-50 border border-amber-200 text-amber-700 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300' :
                  'bg-emerald-50 border border-emerald-200 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                }`}>
                  <span className="flex-shrink-0 mt-0.5">
                    {rec.severity === 'success' ? '✓' : rec.severity === 'critical' ? '⚠' : '→'}
                  </span>
                  <span>{rec.text}</span>
                </div>
              ))}
            </div>
          )}
          <div className="pt-1">
            {PDFButton}
          </div>
        </div>
      </Section>
      </>}
    </div>
  );
}
