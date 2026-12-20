/**
 * PurchaseInvoiceList — Phase 7
 * Displays purchase invoices with overdue color coding,
 * status badges, and quick actions.
 */

import React, { useState, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/lib/LanguageContext';
import { treasuryBranchDisplayName } from '@/lib/treasuryBranchDisplay';
import { Pencil, Trash2, CheckCircle2, Clock, AlertCircle, Eye, FileDown, Share2, Square, CheckSquare } from 'lucide-react';
import { getOverdueInfo } from '@/lib/procurementEngine';
import { supplierReviewReason } from '@/lib/purchaseRecognition';
import { supplierOutstandingAmount, canPaySupplierInvoice } from '@/lib/supplierOpenPayables';
import { approveInvoice } from '@/lib/procurementEngine';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/AuthContext';
import { useRole, ROLES } from '@/lib/RoleContext';
import { approvedPurchaseForDelivery } from '@/lib/supplierInvoiceGoodsReceipt';

const STATUS_CONFIG = {
  draft:     { label: 'Draft',    cls: 'bg-gray-100 text-gray-700 border-gray-200', Icon: Clock },
  pending:   { label: 'Pending',  cls: 'bg-yellow-100 text-yellow-700 border-yellow-200', Icon: Clock },
  approved:  { label: 'Approved', cls: 'bg-blue-100 text-blue-700 border-blue-200', Icon: CheckCircle2 },
  paid:      { label: 'Paid',     cls: 'bg-emerald-100 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
  partial:   { label: 'Partial',  cls: 'bg-orange-100 text-orange-700 border-orange-200', Icon: Clock },
  unpaid:    { label: 'Unpaid',   cls: 'bg-red-100 text-red-700 border-red-200', Icon: AlertCircle },
  cancelled: { label: 'Cancelled',cls: 'bg-gray-100 text-gray-500 border-gray-200', Icon: AlertCircle },
};

const OVERDUE_COLORS = {
  yellow: 'border-l-4 border-l-yellow-400 bg-yellow-50/30',
  orange: 'border-l-4 border-l-orange-400 bg-orange-50/30',
  red:    'border-l-4 border-l-red-500 bg-red-50/30',
};

const reviewReasons = {
  en: {overpaid:'Payment exceeds invoice total', short:'Marked paid with a lower recorded payment', partial:'Partial status conflicts with payment', invalid:'Check invoice and payment amounts'},
  ar: {overpaid:'المدفوع يتجاوز قيمة الفاتورة', short:'الفاتورة مسددة لكن المدفوع أقل من قيمتها', partial:'السداد الجزئي لا يطابق المبلغ المدفوع', invalid:'راجع قيمة الفاتورة والدفعة'},
  fa: {overpaid:'پرداخت بیشتر از مبلغ فاکتور است', short:'وضعیت پرداخت کامل است اما مبلغ ثبت‌شده کمتر است', partial:'وضعیت پرداخت جزئی با مبلغ سازگار نیست', invalid:'مبلغ فاکتور و پرداخت را بررسی کنید'},
};

const isMutableDraft = (invoice) =>
  invoice?.status === 'draft' && !['approved', 'auto_approved'].includes(invoice?.approval_status);

export default function PurchaseInvoiceList({ invoices = [], branches = [], onEdit, onDelete, onBulkDelete, onView, onDownloadPDF, onSharePDF, onPayInvoice, onConfirmDelivery, receiptByInvoice=new Map(), deliveryReceiptsLoading=false }) {
  const { currency,lang } = useLanguage();
  const labels=({
    en:{pdf:'Download purchase PDF',share:'Share purchase PDF on WhatsApp'},
    ar:{pdf:'تحميل فاتورة المشتريات PDF',share:'مشاركة فاتورة المشتريات عبر واتساب'},
    fa:{pdf:'دریافت PDF فاکتور خرید',share:'اشتراک PDF فاکتور خرید در واتس‌اپ'},
  })[lang] || {pdf:'Download purchase PDF',share:'Share purchase PDF on WhatsApp'};
  const { user } = useAuth();
  const { role } = useRole();
  const qc = useQueryClient();
  const isOwner = role === ROLES.OWNER;
  const canDelete = role === ROLES.OWNER || role === ROLES.MANAGER || role === ROLES.GENERAL_MANAGER;
  const [selectedIds, setSelectedIds] = useState(new Set());
  const mutableDrafts = invoices.filter(isMutableDraft);

  const toggleSelect = useCallback((id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (selectedIds.size === mutableDrafts.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(mutableDrafts.map((invoice) => invoice.id)));
    }
  }, [selectedIds.size, mutableDrafts]);

  const handleApprove = async (invoice) => {
    try {
      await approveInvoice(invoice.id, user?.email);
      qc.invalidateQueries({ queryKey: ['supplier_invoices'] });
      qc.invalidateQueries({ queryKey: ['inventory'] });
      qc.invalidateQueries({ queryKey: ['debt_records'] });
    } catch (err) {
      console.error('Approval error:', err);
    }
  };

  if (invoices.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-40" />
        <p className="text-sm">No invoices found</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Only unapproved drafts may be removed. Finalized invoices require the canonical correction workflow. */}
      {canDelete && onBulkDelete && mutableDrafts.length > 0 && (
        <div className="flex items-center gap-2 py-1">
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={toggleSelectAll}
          >
            {selectedIds.size === mutableDrafts.length
              ? <CheckSquare className="w-4 h-4 text-primary" />
              : <Square className="w-4 h-4" />}
            {selectedIds.size === mutableDrafts.length ? 'Deselect All Drafts' : 'Select All Drafts'}
          </button>
          {selectedIds.size > 0 && (
            <button
              type="button"
              className="flex items-center gap-1.5 text-xs text-destructive hover:text-destructive/80 ml-auto"
              onClick={() => { onBulkDelete(Array.from(selectedIds)); setSelectedIds(new Set()); }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Drafts ({selectedIds.size})
            </button>
          )}
        </div>
      )}
      {invoices.map(inv => {
        const { isOverdue, daysOverdue, color } = getOverdueInfo(inv);
        const statusCfg = STATUS_CONFIG[inv.status] || STATUS_CONFIG.draft;
        const StatusIcon = statusCfg.Icon;
        const remaining = supplierOutstandingAmount(inv);
        const reason = supplierReviewReason(inv);
        const money = amount => amount == null || String(amount).trim() === '' || !Number.isFinite(Number(amount))
          ? '—' : (inv.currency || currency || '') + ' ' + Number(amount).toLocaleString(undefined, {minimumFractionDigits:2,maximumFractionDigits:2});
        const deliveryReceipt=receiptByInvoice.get(String(inv.id));
        const branchDisplayName = treasuryBranchDisplayName(inv, branches, lang);

        return (
          <Card key={inv.id} className={`p-3 ${isOverdue ? OVERDUE_COLORS[color] : ''} ${selectedIds.has(inv.id) ? 'ring-2 ring-primary/50' : ''}`}>

            <div className="flex items-start gap-3">
              {canDelete && isMutableDraft(inv) && (
                <button type="button" onClick={() => toggleSelect(inv.id)} className="text-muted-foreground hover:text-primary mt-0.5 flex-shrink-0">
                  {selectedIds.has(inv.id) ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4" />}
                </button>
              )}
              <div className="flex-1 min-w-0">
                {/* Top row */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold truncate">{inv.supplier_name || 'Unknown Supplier'}</span>
                  <Badge className={`text-[10px] border ${statusCfg.cls} flex items-center gap-1`}>
                    <StatusIcon className="w-2.5 h-2.5" />
                    {statusCfg.label}
                  </Badge>
                  {inv.approval_status === 'pending' && isOwner && (
                    <Badge className="text-[10px] bg-yellow-100 text-yellow-700 border border-yellow-200">
                      Needs Approval
                    </Badge>
                  )}
                  {deliveryReceipt&&<Badge data-testid="supplier-invoice-goods-received-badge"
                     className="border border-emerald-200 bg-emerald-50 text-[10px] text-emerald-800">
                     <CheckCircle2 className="me-1 size-3"/>
                     {lang==='ar'?'تم استلام المنتجات':lang==='fa'?'محصولات دریافت شد':'Products received'}
                   </Badge>}
                  {isOverdue && (
                    <Badge className={`text-[10px] ${color === 'red' ? 'bg-red-100 text-red-700 border-red-200' : color === 'orange' ? 'bg-orange-100 text-orange-700 border-orange-200' : 'bg-yellow-100 text-yellow-700 border-yellow-200'} border`}>
                      {daysOverdue}d overdue
                    </Badge>
                  )}
                </div>

                {/* Invoice details */}
                <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
                  {inv.invoice_number && <span>#{inv.invoice_number}</span>}
                  <span>{inv.date}</span>
                  {branchDisplayName && <span dir="auto" className="max-w-full break-words bg-secondary px-1.5 py-0.5 rounded">{branchDisplayName}</span>}
                  {inv.due_date && <span>Due: {inv.due_date}</span>}
                </div>

                {reason && <p className="mt-1 break-words text-xs font-semibold text-amber-800 dark:text-amber-300" data-testid="invoice-review-reason">
                  {(reviewReasons[lang] || reviewReasons.en)[reason]}
                </p>}
                {/* Amounts */}
                <div className="flex items-center gap-3 mt-1.5 text-xs flex-wrap">
                  <span className="font-semibold text-sm">{money(inv.total_amount)}</span>
                  {(reason || inv.paid_amount > 0) && (
                    <span className="text-emerald-600">{lang==='ar'?'المدفوع':lang==='fa'?'پرداخت‌شده':'Paid'} {money(inv.paid_amount ?? inv.amount_paid)}</span>
                  )}
                  {remaining > 0 && (
                    <span className="text-red-600 font-medium">{lang==='ar'?'المتبقي':lang==='fa'?'باقی‌مانده':'Remaining'} {money(remaining)}</span>
                  )}
                </div>

                {/* Items count */}
                {inv.items?.length > 0 && (
                  <div className="text-[10px] text-muted-foreground mt-1">
                    {inv.items.length} item{inv.items.length !== 1 ? 's' : ''}
                    {inv.items.slice(0, 2).map((item, i) => (
                      <span key={i}> · {item.product_name || 'Item'}</span>
                    ))}
                    {inv.items.length > 2 && <span> · +{inv.items.length - 2} more</span>}
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-col gap-1 flex-shrink-0">
                {onView && (
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onView(inv)}>
                    <Eye className="w-3.5 h-3.5" />
                  </Button>
                )}
                {onDownloadPDF && (
                  <Button type="button" variant="ghost" size="icon" title={labels.pdf} aria-label={labels.pdf}
                    className="h-8 w-8 text-blue-600" onClick={() => onDownloadPDF(inv)}>
                    <FileDown className="h-4 w-4"/>
                  </Button>
                )}
                {onSharePDF && (
                  <Button type="button" variant="ghost" size="icon" title={labels.share} aria-label={labels.share}
                    className="h-8 w-8 text-emerald-600" onClick={() => onSharePDF(inv)}>
                    <Share2 className="h-4 w-4"/>
                  </Button>
                )}
                {onPayInvoice && remaining > 0 && (
                  <Button type="button" size="sm" className="h-9 whitespace-nowrap"
                    disabled={!canPaySupplierInvoice(inv)}
                    title={!canPaySupplierInvoice(inv) ? 'Approval and linked supplier/branch are required' : undefined}
                    onClick={() => onPayInvoice(inv)}
                    data-testid="purchase-invoice-pay">
                    {lang==='fa'?'پرداخت':lang==='ar'?'دفع':'Pay'}
                  </Button>
                )}
                {onEdit && isMutableDraft(inv) && (
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onEdit(inv)}>
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                )}
                {isOwner && inv.approval_status === 'pending' && (
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-emerald-600" onClick={() => handleApprove(inv)} title="Approve Invoice">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </Button>
                )}
                {onDelete && canDelete && isMutableDraft(inv) && (
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => onDelete(inv)} title="Delete Draft Invoice">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </div>
            {onConfirmDelivery && !deliveryReceipt && approvedPurchaseForDelivery(inv) && (
              <div className="mt-3 border-t pt-3">
                <Button type="button" variant="outline" data-testid="owner-confirm-purchase-delivery"
                  disabled={deliveryReceiptsLoading}
                  className="min-h-11 w-full gap-2 border-emerald-300 bg-emerald-50 font-bold text-emerald-800 hover:bg-emerald-100 sm:w-auto"
                  onClick={()=>onConfirmDelivery(inv)}>
                  <CheckCircle2 className="size-4"/>
                  {lang==='ar'?'تأكيد استلام المنتجات':lang==='fa'?'تأیید دریافت کالا':'Confirm goods received'}
                </Button>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
