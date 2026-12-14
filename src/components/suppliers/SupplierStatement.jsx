import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {supabase} from '@/api/supabaseClient';
import {useTenant} from '@/lib/TenantContext';
import {fetchSupplierLedger} from '@/lib/supplierLedgerData';
import {buildSupplierLedger} from '@/lib/supplierLedger';
import PortalDataState from '@/components/shared/PortalDataState';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { FileText, Download, Loader2, CheckCircle, AlertTriangle, Clock } from 'lucide-react';
import { format } from 'date-fns';
import { useLanguage } from '@/lib/LanguageContext';
import { drawLocalizedPdfText, prepareLocalizedPdf, safePdfFilename } from '@/lib/pdfLocalization';
import { drawBizCTRLReportIcon, drawERPReportBrand,loadERPReportIcon } from '@/lib/erpPdfBrand';

function getStatusColor(status) {
  if (status === 'paid') return 'bg-green-100 text-green-700';
  if (status === 'partial') return 'bg-amber-100 text-amber-700';
  return 'bg-red-100 text-red-700';
}

function getStatusIcon(status) {
  if (status === 'paid') return <CheckCircle className="w-3 h-3" />;
  if (status === 'partial') return <Clock className="w-3 h-3" />;
  return <AlertTriangle className="w-3 h-3" />;
}

export default function SupplierStatement({ supplier }) {
  const { currency, t, lang, dir, translateLiteral, translateLabel } = useLanguage();
  const [generating, setGenerating] = useState(false);

  const {activeRestaurant, activeRestaurantId, isBranchScoped, isManager, managerBranchObject} = useTenant();
  const restaurantId = activeRestaurantId || activeRestaurant?.id;
  const restricted = isBranchScoped || isManager;
  const [selectedCurrency,setSelectedCurrency] = useState('');
  const query = useQuery({
    queryKey: ['supplier-ledger',restaurantId,restricted,managerBranchObject?.id,managerBranchObject?.key],
    queryFn: () => fetchSupplierLedger(supabase,{restaurantId,branch:restricted?managerBranchObject:null}),
    enabled: Boolean(restaurantId && (!restricted || managerBranchObject?.id)),
  });
  const ledger = buildSupplierLedger({...query.data,supplierId:supplier.id,end:format(new Date(),'yyyy-MM-dd')});
  const group = ledger.groups.find(g=>g.currency===selectedCurrency) || ledger.groups.find(g=>g.currency===currency) || ledger.groups[0];
  const statementCurrency = group?.currency || currency;
  const invoices = (group?.invoices || []).map(row=>({...row,amount:row.total_amount,paid_amount:row.ledgerPaid,status:row.ledgerRemaining<=0?'paid':row.ledgerPaid>0?'partial':'unpaid'}));
  const history = group?.rows || [];
  const historyCopy = lang==='fa' ? {title:'گردش حساب',invoice:'فاکتور',payment:'پرداخت',reference:'مرجع',balance:'مانده',debit:'بدهکار',credit:'بستانکار'} : lang==='ar' ? {title:'حركة الحساب',invoice:'فاتورة',payment:'دفعة',reference:'المرجع',balance:'الرصيد',debit:'مدين',credit:'دائن'} : {title:'Transaction history',invoice:'Invoice',payment:'Payment',reference:'Reference',balance:'Balance',debit:'Debit',credit:'Credit'};
  const invoiceNumbers = new Map(invoices.map(row=>[row.id,row.invoice_number]));
  const historyRef = row => row.ref.invoice_number || invoiceNumbers.get(row.ref.invoice_id) || row.ref.invoice_id || row.ref.id;
  const totalInvoiced = group?.invoiced || 0;
  const totalPaid = group?.paid || 0;
  const totalOutstanding = group?.closing || 0;
  const overdueInvoices = group?.overdue || [];
  const isRTL = dir === 'rtl';
  const number = (value) => Number(value || 0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});

  const generatePDF = async () => {
    setGenerating(true);
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', putOnlyUsedFonts: true });
      const { rtl } = prepareLocalizedPdf(doc, { lang, dir });
      const iconData=await loadERPReportIcon();
      const pageW = doc.internal.pageSize.getWidth();
      const pageLeft = 15;
      const pageRight = pageW - pageLeft;
      const mainX = rtl ? pageRight : pageLeft;
      const draw = (value, x, y, options = {}) => drawLocalizedPdfText(doc, value, x, y, { rtl, ...options });
      const loc = (value) => translateLiteral(value);
      let y = 20;

      doc.setFillColor(30, 41, 59); doc.rect(0, 0, pageW, 40, 'F');
      drawBizCTRLReportIcon(doc,8,10,18,iconData);
      draw(loc('STATEMENT OF ACCOUNT'), pageW / 2, 18, { bold: true, size: 18, color: [255, 255, 255], align: 'center' });
      draw(`${t('supplier')}: ${supplier.name}`, pageW / 2, 27, { size: 10, color: [255, 255, 255], align: 'center' });
      draw(`${loc('Generated')}: ${format(new Date(), 'dd MMM yyyy')}`, pageW / 2, 34, { size: 9, color: [226, 232, 240], align: 'center' });
      y = 52;

      const contactEntries = [[loc('Phone'), supplier.phone], [t('email'), supplier.email], [loc('Contact'), supplier.contact_name]].filter(([, value]) => value);
      contactEntries.forEach(([label, value]) => { draw(`${label}: ${value}`, mainX, y, { size: 9, color: [100, 100, 100] }); y += 5; });
      y += 5;

      doc.setFillColor(248, 250, 252); doc.roundedRect(pageLeft, y, pageW - 30, 28, 3, 3, 'F');
      draw(loc('ACCOUNT SUMMARY'), mainX, y + 7, { bold: true, size: 10, color: [15, 23, 42] });
      const summary = [[loc('Total Invoiced'), `${number(totalInvoiced)} ${statementCurrency}`], [loc('Total Paid'), `${number(totalPaid)} ${statementCurrency}`], [loc('Outstanding Balance'), `${number(totalOutstanding)} ${statementCurrency}`]];
      summary.forEach(([label, value], index) => {
        const boxX = rtl ? pageRight - 5 - index * 60 : pageLeft + 5 + index * 60;
        draw(label, boxX, y + 14, { size: 8, color: [100, 116, 139] });
        draw(value, boxX, y + 22, { rtl: false, bold: true, size: 11, color: index === 2 && totalOutstanding > 0 ? [180, 0, 0] : [15, 23, 42], align: rtl ? 'right' : 'left' });
      });
      y += 36;

      const headers = [loc('Invoice #'), t('date'), t('due_date'), t('amount'), t('paid'), loc('Balance'), t('status')];
      const widths = [25, 23, 25, 20, 20, 22, 22];
      const tableWidth = widths.reduce((sum, width) => sum + width, 0);
      const drawTableHeader = () => {
        doc.setFillColor(51, 65, 85); doc.rect(pageLeft, y, tableWidth, 8, 'F');
        let x = rtl ? pageLeft + tableWidth : pageLeft;
        headers.forEach((header, index) => {
          const width = widths[index];
          if (rtl) x -= width;
          draw(header, rtl ? x + width - 2 : x + 2, y + 5.5, { bold: true, size: 8, color: [255, 255, 255], align: rtl ? 'right' : 'left' });
          if (!rtl) x += width;
        });
        y += 10;
      };
      drawTableHeader();

      invoices.forEach((invoice, index) => {
        if (y > 260) { doc.addPage(); y = 20; drawTableHeader(); }
        if (index % 2 === 0) doc.setFillColor(255, 255, 255); else doc.setFillColor(248, 250, 252); doc.rect(pageLeft, y - 1, tableWidth, 8, 'F');
        const remaining = (invoice.amount || 0) - (invoice.paid_amount || 0);
        const row = [(invoice.invoice_number || '—').slice(0, 10), invoice.date || '—', invoice.due_date || '—', number(invoice.amount), number(invoice.paid_amount), number(remaining), translateLabel(invoice.status, invoice.status || '—')];
        const overdue = invoice.isOverdue;
        let x = rtl ? pageLeft + tableWidth : pageLeft;
        row.forEach((value, column) => {
          const width = widths[column];
          if (rtl) x -= width;
          draw(value, rtl ? x + width - 2 : x + 2, y + 5, { size: 7.5, color: overdue ? [220, 38, 38] : [15, 23, 42], align: rtl ? 'right' : 'left', maxWidth: width - 3 });
          if (!rtl) x += width;
        });
        y += 8;
      });

      if (history.length) {
        doc.addPage(); y = 20;
        const historyWidths = [23,25,47,28,28,29];
        const historyHeaders = [t('date'),loc('Type'),historyCopy.reference,historyCopy.debit,historyCopy.credit,historyCopy.balance];
        const historyHeader = () => {
          draw(historyCopy.title, mainX, y, {bold:true,size:12}); y += 5;
          doc.setFillColor(51,65,85); doc.rect(pageLeft,y,180,8,'F');
          let x=rtl?pageRight:pageLeft;
          historyHeaders.forEach((value,i)=>{const w=historyWidths[i];if(rtl)x-=w;draw(value,rtl?x+w-2:x+2,y+5.5,{bold:true,size:8,color:[255,255,255],align:rtl?'right':'left',maxWidth:w-3});if(!rtl)x+=w;});
          y+=10;
        };
        historyHeader();
        history.forEach((row,index)=>{
          if(y>260){doc.addPage();y=20;historyHeader();}
          if (index % 2) doc.setFillColor(248,250,252); else doc.setFillColor(255,255,255);doc.rect(pageLeft,y-1,180,8,'F');
          const values=[row.date,row.type==='invoice'?historyCopy.invoice:historyCopy.payment,historyRef(row),number(row.debit),number(row.credit),number(row.balance)];
          let x=rtl?pageRight:pageLeft;
          values.forEach((value,i)=>{const w=historyWidths[i];if(rtl)x-=w;draw(value,rtl?x+w-2:x+2,y+5,{size:7.5,align:rtl?'right':'left',maxWidth:w-3,...(i>=3?{rtl:false}:{})});if(!rtl)x+=w;});y+=8;
        });
      }
      if(y>260){doc.addPage();y=20;}
      y += 8;
      draw(loc('This is a computer-generated statement. Please contact us for any discrepancies.'), pageW / 2, y, { size: 8, color: [100, 116, 139], align: 'center' });
      const count=doc.getNumberOfPages();
      for(let page=1;page<=count;page++){
        doc.setPage(page);
        if(page>1)drawBizCTRLReportIcon(doc,8,3,10,iconData);
        drawERPReportBrand(doc,{lang,showTop:false,iconData,pageLabel:page+' / '+count});
      }
      doc.save(safePdfFilename(`statement_${supplier.name.replace(/\s+/g, '_')}_${format(new Date(), 'yyyyMMdd')}`, lang));
    } finally {
      setGenerating(false);
    }
  };

  if (query.isLoading) return <PortalDataState loading/>;
  if (!restaurantId || (restricted && !managerBranchObject?.id)) return <PortalDataState missing/>;
  if (query.isError) return <PortalDataState onRetry={query.refetch}/>;
  return (
    <div className="space-y-4">
      <label className="block text-xs">{translateLiteral('Currency')}<select aria-label="Statement currency" className="ms-2 rounded border bg-background p-2" value={group?.currency || ''} onChange={e=>setSelectedCurrency(e.target.value)}>{ledger.groups.map(g=><option key={g.currency} value={g.currency}>{g.currency}</option>)}</select></label>
      {ledger.issues.length>0 && <p role="alert" className="rounded border border-amber-400 p-3 text-sm">{lang==='fa'?'سوابق نیاز به تطبیق دارند. جزئیات اختلاف‌ها را در بخش حساب همین صفحه بررسی کنید.':lang==='ar'?'السجلات تحتاج مطابقة. راجع قسم الحساب في هذه الصفحة للتفاصيل.':'Records need reconciliation. Review the account section on this page for details.'} ({ledger.issues.length})</p>}
      <div className="grid grid-cols-3 gap-2">
        <Card><CardContent className="p-3 text-center"><div className="text-lg font-bold">{number(totalInvoiced)}</div><div className="text-[10px] text-muted-foreground">{translateLiteral('Total Invoiced')}</div></CardContent></Card>
        <Card><CardContent className="p-3 text-center"><div className="text-lg font-bold text-green-600">{number(totalPaid)}</div><div className="text-[10px] text-muted-foreground">{translateLiteral('Total Paid')}</div></CardContent></Card>
        <Card className={totalOutstanding > 0 ? 'border-red-200' : ''}><CardContent className="p-3 text-center"><div className={`text-lg font-bold ${totalOutstanding > 0 ? 'text-red-600' : 'text-green-600'}`}>{number(totalOutstanding)}</div><div className="text-[10px] text-muted-foreground">{translateLiteral('Outstanding Balance')}</div></CardContent></Card>
      </div>

      {overdueInvoices.length > 0 && <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-red-500 shrink-0" /><p className="text-xs text-red-700 font-medium">{translateLiteral('{{count}} overdue invoice(s)', { count: overdueInvoices.length })}</p></div>}

      <Button className="w-full gap-2" onClick={generatePDF} disabled={generating || history.length === 0 || ledger.issues.length > 0}>
        {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
        {generating ? translateLiteral('Generating PDF...') : translateLiteral('Generate Statement PDF')}
      </Button>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{historyCopy.title} ({history.length})</h3>
        {history.map(row=><div key={row.id} className="rounded-lg border p-2 text-xs"><div className="flex flex-wrap justify-between gap-2"><strong>{row.type==='invoice'?historyCopy.invoice:historyCopy.payment} · {row.date}</strong><strong dir="ltr">{statementCurrency} {number(row.type==='invoice'?row.debit:-row.credit)}</strong></div><p className="break-all text-muted-foreground">{historyRef(row)}</p><p>{historyCopy.balance}: <span dir="ltr">{statementCurrency} {number(row.balance)}</span></p></div>)}
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{t('invoice')} ({invoices.length})</h3>
        {invoices.length === 0 ? <p className="text-sm text-muted-foreground text-center py-6">{translateLiteral('No invoices recorded')}</p> : invoices.map((invoice) => (
          <div key={invoice.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2.5">
            <div className="min-w-0"><div className="text-xs font-semibold flex items-center gap-1.5"><FileText className="w-3 h-3 text-muted-foreground" />{invoice.invoice_number || translateLiteral('No number')}</div><div className="text-[10px] text-muted-foreground">{invoice.date} {invoice.due_date && `· ${t('due_date')}: ${invoice.due_date}`}</div></div>
            <div className="text-right shrink-0"><div className="text-xs font-bold">{number(invoice.amount)} <span className="text-muted-foreground font-normal">{statementCurrency}</span></div><Badge className={`text-[9px] ${getStatusColor(invoice.status)}`}>{getStatusIcon(invoice.status)}<span className="mr-1">{translateLabel(invoice.status, invoice.status)}</span></Badge></div>
          </div>
        ))}
      </div>
    </div>
  );
}
