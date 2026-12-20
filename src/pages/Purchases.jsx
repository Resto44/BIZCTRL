import { useNotificationRecord } from '@/components/notifications/NotificationRecordLink';
/**
 * Purchases — Enterprise Procurement & Accounts Payable
 * Full invoice-based workflow with overdue detection, multi-line items,
 * branch/status filtering, and supplier ledger integration.
 */

import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { useLanguage } from '@/lib/LanguageContext';
import { useTenant } from '@/lib/TenantContext';
import { useBranchScope } from '@/lib/BranchScopeContext';
import { useRole, ROLES } from '@/lib/RoleContext';
import PageHeader from '@/components/shared/PageHeader';
import BranchSelect from '@/components/shared/BranchSelect';
import PurchaseInvoiceForm from '@/components/purchases/PurchaseInvoiceForm';
import PurchaseInvoiceList from '@/components/purchases/PurchaseInvoiceList';
import OwnerPurchaseGoodsReceipt from '@/components/purchases/OwnerPurchaseGoodsReceipt';
import SupplierWorkspacePayment from '@/components/suppliers/SupplierWorkspacePayment';
import { supplierOutstandingAmount, isOpenSupplierPayable } from '@/lib/supplierOpenPayables';
import { supplierPaymentReview } from '@/lib/purchaseRecognition';
import { readAllPortalRows } from '@/lib/portalReliability';
import { downloadPurchaseInvoicePDF, sharePurchaseInvoicePDF } from '@/lib/purchaseInvoicePdf';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import {
  Plus, BarChart3, BookOpen, Receipt, Search, AlertCircle, Clock, Download, Share2
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { deletePurchaseInvoiceWithRollback, getOverdueInfo } from '@/lib/procurementEngine';
import { totalUnallocatedSupplierOverpayments } from '@/lib/supplierPayablesIntegrity';

const STATUS_FILTERS = ['all', 'outstanding', 'review', 'draft', 'pending', 'approved', 'paid', 'partial', 'unpaid', 'cancelled'];

const imageDataForPDF = async source => {
  if(typeof source!=='string'||!source)return null;
  if(/^data:image\/(?:png|jpe?g);base64,/i.test(source))return source;
  if(!/^https:\/\//i.test(source)||typeof fetch==='undefined')return null;
  try{
    // Only embed public, CORS-enabled images; no credentials or auth tokens.
    const response=await fetch(source,{mode:'cors',credentials:'omit'});
    if(!response.ok)return null;
    const blob=await response.blob();
    if(!['image/jpeg','image/png'].includes(blob.type)||blob.size>1000000)return null;
    return await new Promise(resolve=>{
      const reader=new FileReader();
      reader.onerror=()=>resolve(null);
      reader.onload=()=>resolve(typeof reader.result==='string'?reader.result:null);
      reader.readAsDataURL(blob);
    });
  }catch{return null;}
};


export default function Purchases() {
  const [searchParams, setSearchParams] = useSearchParams();
  const openPayablesLink = searchParams.get('payables') === 'open';
  const { currency, lang } = useLanguage();
  const reviewLabel = lang === 'fa' ? 'بررسی پرداخت' : lang === 'ar' ? 'مراجعة الدفعات' : 'Payment review';
  const reviewLink = searchParams.get('payables') === 'review';
  const { activeRestaurant, branches } = useTenant();
  const { selectedBranchId, selectedBranchKey, isAllBranches, setSelectedBranchId } = useBranchScope();
  const { role, can, user } = useRole();
  const qc = useQueryClient();
  const isOwner = role === ROLES.OWNER;
  const canConfirmGoodsReceipt = isOwner || role === ROLES.MANAGER;
  const canDelete = role === ROLES.OWNER || role === ROLES.MANAGER || role === ROLES.GENERAL_MANAGER;

  const [showForm, setShowForm] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState(null);
  const [payingInvoice, setPayingInvoice] = useState(null);
  const [receivingInvoice, setReceivingInvoice] = useState(null);
  const [shareFallback, setShareFallback] = useState(null);
  const [pdfError, setPdfError] = useState('');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [bulkDeletingIds, setBulkDeletingIds] = useState(null);
  const linked=useNotificationRecord();
  const openedNotification=useRef(null);
  useEffect(()=>{
    if(linked?.event?.entity!=='supplier_invoices' || !linked.record || openedNotification.current===linked.event.id) return;
    openedNotification.current=linked.event.id;setEditing(linked.record);setShowForm(true);
  },[linked]);
  const filterBranch = isAllBranches ? 'all' : (selectedBranchKey || 'all');
  const [filterStatus, setFilterStatus] = useState(() => searchParams.get('payables') === 'open' ? 'outstanding' : 'all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (searchParams.get('create') !== '1') return;
    setEditing(null);
    setShowForm(true);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('create');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (reviewLink) {
      setFilterStatus('review');
      setSearchQuery('');
      return;
    }
    if (!openPayablesLink) return;
    setFilterStatus('outstanding');
    // Default to the full organization once; let the owner narrow by branch afterwards.
    // Branch-restricted users keep their authorized branch.
    if (isOwner) setSelectedBranchId('all');
  }, [reviewLink, openPayablesLink, isOwner, setSelectedBranchId]);

  // ── Fetch invoices ─────────────────────────────────────────────────────
  // Scope every request by the authenticated restaurant. For a selected branch,
  // canonical UUID records and legacy branch-keyed records are fetched server-side
  // and merged by primary key; no branch-name or client-side tenant-wide filter is used.
  const { data: invoices = [], isLoading, isError: invoicesError, refetch: refetchInvoices } = useQuery({
    queryKey: ['supplier_invoices', activeRestaurant?.id, selectedBranchId],
    queryFn: async () => {
      if (!activeRestaurant?.id) return [];
      const baseQuery = () => supabase.from('supplier_invoices').select('*')
        .eq('restaurant_id', activeRestaurant.id)
        .order('date', { ascending: false })
        .order('id', { ascending: false });
      // No 5,000-row truncation when the owner requests all unpaid invoices.
      if (isAllBranches) return readAllPortalRows(baseQuery);
      if (!selectedBranchId || !selectedBranchKey) return [];
      const [canonical, legacy] = await Promise.all([
        readAllPortalRows(() => baseQuery().eq('branch_id', selectedBranchId)),
        readAllPortalRows(() => baseQuery().is('branch_id', null).eq('branch', selectedBranchKey)),
      ]);
      return Array.from(new Map([...canonical, ...legacy]
        .map((record) => [record.id, record])).values());
    },
    staleTime: 120000,
    enabled: Boolean(activeRestaurant?.id),
  });

  const {data:deliveryReceipts=[],isLoading:deliveryReceiptsLoading,
    isError:deliveryReceiptsError,refetch:refetchDeliveryReceipts}=useQuery({
    queryKey:['supplier-invoice-delivery-receipts',activeRestaurant?.id,user?.id,role,selectedBranchId],
    enabled:Boolean(canConfirmGoodsReceipt&&activeRestaurant?.id),
    queryFn:async()=>{
      const {data,error}=await supabase.rpc('erp_supplier_invoice_delivery_receipts',{
        p_restaurant_id:activeRestaurant.id
      });
      if(error)throw error;
      if(!Array.isArray(data))throw new Error('SUPPLIER_INVOICE_RECEIPTS_INVALID_RESPONSE');
      return data;
    },
    refetchInterval:showForm ? false : 12000,refetchOnWindowFocus:!showForm,retry:1,
  });
  const receiptByInvoice=useMemo(()=>new Map(deliveryReceipts.map(row=>[String(row.invoice_id),row])),[deliveryReceipts]);

  const { data: businessBrand = null } = useQuery({
    queryKey: ['brand_settings', activeRestaurant?.id],
    queryFn: async () => {
      const {data,error}=await supabase.from('brand_settings').select('*')
        .eq('restaurant_id', activeRestaurant.id).limit(1).maybeSingle();
      if(error)throw error;
      return data;
    },
    enabled:!!activeRestaurant?.id,staleTime:120000,
    retry:false,
  });
  const invoicePdfEvidence = useRef(new Map());
  const loadInvoicePdfEvidence = async (inv) => {
    if(!inv?.id || !activeRestaurant?.id || inv.restaurant_id !== activeRestaurant.id)return null;
    if(invoicePdfEvidence.current.has(inv.id))return invoicePdfEvidence.current.get(inv.id);
    const ids=[...new Set((Array.isArray(inv.items)?inv.items:[])
      .map(item=>item.product_id).filter(id=>/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id||'')))].slice(0,40);
    const [payments,logs,images,restaurantLogo]=await Promise.all([
      supabase.from('supplier_payments').select('payment_method,date,amount')
        .eq('restaurant_id',activeRestaurant.id).eq('invoice_id',inv.id).limit(100)
        .then(result=>result.error?[]:result.data||[],()=>[]),
      supabase.from('audit_logs').select('action,user_name,created_date')
        .eq('restaurant_id',activeRestaurant.id).eq('entity_type','supplier_invoices')
        .eq('entity_id',inv.id).order('created_date',{ascending:true}).limit(30)
        .then(result=>result.error?[]:result.data||[],()=>[]),
      ids.length ? supabase.from('products').select('id,image_url')
        .eq('restaurant_id',activeRestaurant.id).in('id',ids).limit(40)
        .then(result=>result.error?[]:result.data||[],()=>[]):Promise.resolve([]),
      imageDataForPDF(businessBrand?.logo_url||activeRestaurant.logo_url),
    ]);
    const imageByProductId={};
    await Promise.all(images.map(async img=>{
      const encoded=await imageDataForPDF(img.image_url);
      if(encoded)imageByProductId[img.id]=encoded;
    }));
    const evidence={payments,auditEvents:logs,imageByProductId,restaurantLogo};
    invoicePdfEvidence.current.set(inv.id,evidence);
    return evidence;
  };
  const purchasePdfOptions = (inv, evidence=invoicePdfEvidence.current.get(inv.id)) => ({
    lang,currency:inv.currency||businessBrand?.currency||currency,
    business:activeRestaurant,
    brand:{...businessBrand,image_data:evidence?.restaurantLogo||null},
    branch:(branches||[]).find(b=>String(b.id)===String(inv.branch_id)
      || (!inv.branch_id && [b.branch_key,b.key].includes(inv.branch)))||null,
    payments:evidence?.payments||[],
    auditEvents:evidence?.auditEvents||[],
  });
  const invoiceWithImages = (inv,evidence) => ({
    ...inv,
    items:(Array.isArray(inv.items)?inv.items:[]).map(item=>({
      ...item,image_data:evidence?.imageByProductId?.[item.product_id]||item.image_data,
    })),
  });
  const openInvoicePreview = (inv) => {
    setPreviewInvoice(inv);
    void loadInvoicePdfEvidence(inv);
  };
  const downloadPDF = async inv => {
    try{
      setPdfError('');
      const evidence=await loadInvoicePdfEvidence(inv);
      downloadPurchaseInvoicePDF(invoiceWithImages(inv,evidence),purchasePdfOptions(inv,evidence));
    }catch(error){setPdfError(error.message||'Unable to generate purchase invoice PDF.');}
  };
  const sharePDF = async inv => {
    try{
      setPdfError('');setShareFallback(null);
      // Do not await network requests here: Safari's native document sharing
      // must execute while a user activation is available.
      const evidence=invoicePdfEvidence.current.get(inv.id);
      const result=await sharePurchaseInvoicePDF(
        invoiceWithImages(inv,evidence),purchasePdfOptions(inv,evidence));
      if(result.downloaded)setShareFallback(result);
    }catch(error){setPdfError(error.message||'Unable to share purchase invoice PDF.');}
  };

  const invalidatePurchaseQueries = () => {
    qc.invalidateQueries({ queryKey: ['supplier_invoices'] });
    qc.invalidateQueries({ queryKey: ['supplier_invoices_dash'] });
    qc.invalidateQueries({ queryKey: ['supplier_payments'] });
    qc.invalidateQueries({ queryKey: ['inventory'] });
    qc.invalidateQueries({ queryKey: ['debt_records'] });
    qc.invalidateQueries({ queryKey: ['purchases'] });
    qc.invalidateQueries({ queryKey: ['dashboard_metrics'] });
    qc.invalidateQueries({ queryKey: ['reports'] });
    qc.invalidateQueries({ queryKey: ['procurement_kpis'] });
  };

  // ── Delete mutation ────────────────────────────────────────────────────
  const deleteMut = useMutation({
    mutationFn: async (/** @type {{id: string}} */ inv) => deletePurchaseInvoiceWithRollback(inv.id),
    onSuccess: () => {
      invalidatePurchaseQueries();
      setDeleting(null);
    },
  });

  const bulkDeleteMut = useMutation({
    mutationFn: async (/** @type {string[]} */ ids) => {
      for (const id of ids) {
        await deletePurchaseInvoiceWithRollback(id);
      }
    },
    onSuccess: () => {
      invalidatePurchaseQueries();
      setBulkDeletingIds(null);
    },
  });

  // ── Filtered invoices ──────────────────────────────────────────────────
  const filtered = useMemo(() => {
    return invoices.filter(inv => {
      const statusMatch = filterStatus === 'all' || (filterStatus === 'outstanding' ? isOpenSupplierPayable(inv) :
        filterStatus === 'review' ? supplierPaymentReview(inv) : inv.status === filterStatus);
      const searchMatch = !searchQuery ||
        (inv.supplier_name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (inv.invoice_number || '').toLowerCase().includes(searchQuery.toLowerCase());
      return statusMatch && searchMatch;
    });
  }, [invoices, filterStatus, searchQuery]);

  // ── Summary stats ──────────────────────────────────────────────────────
  const totalOutstanding = invoices.reduce((sum, invoice) => sum + supplierOutstandingAmount(invoice), 0);
  const supplierOverpaymentToReview = totalUnallocatedSupplierOverpayments(invoices);

  const overdueCount = invoices.filter(i => getOverdueInfo(i).isOverdue).length;
  const pendingApprovalCount = invoices.filter(i => i.approval_status === 'pending').length;

  const handleSuccess = () => {
    // PurchaseInvoiceForm owns the post-save invalidations for both single
    // invoices and supplier batches. Avoid cancelling/restarting those reads.
    setShowForm(false);
    setEditing(null);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Purchases"
        subtitle="Enterprise procurement & accounts payable"
        icon={<Receipt className="w-5 h-5" />}
        action={
          <Button size="sm" onClick={() => { setEditing(null); setShowForm(true); }} className="gap-1.5">
            <Plus className="w-4 h-4" /> New Invoice
          </Button>
        }
      />

      {/* Quick links */}
      <div className="flex gap-2">
        <Link to="/procurement-dashboard" className="flex-1">
          <Button variant="outline" size="sm" className="w-full gap-1.5 text-xs h-8">
            <BarChart3 className="w-3.5 h-3.5" /> Dashboard
          </Button>
        </Link>
        <Link to="/supplier-ledger" className="flex-1">
          <Button variant="outline" size="sm" className="w-full gap-1.5 text-xs h-8">
            <BookOpen className="w-3.5 h-3.5" /> Ledger
          </Button>
        </Link>
      </div>

      {/* Alert banners */}
      {overdueCount > 0 && (
        <Card className="p-2.5 bg-red-50 dark:bg-red-950 border-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
          <span className="text-xs text-red-700 font-medium">{overdueCount} overdue invoice{overdueCount !== 1 ? 's' : ''}</span>
          <Button size="sm" variant="ghost" className="ms-auto h-6 text-xs text-red-700" onClick={() => setFilterStatus('unpaid')}>View</Button>
        </Card>
      )}
      {pendingApprovalCount > 0 && isOwner && (
        <Card className="p-2.5 bg-yellow-50 dark:bg-yellow-950 border-yellow-200 flex items-center gap-2">
          <Clock className="w-4 h-4 text-yellow-600 flex-shrink-0" />
          <span className="text-xs text-yellow-700 font-medium">{pendingApprovalCount} invoice{pendingApprovalCount !== 1 ? 's' : ''} pending approval</span>
        </Card>
      )}

      {supplierOverpaymentToReview > 0 && (
        <Card className="p-3 border-amber-200 bg-amber-50/80 dark:bg-amber-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-amber-900 dark:text-amber-300">
              {lang === 'fa' ? 'اضافه‌پرداخت تأمین‌کنندگان — نیازمند تطبیق'
                : lang === 'ar' ? 'مدفوعات زائدة للموردين — تحتاج إلى تسوية'
                  : 'Supplier overpayments — reconciliation required'}
            </span>
            <span className="text-sm font-bold tabular-nums text-amber-900 dark:text-amber-300">
              {currency}{supplierOverpaymentToReview.toLocaleString(undefined, {minimumFractionDigits:2,maximumFractionDigits:2})}
            </span>
          </div>
        </Card>
      )}
      {/* Outstanding summary */}
      {totalOutstanding > 0 && (
        <Card className="p-3 bg-orange-50/50 dark:bg-orange-950/20 border-orange-200">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Total Outstanding Payables</span>
            <span className="text-base font-bold text-orange-600">{currency}{totalOutstanding.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
          </div>
        </Card>
      )}

      {/* Filters */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search supplier or invoice #..."
            className="h-9 pl-8"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <BranchSelect
            value={filterBranch}
            onChange={(branchKey) => setSelectedBranchId(
              branchKey === 'all' ? 'all' : branches.find((branch) => (branch.key || branch.branch_key) === branchKey)?.id || 'all'
            )}
            includeAll
          />
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger className="h-9">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map(s => (
                <SelectItem key={s} value={s}>{s === 'review' ? reviewLabel : s === 'all' ? 'All Status' : s === 'outstanding' ? (lang==='fa'?'فاکتورهای باقی‌مانده':lang==='ar'?'الفواتير غير المسددة':'Outstanding invoices') : s.charAt(0).toUpperCase() + s.slice(1)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {pdfError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{pdfError}</p>}
      {shareFallback && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-slate-800">
        <p>PDF downloaded. To send it on WhatsApp, open the chat and attach the downloaded PDF from Files.</p>
        <Button type="button" variant="outline" className="mt-2 gap-2" onClick={()=>window.open(shareFallback.whatsappUrl,'_blank','noopener')}>
          <Share2 className="h-4 w-4"/> Open WhatsApp message
        </Button>
      </div>}

      {/* Invoice count */}
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{filtered.length} invoice{filtered.length !== 1 ? 's' : ''}</span>
        {filterStatus !== 'all' || filterBranch !== 'all' || searchQuery ? (
          <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => { setSelectedBranchId('all'); setFilterStatus('all'); setSearchQuery(''); }}>
            Clear filters
          </Button>
        ) : null}
      </div>

      {invoicesError && (
        <div role="alert" className="rounded-xl border border-red-300 p-3 text-sm">
          {lang==='fa'?'خواندن فاکتورها ناموفق بود. پرداخت را بدون معلومات درست انجام ندهید.':lang==='ar'?'تعذّر تحميل الفواتير. لا تسجل دفعة من بيانات غير مكتملة.':'Invoices could not be loaded. Do not record payments from incomplete data.'}
          <Button type="button" variant="outline" className="ms-2" onClick={() => refetchInvoices()}>{lang==='fa'?'تلاش دوباره':lang==='ar'?'إعادة المحاولة':'Retry'}</Button>
        </div>
      )}
      {/* Invoice list */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : invoicesError ? null : (
        <PurchaseInvoiceList
          invoices={filtered}
          branches={branches}
          onEdit={(inv) => { setEditing(inv); setShowForm(true); }}
          onDelete={canDelete ? (inv) => setDeleting(inv) : null}
          onBulkDelete={canDelete ? (ids) => setBulkDeletingIds(ids) : null}
          onView={openInvoicePreview}
          onDownloadPDF={downloadPDF}
          onSharePDF={sharePDF}
          onPayInvoice={can?.createPurchases ? invoice => setPayingInvoice(invoice) : undefined}
          receiptByInvoice={receiptByInvoice}
          deliveryReceiptsLoading={canConfirmGoodsReceipt&&(deliveryReceiptsLoading||deliveryReceiptsError)}
          onConfirmDelivery={canConfirmGoodsReceipt&&!deliveryReceiptsError ? inv=>setReceivingInvoice(inv) : undefined}
        />
      )}

      {canConfirmGoodsReceipt&&deliveryReceiptsError&&<div role="alert"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        <span>{lang==='ar'?'تعذر التحقق من إثبات استلام المنتجات. أعد المحاولة قبل التأكيد.':lang==='fa'?'بررسی رسیدهای دریافت کالا ناموفق بود. قبل از تأیید دوباره تلاش کنید.':'Could not verify existing goods receipts. Retry before confirming delivery.'}</span>
        <Button type="button" size="sm" variant="outline" onClick={()=>refetchDeliveryReceipts()}>{lang==='ar'?'إعادة المحاولة':lang==='fa'?'تلاش دوباره':'Retry'}</Button>
      </div>}
      <Dialog open={Boolean(receivingInvoice)} onOpenChange={open=>{if(!open)setReceivingInvoice(null);}}>
       <DialogContent className="max-h-[92dvh] max-w-xl overflow-y-auto rounded-2xl p-4 sm:p-6">
        <DialogHeader><DialogTitle>{lang==='ar'?'تأكيد استلام المنتجات':lang==='fa'?'تأیید دریافت محصولات':'Confirm products received'}</DialogTitle></DialogHeader>
        {receivingInvoice&&<OwnerPurchaseGoodsReceipt key={receivingInvoice.id}
          invoice={receivingInvoice} lang={lang} onClose={()=>setReceivingInvoice(null)}
          onSaved={()=>{
           qc.invalidateQueries({queryKey:['supplier-invoice-delivery-receipts']});
           qc.invalidateQueries({queryKey:['supplier-invoices-portal']});
           setReceivingInvoice(null);
          }}/>}
       </DialogContent>
      </Dialog>
      {/* One canonical, idempotent supplier payment RPC for both Owner and Supplier workspace. */}
      <Dialog open={Boolean(payingInvoice)} onOpenChange={open=>{if(!open)setPayingInvoice(null);}}>
        <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>{lang==='fa'?'پرداخت فاکتور تأمین‌کننده':lang==='ar'?'سداد فاتورة المورد':'Supplier invoice payment'}</DialogTitle>
          </DialogHeader>
          {payingInvoice && <SupplierWorkspacePayment key={payingInvoice.id} invoice={payingInvoice}
            onSaved={() => {
              invalidatePurchaseQueries();
              qc.invalidateQueries({ queryKey: ['supplier-ledger'] });
              qc.invalidateQueries({ queryKey: ['supplier_invoices', activeRestaurant?.id] });
              setPayingInvoice(null);
            }}
            onClose={() => setPayingInvoice(null)}/>}
        </DialogContent>
      </Dialog>
      {/* Read-only saved invoice, with download or share PDF actions. */}
      <Dialog open={!!previewInvoice} onOpenChange={open=>{if(!open)setPreviewInvoice(null);}}>
        <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>BizCTRL · Purchase Invoice</DialogTitle>
          </DialogHeader>
          {previewInvoice && <div className="space-y-3 text-sm">
            <div className="rounded-xl bg-blue-50 p-3">
              <p className="font-black text-blue-900">{previewInvoice.invoice_number || 'Invoice reference not recorded'}</p>
              <p className="mt-1 text-slate-700">{previewInvoice.supplier_name || 'Supplier not recorded'}</p>
              <p className="text-xs text-slate-500">{previewInvoice.date} · {previewInvoice.status}</p>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y rounded-xl border">
              {(Array.isArray(previewInvoice.items)?previewInvoice.items:[]).map((item,i)=>
                <div className="flex justify-between gap-3 p-3" key={i}>
                  <span className="min-w-0 flex-1 break-words">{item.product_name || item.name || 'Item'} · {item.quantity} × {item.unit_cost}</span>
                  <span className="shrink-0 font-semibold">{currency} {Number(item.line_total||0).toFixed(2)}</span>
                </div>)}
            </div>
            <div className="flex justify-between rounded-xl bg-slate-50 p-3 font-black">
              <span>Total</span><span>{previewInvoice.currency || currency} {Number(previewInvoice.total_amount||0).toFixed(2)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="gap-2" onClick={()=>downloadPDF(previewInvoice)}><Download className="h-4 w-4"/> PDF</Button>
              <Button type="button" className="gap-2 bg-emerald-600 hover:bg-emerald-700" onClick={()=>sharePDF(previewInvoice)}><Share2 className="h-4 w-4"/> WhatsApp PDF</Button>
            </div>
          </div>}
        </DialogContent>
      </Dialog>
      {/* Create/Edit Dialog */}
      <Dialog open={showForm} onOpenChange={open => { if (!open) { setShowForm(false); setEditing(null); } }}>
        <DialogContent className="h-[100dvh] w-screen max-w-none gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-[94vh] sm:max-w-3xl sm:rounded-2xl [&>button]:hidden">
          <DialogHeader className="sr-only">
            <DialogTitle>{editing ? 'Edit Purchase Invoice' : 'New Purchase Invoice'}</DialogTitle>
          </DialogHeader>
          <PurchaseInvoiceForm
            invoice={editing}
            onSuccess={handleSuccess}
            onCancel={() => { setShowForm(false); setEditing(null); }}
          />
        </DialogContent>
      </Dialog>

      {/* Single Delete Confirmation */}
      <AlertDialog open={!!deleting} onOpenChange={open => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Invoice?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete invoice {deleting?.invoice_number || deleting?.id?.slice(0, 8)} from {deleting?.supplier_name}, roll back inventory, and remove all related payment records. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              onClick={() => deleteMut.mutate(deleting)}
            >
              {deleteMut.isPending ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Delete Confirmation */}
      <AlertDialog open={!!bulkDeletingIds} onOpenChange={open => { if (!open) setBulkDeletingIds(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {bulkDeletingIds?.length} Invoice{bulkDeletingIds?.length !== 1 ? 's' : ''}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {bulkDeletingIds?.length} invoice{bulkDeletingIds?.length !== 1 ? 's' : ''}, roll back inventory, and remove all related payment records. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              onClick={() => bulkDeleteMut.mutate(bulkDeletingIds)}
            >
              {bulkDeleteMut.isPending ? 'Deleting...' : 'Delete All'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
