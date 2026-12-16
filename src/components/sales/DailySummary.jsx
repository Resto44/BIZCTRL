/**
 * DailySummary — Auto-calculated daily financial summary (Sales page sidebar).
 *
 * Accounting rules:
 *  - Total Sales = Cash + Network + Credit  (NEVER affected by reconciliation)
 *  - Purchases   = Only APPROVED supplier invoices for the date
 *  - Operating Result = Total Sales − Approved Purchases − Operating Expenses
 *  - Cash Reconciliation fields are shown separately (no impact on sales)
 */
import CashRegister from './CashRegister';
import POSReconciliation from './POSReconciliation';
import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { closingVariance, inSummaryBranch } from '@/lib/closing/sessionChecks';
import { supabase } from '@/api/supabaseClient';
import { useLanguage } from '@/lib/LanguageContext';
import { useTenant } from '@/lib/TenantContext';
import { format } from 'date-fns';
import { TrendingUp, Wallet, ShoppingCart, Truck, Users, BarChart3, Scale, DollarSign } from 'lucide-react';

const LABELS = {
  en: {
    title: 'Daily Summary',
    sales: 'Sales',
    cash_sales: 'Cash Sales',
    network_sales: 'Network / POS Sales',
    credit_sales: 'Customer Credit Sales',
    total_sales: 'Total Sales',
    reconciliation: 'Cash Reconciliation',
    cash_shortage: 'Cash Shortage',
    cash_overage: 'Cash Overage',
    owner_contrib: 'Owner Contribution (Cash)',
    collections: 'Collections',
    customer_collections: 'Customer Collections',
    purchases: 'Purchases (Approved)',
    approved_purchases: 'Approved Invoices',
    expenses: 'Operating Expenses',
    operating_result: 'Estimate after purchases and recorded expenses',
    supplier_payments: 'Supplier Payments',
    supplier_debt_balance: 'Supplier Debt Balance',
    customer_debt_balance: 'Customer Debt Balance',
  },
  ar: {
    title: 'الملخص اليومي',
    sales: 'المبيعات',
    cash_sales: 'المبيعات النقدية',
    network_sales: 'مبيعات الشبكة',
    credit_sales: 'مبيعات الآجل',
    total_sales: 'إجمالي المبيعات',
    reconciliation: 'تسوية النقد',
    cash_shortage: 'عجز نقدي',
    cash_overage: 'زيادة نقدية',
    owner_contrib: 'مساهمة المالك (نقد)',
    collections: 'التحصيلات',
    customer_collections: 'تحصيلات العملاء',
    purchases: 'المشتريات (معتمدة)',
    approved_purchases: 'فواتير معتمدة',
    expenses: 'المصروفات المسجلة',
    operating_result: 'تقدير بعد المشتريات والمصروفات المسجلة',
    supplier_payments: 'مدفوعات الموردين',
    supplier_debt_balance: 'رصيد ديون الموردين',
    customer_debt_balance: 'رصيد ديون العملاء',
  },
  fa: {
    title: 'خلاصه روزانه',
    sales: 'فروش',
    cash_sales: 'فروش نقدی',
    network_sales: 'فروش شبکه',
    credit_sales: 'فروش اعتباری',
    total_sales: 'جمع فروش',
    reconciliation: 'تطبیق نقد',
    cash_shortage: 'کسری نقد',
    cash_overage: 'مازاد نقد',
    owner_contrib: 'سرمایه مالک (نقد)',
    collections: 'وصولی‌ها',
    customer_collections: 'وصولی مشتریان',
    purchases: 'خریدها (تأیید شده)',
    approved_purchases: 'فاکتورهای تأیید شده',
    expenses: 'مصارف ثبت‌شده',
    operating_result: 'برآورد پس از خرید و مصارف ثبت‌شده',
    supplier_payments: 'پرداخت‌های تامین‌کننده',
    supplier_debt_balance: 'موجودی بدهی تامین‌کننده',
    customer_debt_balance: 'موجودی بدهی مشتری',
  },
};

function SummaryRow({ label, value, currency, highlight = false, indent = false, color = undefined }) {
  return (
    <div className={`flex justify-between items-center py-1.5 ${indent ? 'pl-4' : ''} ${highlight ? 'border-t border-border mt-1 pt-2' : ''}`}>
      <span className={`text-xs ${indent ? 'text-muted-foreground' : 'font-semibold text-foreground'}`}>{label}</span>
      <span className={`text-sm font-bold ${color || (highlight ? 'text-primary' : 'text-foreground')}`}>
        {currency} {Number(value || 0).toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}
      </span>
    </div>
  );
}

function SectionCard({ icon: Icon, title, children, color = 'bg-secondary/40' }) {
  return (
    <div className="rounded-xl border border-border overflow-hidden">
      <div className={`flex items-center gap-2 px-3 py-2 ${color}`}>
        <Icon className="w-4 h-4 text-primary" />
        <span className="text-sm font-semibold">{title}</span>
      </div>
      <div className="px-3 py-2">{children}</div>
    </div>
  );
}

export default function DailySummary({ date, branch }) {
  const { lang, currency } = useLanguage();
  const lbl = LABELS[lang] || LABELS.en;
  const { activeRestaurant, branches } = useTenant();
  const restaurantId = activeRestaurant?.id;
  const branchId = branches?.find(item => item.key === branch)?.id;
  const todayStr = date || format(new Date(), 'yyyy-MM-dd');
  const ready = Boolean(restaurantId && (branch === 'all' || branchId));
  const summary = useQuery({
    queryKey: ['closing_daily_summary', restaurantId, branch, branchId, todayStr],
    enabled: ready,
    staleTime: 15000,
    queryFn: async () => {
      // Read all pages under the signed-in user's RLS. Never turn a failed read into zero.
      const read = async (build) => {
        const rows = [];
        for (let offset = 0; ; ) {
          const { data, error, count } = await build().eq('restaurant_id', restaurantId)
            .order('id').range(offset, offset + 499);
          if (error) throw error;
          if (count == null || !data || (!data.length && count > offset)) throw new Error('Incomplete summary');
          rows.push(...data.filter(row => inSummaryBranch(row, branch, branchId)));
          offset += data.length;
          if (offset >= count) return rows;
        }
      };
      const exact = { count: /** @type {const} */ ('exact') };
      const [sales, collections, invoices, debts, expenses] = await Promise.all([
        read(() => supabase.from('daily_sales').select('id,branch,branch_id,opening_cash,expected_cash,actual_cash,cash_status,shift,cashier_name,cash_notes,sales_notes,manager_approval,manager_approved_by,session_closed_at,created_date,pos_entries_json,restaurant_network_account_id,restaurant_cash,cash,restaurant_network,network,credit,cash_difference,owner_cash_injection,closing_state', exact)
          .eq('closing_state','finalized').or(`business_date.eq.${todayStr},and(business_date.is.null,date.eq.${todayStr})`)),
        read(() => supabase.from('customer_collections').select('id,branch,branch_id,amount', exact).eq('date',todayStr)),
        read(() => supabase.from('supplier_invoices').select('id,branch,branch_id,total_amount,paid_amount,date,status', exact)
          .in('approval_status',['approved','auto_approved']).or(`date.eq.${todayStr},status.neq.paid,status.is.null`)),
        read(() => supabase.from('debt_records').select('id,branch,branch_id,status,remaining_amount', exact)
          .eq('type','receivable').eq('party_type','customer').or('status.not.in.(paid,written_off),status.is.null')),
        read(() => supabase.from('expenses').select('id,branch_key,branch_id,amount,status', exact).eq('date',todayStr)),
      ]);
      return {sales, collections, invoices, debts, expenses};
    },
  });
  const {sales:daySales = [], collections:dayCollections = [], invoices:allInvoices = [],
    debts:customerDebts = [], expenses:dayExpenses = []} = summary.data || {};
  const excluded = status => ['cancelled','canceled','rejected','void','voided','deleted'].includes(String(status).toLowerCase());
  const dayApproved = allInvoices.filter(inv => inv.date === todayStr && !excluded(inv.status));
  const metrics = useMemo(() => {
    // ── Sales (source of truth — never affected by reconciliation) ────────────
    const cashSales    = daySales.reduce((s, r) => s + (Number(r.restaurant_cash ?? r.cash) || 0), 0);
    const networkSales = daySales.reduce((s, r) => s + (Number(r.restaurant_network ?? r.network) || 0), 0);
    const creditSales  = daySales.reduce((s, r) => s + (Number(r.credit) || 0), 0);
    const totalSales   = cashSales + networkSales + creditSales;

    // ── Cash Reconciliation (separate — does not affect sales) ────────────────
    const { cashShortage, cashOverage } = closingVariance(daySales);
    const ownerCashContrib = daySales.reduce((s, r) => s + (Number(r.owner_cash_injection) || 0), 0);

    // ── Collections ───────────────────────────────────────────────────────────
    const customerCollections = dayCollections.reduce((s, c) => s + (Number(c.amount) || 0), 0);

    // ── Purchases (APPROVED only) ─────────────────────────────────────────────
    const approvedPurchases = dayApproved.reduce((s, inv) => s + (Number(inv.total_amount) || 0), 0);

    const operatingExpenses = dayExpenses.filter(row => !excluded(row.status)).reduce((s, expense) => s + (Number(expense.amount) || 0), 0);

    // ── Operating Result — independent from cash reconciliation ───────────────
    const operatingResult = totalSales - approvedPurchases - operatingExpenses;

    // ── Balances ──────────────────────────────────────────────────────────────
    const supplierDebtBalance = allInvoices
      .filter(inv => inv.status !== 'paid' && !excluded(inv.status))
      .reduce((s, inv) => s + Math.max(0, (inv.total_amount || 0) - (inv.paid_amount || 0)), 0);

    const customerDebtBalance = customerDebts
      .filter(d => d.status !== 'paid' && d.status !== 'written_off' && !excluded(d.status))
      .reduce((s, d) => s + (Number(d.remaining_amount) || 0), 0);

    return {
      cashSales, networkSales, creditSales, totalSales,
      cashShortage, cashOverage, ownerCashContrib,
      customerCollections,
      approvedPurchases, operatingExpenses,
      operatingResult,
      supplierDebtBalance, customerDebtBalance,
    };
  }, [daySales, dayCollections, dayApproved, dayExpenses, allInvoices, customerDebts, todayStr]);

  if (!ready || summary.isError) return <p role="alert">{lang === 'fa' ? 'خلاصهٔ روز در دسترس نیست.' : lang === 'ar' ? 'ملخص اليوم غير متاح.' : 'Daily summary unavailable.'}</p>;
  if (!summary.data) return <p role="status">{lang === 'fa' ? 'در حال بارگذاری…' : lang === 'ar' ? 'جار التحميل…' : 'Loading summary…'}</p>;

  return (<>
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <BarChart3 className="w-4 h-4 text-primary" />
        <span className="text-sm font-bold">{lbl.title}</span>
        <span className="text-xs text-muted-foreground ml-auto">{todayStr}</span>
      </div>

      {/* Card A: Sales — NEVER affected by reconciliation */}
      <SectionCard icon={TrendingUp} title={lbl.sales} color="bg-blue-50">
        <SummaryRow label={lbl.cash_sales}    value={metrics.cashSales}    currency={currency} indent />
        <SummaryRow label={lbl.network_sales} value={metrics.networkSales} currency={currency} indent />
        <SummaryRow label={lbl.credit_sales}  value={metrics.creditSales}  currency={currency} indent />
        <SummaryRow label={lbl.total_sales}   value={metrics.totalSales}   currency={currency} highlight color="text-blue-700" />
      </SectionCard>

      {/* Card B: Cash Reconciliation — separate from sales */}
      {(metrics.cashShortage > 0 || metrics.cashOverage > 0 || metrics.ownerCashContrib > 0) && (
        <SectionCard icon={Scale} title={lbl.reconciliation} color="bg-amber-50">
          {metrics.cashShortage > 0 && (
            <SummaryRow label={lbl.cash_shortage} value={metrics.cashShortage} currency={currency} indent color="text-red-600" />
          )}
          {metrics.cashOverage > 0 && (
            <SummaryRow label={lbl.cash_overage} value={metrics.cashOverage} currency={currency} indent color="text-amber-600" />
          )}
          {metrics.ownerCashContrib > 0 && (
            <SummaryRow label={lbl.owner_contrib} value={metrics.ownerCashContrib} currency={currency} indent color="text-purple-600" />
          )}
        </SectionCard>
      )}

      {/* Collections */}
      <SectionCard icon={Wallet} title={lbl.collections} color="bg-emerald-50">
        <SummaryRow label={lbl.customer_collections} value={metrics.customerCollections} currency={currency} indent />
      </SectionCard>

      {/* Card C: Purchases (Approved only) */}
      <SectionCard icon={ShoppingCart} title={lbl.purchases} color="bg-orange-50">
        <SummaryRow label={lbl.approved_purchases} value={metrics.approvedPurchases} currency={currency} indent />
      </SectionCard>

      {/* Card D: Operating Result */}
      <SectionCard icon={DollarSign} title={lbl.operating_result} color={metrics.operatingResult >= 0 ? 'bg-emerald-50' : 'bg-red-50'}>
        <SummaryRow label={lbl.total_sales} value={metrics.totalSales} currency={currency} indent color="text-blue-700" />
        <SummaryRow label={lbl.approved_purchases} value={metrics.approvedPurchases} currency={currency} indent color="text-orange-700" />
        <SummaryRow label={lbl.expenses || 'Operating Expenses'} value={metrics.operatingExpenses} currency={currency} indent color="text-red-700" />
        <SummaryRow
          label={lbl.operating_result}
          value={metrics.operatingResult}
          currency={currency}
          highlight
          color={metrics.operatingResult >= 0 ? 'text-emerald-700' : 'text-red-600'}
        />
      </SectionCard>

      {/* Supplier Debt Balance */}
      <SectionCard icon={Truck} title={lbl.supplier_payments} color="bg-orange-50">
        <SummaryRow label={lbl.supplier_debt_balance} value={metrics.supplierDebtBalance} currency={currency} indent color="text-orange-700" />
      </SectionCard>

      {/* Customer Debt Balance */}
      <SectionCard icon={Users} title={lbl.customer_debt_balance} color="bg-amber-50">
        <SummaryRow label={lbl.customer_debt_balance} value={metrics.customerDebtBalance} currency={currency} indent color="text-amber-700" />
      </SectionCard>
    </div>
    <CashRegister sales={daySales} />
    <POSReconciliation key={JSON.stringify([restaurantId,branch,branchId,todayStr])} sales={daySales} restaurantId={restaurantId} />
  </>);
}
