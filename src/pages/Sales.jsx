import { afterClosing, canResumeClosing } from '@/lib/closing/afterClosing';
import { priorShiftCount } from '@/lib/closing/sessionChecks';
import { buildClosingTrendIndex } from '@/lib/closingHistoryAnalytics';
import React, { useState, useMemo, useCallback, useEffect, useRef, lazy, Suspense } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { supabase } from '@/api/supabaseClient';
import { useLanguage } from '@/lib/LanguageContext';
import { useNotificationRecord } from '@/components/notifications/NotificationRecordLink';
import PageHeader from '@/components/shared/PageHeader';
// SalesForm removed to enforce single ERP workspace entry point
import UnifiedSalesClosing from '@/components/sales/UnifiedSalesClosing';
import SalesListItem from '@/components/sales/SalesListItem';
import ClosingHistoryToolbar from '@/components/sales/ClosingHistoryToolbar';
import EmptyState from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Plus, Download, SlidersHorizontal, BarChart3, Loader2 } from 'lucide-react';
import ExportDialog from '@/components/shared/ExportDialog';
import SalesFilterSidebar from '@/components/sales/SalesFilterSidebar';
import { useNotify } from '@/lib/useNotify';
import { useNetworkSettlement } from '@/hooks/useNetworkSettlement';
import { toast } from 'sonner';
import { useAuth } from '@/lib/AuthContext';
import { useTenant } from '@/lib/TenantContext';
import { useBranchScope } from '@/lib/BranchScopeContext';
import { useRole, ROLES } from '@/lib/RoleContext';
import { format } from 'date-fns';
// Summary and export/PDF code are not needed to enter a closing.
const CustomerCollections = lazy(() => import('@/components/sales/CustomerCollections'));
const CashRegister = lazy(() => import('@/components/sales/CashRegister'));
const POSReconciliation = lazy(() => import('@/components/sales/POSReconciliation'));
const DailySummary = lazy(() => import('@/components/sales/DailySummary'));
import { filterDailySalesRecords, toDailySalesCardRecord } from '@/lib/dailySalesPresentation';
import { closingSaveErrorMessage, recordClosingOwnerPayment, saveClosingSession } from '@/lib/closing/ClosingRepository';
import { dailyClosingDefaults } from '@/lib/closing/CashReconciliationLedger';
import { invalidateCustomerReceivableQueries } from '@/lib/debt/customerReceivableRepository';

const asRecordArray = (value) => Array.isArray(value) ? value.filter(Boolean) : [];

const dailySalesTotal = (sale) =>
  Number(sale?.restaurant_cash ?? sale?.cash ?? 0) +
  Number(sale?.restaurant_network ?? sale?.network ?? 0) +
  Number(sale?.credit ?? 0) +
  Number(sale?.custom_sources_total ?? 0);

const sameScopeValue = (left, right) => String(left || '').trim() === String(right || '').trim();
const salesClosingCashierId = (record) => record?.cashier_id || record?.cashier_employee_id || record?.manager_user_id || null;
const matchesSalesClosingSession = (record, session) => {
  if (!record || !session) return false;
  const branchMatches = record.branch_id && session.branch_id
    ? sameScopeValue(record.branch_id, session.branch_id)
    : sameScopeValue(record.branch, session.branch);
  const recordCashierId = salesClosingCashierId(record);
  const cashierMatches = session.cashier_id
    ? (recordCashierId ? sameScopeValue(recordCashierId, session.cashier_id) : sameScopeValue(record.cashier_name, session.cashier_name))
    : sameScopeValue(record.cashier_name, session.cashier_name);
  return branchMatches
    && sameScopeValue(record.date, session.date)
    && sameScopeValue(record.shift, session.shift)
    && cashierMatches;
};

export default function Sales() {
  const { t, currency, lang, dir, translateLiteral } = useLanguage();
  const { branches: tenantBranches, orgId, ownerFilter, activeRestaurant } = useTenant();
  const {
    selectedBranchId,
    selectedBranchKey,
    isAllBranches,
  } = useBranchScope();
  const branches = asRecordArray(tenantBranches);
  const qc = useQueryClient();
  const notif = useNotify();
  const { user } = useAuth();
  const { role } = useRole();
  const isBranchManager = role === ROLES.MANAGER;
  const canManageDriverSales = role === ROLES.OWNER || isBranchManager;
  const isDriverSale = (sale) => Boolean(sale?.driver_id || sale?.drivers_json);
  const { autoSettle } = useNetworkSettlement({ orgId, user, currency });
  const linked=useNotificationRecord();
  const [showForm, setShowForm] = useState(!new URLSearchParams(window.location.search).has('notification'));
  useEffect(()=>{if(linked?.event) setShowForm(false);},[linked?.event?.id]);
  const [editing, setEditing] = useState(null);
  const [newClosingDefaults, setNewClosingDefaults] = useState(null);
  const [newClosingInstance, setNewClosingInstance] = useState(0);
  const [sessionContext, setSessionContext] = useState(null);
  const [isOpeningNewClosing, setIsOpeningNewClosing] = useState(false);
  const openingRequest = useRef(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const exportInFlight = useRef(false);
  const [showFinancialPanel, setShowFinancialPanel] = useState(false);
  const [filters, setFilters] = useState({ branch: 'all', from: '', to: '', minTotal: '', maxTotal: '' });
  const [historyFilters, setHistoryFilters] = useState({ month: format(new Date(), 'yyyy-MM'), branch: 'all', cashier: 'all' });
  const [historyStatus, setHistoryStatus] = useState('all');
  const [expandedClosingId, setExpandedClosingId] = useState(null);
  useEffect(() => {
    setFilters((current) => ({ ...current, branch: isAllBranches ? 'all' : (selectedBranchKey || 'all') }));
  }, [isAllBranches, selectedBranchKey]);
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  // Invoice state — shown after successful save
  const [savedInvoice, setSavedInvoice] = useState(null);
  const [showInvoiceDialog, setShowInvoiceDialog] = useState(false);

  // Canonical UUID branch rows and legacy key rows are both filtered by the
  // authenticated restaurant on the server. No broad tenant dataset is filtered
  // in the browser when a particular branch is selected.
  const fetchScopedSales = useCallback(async () => {
    if (!activeRestaurant?.id) return [];
    const baseQuery = () => supabase.from('daily_sales').select('*')
      .eq('restaurant_id', activeRestaurant.id)
      .order('date', { ascending: false })
      .order('session_closed_at', { ascending: false, nullsFirst: false })
      .limit(2000);
    if (isAllBranches) {
      const { data, error } = await baseQuery();
      if (error) throw error;
      return asRecordArray(data);
    }
    if (!selectedBranchId || !selectedBranchKey) return [];
    const [canonical, legacy] = await Promise.all([
      baseQuery().eq('branch_id', selectedBranchId),
      baseQuery().is('branch_id', null).eq('branch', selectedBranchKey),
    ]);
    if (canonical.error || legacy.error) throw canonical.error || legacy.error;
    return asRecordArray(Array.from(new Map([...(canonical.data || []), ...(legacy.data || [])]
      .map((record) => [record.id, record])).values()));
  }, [activeRestaurant?.id, isAllBranches, selectedBranchId, selectedBranchKey]);

  const { data: salesData, isLoading, isError } = useQuery({
    queryKey: ['sales', activeRestaurant?.id, selectedBranchId, selectedBranchKey, isAllBranches],
    queryFn: fetchScopedSales,
    staleTime: 120000,
    enabled: Boolean(activeRestaurant?.id),
  });
  // Do not render a prior branch list while the canonical selected branch is
  // loading. A query key contains the complete branch scope, and this guard
  // makes the transition visually empty rather than temporarily stale.
  const sales = isLoading ? [] : asRecordArray(salesData);

  // A successful Closing must refresh authoritative server state before the
  // workspace reports completion. This routine was missing at runtime, causing
  // a ReferenceError after the transactional RPC had already committed.
  const invalidateSalesQueries = useCallback(() => {
    [
      ['sales'],
      ['daily_sales'],
      ['closing_daily_summary'],
      ['quick_closing_automatic_sources'],
      ['daily_sales_history'],
      ['daily_sales_network'],
      ['sales_dashboard'],
    ].forEach((queryKey) => qc.invalidateQueries({ queryKey }));
  }, [qc]);

  useEffect(() => {
    // A branch switch invalidates every mutable Closing artifact from the former
    // scope: draft/edit selection, history selections, session identity, and the
    // component key used to mount its local input state.
    // Only cancel inactive scopes. Cancelling the whole prefix here also
    // cancels the newly mounted history observer and leaves it without data.
    // Active reads are already isolated by the complete scope in their key.
    qc.cancelQueries({ queryKey: ['sales'], type: 'inactive' });
    openingRequest.current = null;
    setIsOpeningNewClosing(false);
    setEditing(null);
    setNewClosingDefaults(null);
    setSessionContext(null);
    setShowForm(true);
    setNewClosingInstance((value) => value + 1);
  }, [activeRestaurant?.id, qc, selectedBranchId, selectedBranchKey]);

  const saveScope = useRef(null);
  useEffect(() => {
    saveScope.current = {};
    return () => { saveScope.current = null; };
  }, [activeRestaurant?.id, selectedBranchId, selectedBranchKey, newClosingInstance, editing?.id, showForm]);

  const updateClosingSessionContext = useCallback((nextContext) => {
    setSessionContext((current) => {
      const next = nextContext || null;
      if (current && next && ['date', 'branch', 'branch_id', 'shift', 'cashier_id', 'cashier_name'].every((key) => sameScopeValue(current[key], next[key]))) return current;
      return next;
    });
  }, []);

  const findExistingClosingSession = useCallback(async (session) => {
    if (!activeRestaurant?.id || !session?.date || !session?.branch || !session?.shift) return null;
    const baseQuery = () => supabase.from('daily_sales')
      .select('*')
      .eq('restaurant_id', activeRestaurant.id)
      .eq('date', session.date)
      .eq('shift', session.shift)
      .in('closing_state', ['draft', 'ready'])
      .limit(50);
    const [canonical, legacy] = await Promise.all([
      session.branch_id ? baseQuery().eq('branch_id', session.branch_id) : Promise.resolve({ data: [], error: null }),
      baseQuery().is('branch_id', null).eq('branch', session.branch),
    ]);
    if (canonical.error || legacy.error) throw canonical.error || legacy.error;
    const candidates = Array.from(new Map([...(canonical.data || []), ...(legacy.data || [])]
      .map((record) => [record.id, record])).values());
    return candidates.find((record) => matchesSalesClosingSession(record, session)) || null;
  }, [activeRestaurant?.id]);

  const openNewClosing = useCallback(async () => {
    if (openingRequest.current) return;
    const session = sessionContext;
    if (!session?.date || !session?.branch || !session?.shift || (!session?.cashier_id && !session?.cashier_name)) {
      setEditing(null);
      setNewClosingDefaults(null);
      setShowForm(true);
      return;
    }
    const request = {};
    openingRequest.current = request;
    setIsOpeningNewClosing(true);
    try {
      const existing = await findExistingClosingSession(session);
      if (openingRequest.current !== request) return;
      if (existing && ['draft', 'ready'].includes(existing.closing_state || 'draft')) {
        setNewClosingDefaults(null);
        setEditing(existing);
        setShowForm(true);
        toast.info('Draft already exists for this business day, branch, shift, and cashier. Resumed the daily Closing.');
        return;
      }
      // Finalized sessions stay in History. A new session retains today's date
      // and records only the sales made since the previous closing.
      // Opening is in-memory until Save Draft or Finalize. The helper deliberately
      // resets all daily sales, credit, payment, cash, expense, and reconciliation inputs.
      setEditing(null);
      setNewClosingDefaults(dailyClosingDefaults({
        date: session.date,
        branch: session.branch,
        branchId: session.branch_id || null,
        shift: session.shift,
        cashierId: session.cashier_id || null,
        cashierName: session.cashier_name || '',
      }));
      setNewClosingInstance((value) => value + 1);
      setShowForm(true);
      toast.success('New closing session opened. No record is created until you save it.');
    } catch (error) {
      if (openingRequest.current !== request) return;
      toast.error(`Unable to open a closing session: ${error?.message || 'Unknown error'}`);
    } finally {
      if (openingRequest.current === request) {
        openingRequest.current = null;
        setIsOpeningNewClosing(false);
      }
    }
  }, [findExistingClosingSession, sessionContext]);

  // Only create wallet transactions for COUNTER (restaurant) sales.
  const autoWalletTx = async (saleData, saleId, prevSale = null) => {
    try {
      const promises = [];
      const base = { 
        transaction_date: saleData.date, 
        branch: saleData.branch, 
        auto_generated: true, 
        reference_id: saleId,
        restaurant_id: saleData.restaurant_id || activeRestaurant?.id,
        // RLS required scope field
        branch_id: saleData.branch_id || null,
      };

      if (prevSale) {
        const existing = asRecordArray(await base44.entities.WalletTransaction.filter({ reference_id: prevSale.id, auto_generated: true }));
        await Promise.all(existing.map(tx => base44.entities.WalletTransaction.delete(tx.id)));
      }

      const rNet = Number(saleData.restaurant_network) || 0;
      const rCash = Number(saleData.restaurant_cash) || 0;

      if (rNet > 0) {
        promises.push(base44.entities.WalletTransaction.create({
          ...base,
          transaction_type: 'network_sales_auto', 
          flow_type: 'network_sales_auto',
          wallet: 'owner_network', 
          direction: 'in',
          amount: rNet, 
          payment_method: 'network',
          description: `Counter network — ${saleData.branch} — ${saleData.date}`,
        }));
      }

      if (rCash > 0) {
        promises.push(base44.entities.WalletTransaction.create({
          ...base,
          transaction_type: 'cash_sales_branch', 
          flow_type: 'cash_sales_branch',
          wallet: 'branch_cash', 
          direction: 'in',
          amount: rCash, 
          payment_method: 'cash',
          description: `Counter cash — ${saleData.branch} — ${saleData.date}`,
        }));
      }

      await Promise.all(promises);
      qc.invalidateQueries({ queryKey: ['wallet_transactions'] });
    } catch (e) {
      console.warn('[autoWalletTx] optional wallet update failed:', e.message);
    }
  };

  // Rule 6: Auto-create Owner Capital Contribution treasury entries.
  // Two separate cases:
  //   (a) Cash Reconciliation shortage — owner injects cash to balance register
  //   (b) Purchases > Sales — owner covers operating loss from personal funds
  // Neither case modifies Sales Total, Network, or Credit.
  const autoOwnerCapitalTx = async (saleData, saleId) => {
    // Case (a): owner cash injection to cover register shortage
    const cashContrib = Number(saleData.owner_cash_injection) || 0;
    // Case (b): owner capital to cover purchases > sales operating loss.
    // It is derived from persisted values because no separate database column exists.
    const purchasesContrib = Math.max(0, (Number(saleData.approved_purchases_total) || 0) - dailySalesTotal(saleData));

    if (cashContrib <= 0 && purchasesContrib <= 0) return;

    try {
      // Remove any existing owner-capital txs for this sale to avoid duplicates
      const existing = asRecordArray(await base44.entities.WalletTransaction.filter({
        reference_id: saleId,
        auto_generated: true,
      }));
      const prev = existing.filter(tx => tx.type === 'owner_capital_contribution');
      await Promise.all(prev.map(tx => base44.entities.WalletTransaction.delete(tx.id)));

      const creates = [];

      if (cashContrib > 0) {
        creates.push(base44.entities.WalletTransaction.create({
          transaction_date: saleData.date,
          transaction_type: 'owner_capital_contribution',
          flow_type: 'owner_capital_contribution',
          wallet: 'owner_cash',
          direction: 'in',
          amount: cashContrib,
          payment_method: 'cash',
          branch: saleData.branch,
          description: `Owner Capital Contribution — Cash Register Shortage — ${saleData.branch} — ${saleData.date}`,
          reference_id: saleId,
          auto_generated: true,
          recorded_by: user?.email || '',
          notes: 'Cash reconciliation: owner covered register shortage. Not classified as sales revenue.',
          restaurant_id: saleData.restaurant_id || activeRestaurant?.id,
          branch_id: saleData.branch_id || null,
        }));
      }

      if (purchasesContrib > 0) {
        creates.push(base44.entities.WalletTransaction.create({
          transaction_date: saleData.date,
          transaction_type: 'owner_capital_contribution',
          flow_type: 'owner_capital_contribution',
          wallet: 'owner_cash',
          direction: 'in',
          amount: purchasesContrib,
          payment_method: 'cash',
          branch: saleData.branch,
          description: `Owner Capital Contribution — Purchases Exceed Sales — ${saleData.branch} — ${saleData.date}`,
          reference_id: saleId,
          auto_generated: true,
          recorded_by: user?.email || '',
          notes: `Operating loss covered by owner. Sales=${dailySalesTotal(saleData)}, Purchases=${saleData.approved_purchases_total || 0}. Not classified as sales revenue.`,
          restaurant_id: saleData.restaurant_id || activeRestaurant?.id,
          branch_id: saleData.branch_id || null,
        }));
      }

      await Promise.all(creates);
      qc.invalidateQueries({ queryKey: ['wallet_transactions'] });
    } catch (e) {
      console.warn('[autoOwnerCapitalTx] failed:', e.message);
    }
  };

  // Cash Reconciliation treasury entries.
  // These are AUDIT records only — they do NOT modify Sales Total, Network, or Credit.
  const autoShortageOveageTx = async (saleData, saleId) => {
    const cashStatus = saleData.cash_status;
    // Shortage and overage are derived from the persisted reconciliation difference.
    const cashDifference = Number(saleData.cash_difference) || 0;
    const shortageAmt = Math.max(0, -cashDifference);
    const overageAmt  = Math.max(0, cashDifference);

    const isApprovedShortage = cashStatus === 'Shortage' && saleData.manager_approval && shortageAmt > 0;
    const isOverage           = cashStatus === 'Overage'  && overageAmt > 0;
    if (!isApprovedShortage && !isOverage) return;

    try {
      // Remove any existing shortage/overage tx for this sale
      const existing = asRecordArray(await base44.entities.WalletTransaction.filter({
        reference_id: saleId,
        auto_generated: true,
      }));
      const prev = existing.filter(tx =>
        tx.description && (tx.description.includes('Cash Shortage') || tx.description.includes('Cash Overage'))
      );
      await Promise.all(prev.map(tx => base44.entities.WalletTransaction.delete(tx.id)));

      if (isApprovedShortage) {
        // Shortage: audit record — does NOT reduce sales
        await base44.entities.WalletTransaction.create({
          transaction_date: saleData.date,
          transaction_type: 'cash_reconciliation_shortage',
          flow_type: 'cash_reconciliation_shortage',
          wallet: 'branch_cash',
          direction: 'out',
          amount: shortageAmt,
          payment_method: 'cash',
          branch: saleData.branch,
          description: `Cash Shortage (Reconciliation) — ${saleData.branch} — ${saleData.date} — Cashier: ${saleData.cashier_name || ''} — Approved by: ${saleData.manager_approved_by || ''}`,
          reference_id: saleId,
          auto_generated: true,
          recorded_by: saleData.manager_approved_by || '',
          notes: 'Reconciliation audit entry. Sales Total is unchanged.',
          restaurant_id: saleData.restaurant_id || activeRestaurant?.id,
          branch_id: saleData.branch_id || null,
        });
      }

      if (isOverage) {
        // Overage: audit record — does NOT increase sales
        await base44.entities.WalletTransaction.create({
          transaction_date: saleData.date,
          transaction_type: 'cash_reconciliation_overage',
          flow_type: 'cash_reconciliation_overage',
          wallet: 'branch_cash',
          direction: 'in',
          amount: overageAmt,
          payment_method: 'cash',
          branch: saleData.branch,
          description: `Cash Overage (Reconciliation) — ${saleData.branch} — ${saleData.date} — Cashier: ${saleData.cashier_name || ''}`,
          reference_id: saleId,
          auto_generated: true,
          recorded_by: saleData.manager_approved_by || '',
          notes: 'Reconciliation audit entry. Sales Total is unchanged.',
          restaurant_id: saleData.restaurant_id || activeRestaurant?.id,
          branch_id: saleData.branch_id || null,
        });
      }

      qc.invalidateQueries({ queryKey: ['wallet_transactions'] });
    } catch (e) {
      console.warn('[autoShortageOveageTx] failed:', e.message);
    }
  };

  // Auto-generate invoice after sale save — SILENT BACKGROUND PDF GENERATION
  const autoGenerateInvoice = async (saleData, saleId) => {
    // Fired in background — do NOT await this in handleSave to keep UI fast.
    try {
      // The canonical invoice is committed by the server trigger together with
      // the closing. Never allocate another number or pick a legacy duplicate.
      if (!saleData.restaurant_id || !saleData.invoice_number) return;
      const { data: invoice, error } = await supabase.from('sales_invoices')
        .select('*').eq('restaurant_id', saleData.restaurant_id)
        .eq('sale_id', saleId).eq('invoice_number', saleData.invoice_number).maybeSingle();
      if (error) throw error;
      if (!invoice) return;

      // Generate and store permanent PDF in background
      try {
        const { generateAndUploadPDF } = await import('@/lib/salesInvoiceService');
        await generateAndUploadPDF(invoice, 'BizCTRL', currency, { lang, dir, translateLiteral, branches });
        qc.invalidateQueries({ queryKey: ['sales_invoices'] });
      } catch (pdfErr) {
        console.warn('[Sales] Silent PDF generation failed:', pdfErr);
      }
    } catch (err) {
      console.warn('[Sales] Background invoice task failed:', err.message);
    }
  };

  // All Sales Closing persistence is intentionally routed through
  // saveClosingSession() below. Direct entity mutations are forbidden because
  // they bypass the canonical server lifecycle and audit transaction.

  const closingTrends = useMemo(() => buildClosingTrendIndex(sales), [sales]);
  const filtered = useMemo(() => filterDailySalesRecords(sales, filters), [sales, filters]);
  const historyScopeRecords = useMemo(() => filtered.filter((sale) => {
    if (historyFilters.month !== 'all' && !String(sale.date || '').startsWith(historyFilters.month)) return false;
    if (historyFilters.branch !== 'all' && sale.branch !== historyFilters.branch) return false;
    const cashierName = sale.cashier_name || sale.manager_name || '';
    if (historyFilters.cashier !== 'all' && cashierName !== historyFilters.cashier) return false;
    return true;
  }), [filtered, historyFilters]);
  const historyRecords = useMemo(() => historyScopeRecords.filter((sale) => {
    const closingState = sale.closing_state || 'finalized';
    if (historyStatus === 'finalized') return closingState === 'finalized';
    if (historyStatus === 'draft') return ['draft', 'ready'].includes(closingState);
    if (historyStatus === 'variance') return Math.abs(Number(sale.cash_difference) || 0) > 0 || ['Shortage', 'Overage'].includes(sale.cash_status);
    return true;
  }), [historyScopeRecords, historyStatus]);
  const updateHistoryFilter = useCallback((key, value) => {
    setHistoryFilters((current) => ({ ...current, [key]: value }));
    setExpandedClosingId(null);
  }, []);

  const runClosingFinalizationSideEffects = (savedClosing, previousClosing) => {
    if (!savedClosing?._finalizedTransition || savedClosing?._idempotent) return;
    // Wallet-first settlement is part of the canonical finalization transaction.
    // Customer Credit receivables are written in the finalized Closing database
    // transaction; no client-side debt write is permitted.
    // The database trigger also creates the canonical sales invoice. The client
    // must never create a second invoice or allocate another invoice number.
    invalidateCustomerReceivableQueries(qc);
    void autoGenerateInvoice(savedClosing, savedClosing.id);
    // Notification delivery is supplemental; do not block the committed save.
    void Promise.resolve().then(() => notif.sale({ branch: savedClosing.branch, amount: dailySalesTotal(savedClosing), action: previousClosing ? 'update' : 'create' }))
      .catch(error => console.warn('[Sales] Closing finalization notification failed:', error?.message || error));
  };

  const handleSave = async (data, proofUrl, ocr) => {
    if (editing?.id && !canResumeClosing(editing)) throw new Error('This closing is read-only.');
    const scopeAtSubmit = saveScope.current;
    const activeBranch = branches.find((branch) => String(branch.id) === String(selectedBranchId));
    const activeBranchKey = activeBranch?.key || activeBranch?.branch_key || null;
    const payloadBranchId = data?.branch_id ? String(data.branch_id) : null;
    if (isAllBranches || !selectedBranchId || !activeBranchKey || payloadBranchId !== String(selectedBranchId) || data?.branch !== activeBranchKey) {
      /** @type {Error & {code?:string,userMessage?:string}} */
      const error = new Error('The Closing branch changed or is unavailable. Reload the active branch context before saving.');
      error.code = 'SALES_CLOSING_BRANCH_CONTEXT_MISMATCH';
      error.userMessage = error.message;
      throw error;
    }
    if (editing?.id && !matchesSalesClosingSession(editing, {
      branch_id: selectedBranchId,
      branch: activeBranchKey,
      date: editing.date,
      shift: editing.shift,
      cashier_id: salesClosingCashierId(editing),
      cashier_name: editing.cashier_name,
    })) {
      /** @type {Error & {code?:string,userMessage?:string}} */
      const error = new Error('The selected draft belongs to a different branch. Reload the active branch context before saving.');
      error.code = 'SALES_CLOSING_BRANCH_CONTEXT_MISMATCH';
      error.userMessage = error.message;
      throw error;
    }
    const payload = {
      ...data,
      restaurant_id: activeRestaurant?.id || data.restaurant_id,
      // The transactional server path uses this explicit raw count. `closing_cash`
      // remains a legacy derived field and is never trusted as an input.
      actual_cash: data.actual_cash ?? data.actualCash ?? null,
    };
    try {
      const saved = await saveClosingSession({ payload, closingId: editing?.id || null });
      const next = afterClosing(saved);
      if (scopeAtSubmit && saveScope.current === scopeAtSubmit) {
        if (next) {
          setEditing(null);
          setNewClosingDefaults(next);
          setNewClosingInstance(value => value + 1);
          setShowForm(true);
          toast.success(lang === 'fa' ? 'کلوزینگ نهایی شد. فقط فروش جدید را وارد کنید.' :
            lang === 'ar' ? 'تم الإقفال. أدخل المبيعات الجديدة فقط.' : 'Closing finalized. Enter new sales only.');
        } else if (canResumeClosing(saved)) {
          setEditing(saved);
        }
      }
      // Seed only the exact current history cache from the committed response.
      // The scoped server refresh still runs, but must not delay acknowledgment.
      qc.setQueryData(['sales', activeRestaurant?.id, selectedBranchId, selectedBranchKey, isAllBranches], previous =>
        Array.isArray(previous) ? [saved, ...previous.filter(row => row.id !== saved.id)] : previous);
      invalidateSalesQueries();
      runClosingFinalizationSideEffects(saved, editing);
      return saved;
    } catch (error) {
      error.userMessage = error.userMessage || closingSaveErrorMessage(error);
      throw error;
    }
  };


  const handleOwnerSettlementPayment = useCallback(async (closingId) => {
    const payment = await recordClosingOwnerPayment({ closingId });
    invalidateSalesQueries();
    qc.invalidateQueries({ queryKey: ['sales-closing-cash-ledger-context'] });
    qc.invalidateQueries({ queryKey: ['cash_movements'] });
    return payment;
  }, [invalidateSalesQueries, qc]);

  const handleExport = async ({ format: fmt, from, to, branch }) => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    try {
    const { downloadCSV, downloadPDF, buildSalesCSV, buildSalesPDF } = await import('@/lib/exportUtils');
    const data = sales.filter(s => {
      if (!s.date) return false;
      const inRange = (!from || s.date >= from) && (!to || s.date <= to);
      const inBranch = branch === 'all' || s.branch === branch;
      return inRange && inBranch;
    }).sort((a, b) => a.date.localeCompare(b.date));

    const branchLabel = branch === 'all' ? 'All Branches' : (branches.find(b => b.key === branch)?.label || branch);
    const subtitle = `${branchLabel} | ${from} → ${to}`;
    const filename = `sales_${from}_${to}_${branch}`;

    if (fmt === 'csv') {
      const { headers, rows } = buildSalesCSV(data, t, currency, branches);
      downloadCSV(`${filename}.csv`, headers, rows);
    } else {
      const { headers, rows, totalsRow } = buildSalesPDF(data, t, currency, branches, subtitle);
      downloadPDF({ filename: `${filename}.pdf`, title: t('daily_sales'), subtitle, headers, rows, totalsRow, lang, dir });
    }
    setShowExport(false);
    } catch (error) {
      console.warn('[Sales] Export failed:', error?.message || error);
      toast.error(lang === 'fa' ? 'خروجی آماده نشد؛ دوباره تلاش کنید.' : lang === 'ar' ? 'تعذر التصدير، حاول مرة أخرى.' : 'Export failed. Please try again.');
    } finally {
      exportInFlight.current = false;
    }
  };

  const priorClosings = useMemo(() => isError || isLoading || selectedBranchId !== sessionContext?.branch_id
    ? 0 : priorShiftCount(asRecordArray(salesData), activeRestaurant?.id, sessionContext),
  [isError, isLoading, selectedBranchId, sessionContext, salesData, activeRestaurant?.id]);
  const activeFilterCount = [
    isAllBranches && filters.branch !== 'all', filters.from, filters.to, filters.minTotal, filters.maxTotal,
  ].filter(Boolean).length;

  return (
    <div className="min-w-0 max-w-full">
      <PageHeader
        title="Sales Closing"
        action={
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <Button size="sm" variant="outline" onClick={() => setShowExport(true)} className="flex-1 sm:flex-none">
              <Download className="w-4 h-4 mr-1" /> Export
            </Button>
            <Button
              size="sm"
              variant={showFinancialPanel ? 'default' : 'outline'}
              aria-expanded={showFinancialPanel} onClick={() => setShowFinancialPanel(v => !v)}
              className="flex-1 sm:flex-none"
            >
              <BarChart3 className="w-4 h-4 mr-1" /> {lang === 'fa' ? 'خلاصهٔ امروز' : lang === 'ar' ? 'ملخص اليوم' : "Today’s summary"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowFilters(v => !v)} className="relative flex-none" aria-expanded={showFilters} aria-label="Filter closing history">
              <SlidersHorizontal className="w-4 h-4" />
              {activeFilterCount > 0 && (
                <span className="absolute top-0 end-0 bg-primary text-primary-foreground text-[10px] rounded-full w-4 h-4 flex items-center justify-center font-bold">
                  {activeFilterCount}
                </span>
              )}
            </Button>
            {!showForm && !editing && <Button size="sm" onClick={openNewClosing} disabled={isOpeningNewClosing} aria-busy={isOpeningNewClosing} className="w-full sm:w-auto">
              {isOpeningNewClosing ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Plus className="w-4 h-4 mr-1" />}{isOpeningNewClosing ? 'Opening…' : 'New Closing'}
            </Button>}
          </div>
        }
      />

        {showFilters && (
          <div className="mb-3 w-full max-w-md">
            <SalesFilterSidebar branchLocked={!isAllBranches} filters={filters} onChange={setFilters} onClose={() => setShowFilters(false)} />
          </div>
        )}

      {/* Financial Panel — toggled by Summary button */}
      {showFinancialPanel && (
        <Suspense fallback={<p role="status" className="py-3 text-sm text-muted-foreground">{t('loading')}</p>}>
        <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <CustomerCollections date={todayStr} branch={isAllBranches ? filters.branch : selectedBranchKey} />
          <DailySummary date={todayStr} branch={isAllBranches ? filters.branch : selectedBranchKey}>
            {(rows, restaurantId, scopeKey) => <>
              <CashRegister sales={rows} />
              <POSReconciliation key={scopeKey} sales={rows} restaurantId={restaurantId} />
            </>}
          </DailySummary>
        </div>
        </Suspense>
      )}

      {(showForm || editing) && (
        <section aria-label="Sales Closing" className="mb-4 min-w-0 rounded-2xl border border-border bg-background shadow-sm">
          <UnifiedSalesClosing
            key={editing?.id || `new-closing-${newClosingInstance}-${selectedBranchId || 'none'}-${selectedBranchKey || 'none'}`}
            initial={editing || newClosingDefaults || undefined}
            priorClosings={priorClosings}
            onSubmit={handleSave}
            onCancel={() => { setEditing(null); setNewClosingDefaults(null); setShowForm(false); }}
            onOpenExistingClosing={record => { if (!canResumeClosing(record)) { setExpandedClosingId(record.id); return; } setNewClosingDefaults(null); setEditing(record); setShowForm(false); }}
            onNewClosing={openNewClosing}
            onSessionContextChange={updateClosingSessionContext}
            onRecordOwnerPayment={handleOwnerSettlementPayment}
            isOpeningNewClosing={isOpeningNewClosing}
          />
        </section>
      )}

      {linked?.event?.entity==='daily_sales' && linked.record && <SalesListItem key={`notification-${linked.event.id}`} sale={toDailySalesCardRecord(linked.record)} trend={closingTrends.get(linked.record.id)} record={linked.record} expanded onToggleExpanded={null} onEdit={(sale)=>{if(!canResumeClosing(sale)) return; if(isDriverSale(sale) && !canManageDriverSales) return;setNewClosingDefaults(null);setEditing(sale);setShowForm(false);}} onExport={()=>setShowExport(true)} onDelete={null} selected={false} onToggleSelect={null}/>}

      <div className="flex flex-col md:flex-row gap-4">
        <div className="flex-1 min-w-0 w-full">
          <ClosingHistoryToolbar
            records={historyScopeRecords}
            allRecords={filtered}
            branches={branches}
            filters={historyFilters}
            onFilterChange={updateHistoryFilter}
            statusTab={historyStatus}
            onStatusTabChange={(value) => { setHistoryStatus(value); setExpandedClosingId(null); }}
            onExport={() => setShowExport(true)}
          />
          {isLoading ? (
            <p className="text-center text-muted-foreground text-sm py-8">{t('loading')}</p>
          ) : historyRecords.length === 0 ? (
            <div>
              {isError && (
                <p role="status" className="mb-3 text-center text-sm text-muted-foreground">
                  Saved sales could not be refreshed. You can still add a sales record.
                </p>
              )}
              <EmptyState />
            </div>
          ) : (
            <div className="space-y-3">
              {historyRecords.map(s => (
                <SalesListItem
                  key={s.id}
                  sale={toDailySalesCardRecord(s)}
                  trend={closingTrends.get(s.id)}
                  record={s}
                  expanded={expandedClosingId === s.id}
                  onToggleExpanded={() => setExpandedClosingId((current) => current === s.id ? null : s.id)}
                  onEdit={(sale) => {
                    if (!canResumeClosing(sale)) { setExpandedClosingId(sale.id); return; }
                    if (isDriverSale(sale) && !canManageDriverSales) {
                      toast.error('Driver Sales can only be edited by the restaurant Owner or assigned Branch Manager.');
                      return;
                    }
                    setNewClosingDefaults(null);
                    setEditing(sale);
                    setShowForm(false);
                  }}
                  onExport={() => setShowExport(true)}
                  onDelete={null}
                  selected={false}
                  onToggleSelect={null}
                />
              ))}
            </div>
          )}
        </div>
      </div>


      {/* Invoice Share/Download Dialog removed to prevent blocking UI */}

      <ExportDialog open={showExport} onClose={() => setShowExport(false)} onExport={handleExport} title={t('daily_sales')} />
    </div>
  );
}
