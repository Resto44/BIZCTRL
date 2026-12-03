import {drawLocalizedPdfText} from './pdfLocalization';
import {drawERPReportBrand} from './erpPdfBrand';
import {selectPdfRows,estimateFields} from './pdfReportFields';

// Separate, flowing layout; never render hidden values into the document.
// The original executive report remains untouched for existing callers.
export function drawCustomSalesPdf(doc,{snapshot,previousSnapshot,growth,operationsReport,fullAnalytics,
 selection,hideUnavailable=false,range,businessName,branchLabel,currency='SAR',lang='en',iconData}){
 const rtl=lang==='ar'||lang==='fa';
 const tr=(en,fa,ar)=>lang==='fa'?fa:lang==='ar'?ar:en;
 const rows=selectPdfRows({snapshot,previousSnapshot,growth,operationsReport,fullAnalytics},selection,{lang,hideUnavailable});
 if(!rows.length)throw new Error(tr('Select at least one available PDF field.','حداقل یک فیلد موجود را انتخاب کنید.','اختر حقلاً متاحاً واحداً على الأقل.'));
 const title=tr('Custom financial report','گزارش مالی سفارشی','تقرير مالي مخصص');
 const perPage=16,total=Math.ceil(rows.length/perPage);
 const T=(value,x,y,w,size=10,bold=false,color=[15,32,60])=>drawLocalizedPdfText(doc,String(value),rtl?x+w:x,y,{rtl,align:rtl?'right':'left',fit:true,maxWidth:w,size,bold,color});
 const format=r=>r.value===null?'—':r.value.toLocaleString('en-US',{maximumFractionDigits:2,minimumFractionDigits:r.format==='money'?2:0})+(r.format==='money'?' '+currency:r.format==='percent'?'%':'');
 for(let page=0;page<total;page++){
  if(page)doc.addPage();
  const pageRows=rows.slice(page*perPage,(page+1)*perPage);
  drawERPReportBrand(doc,{lang,title,business:businessName,branch:branchLabel,period:range.from+' / '+range.to,iconData,pageLabel:(page+1)+' / '+total});
  T(tr('Currency','واحد پول','العملة')+': '+currency,9,31,192,9,false,[92,110,136]);
  pageRows.forEach((row,i)=>{
   const col=rtl?1-i%2:i%2,x=8+col*98,y=36+Math.floor(i/2)*27;
   doc.setFillColor(247,250,255);doc.setDrawColor(220,230,244);
   doc.roundedRect(x,y,96,24,2,2,'FD');
   T(row.label,x+3,y+7,90,9,true);
   T(format(row),x+3,y+18,90,15,true,[34,98,232]);
  });
  let y=39+Math.ceil(pageRows.length/2)*27;
  if(pageRows.some(r=>estimateFields.has(r.id))){
   T(tr('* Purchase-basis estimate; not inventory COGS or audited profit.','* تخمین بر مبنای خرید؛ نه بهای واقعی کالای فروخته‌شده یا سود حسابرسی‌شده.','* تقدير على أساس المشتريات، وليس تكلفة البضاعة المباعة أو ربحاً مدققاً.'),9,y,192,8,false,[92,110,136]);y+=6;
  }
  if(pageRows.some(r=>r.id==='receiptsDifference')){
   T(tr('Network flow difference is not a verified bank balance.','اختلاف جریان شبکه مانده تأییدشده بانک نیست.','فرق تدفق الشبكة ليس رصيد بنك مؤكداً.'),9,y,192,8,false,[92,110,136]);y+=6;
  }
  if(pageRows.some(r=>['cash','network','credit','other'].includes(r.id))){
   T(tr('Payment channels are included in total sales, not additional revenue.','روش‌های پرداخت شامل مجموع فروش است، نه درآمد اضافه.','قنوات الدفع ضمن إجمالي المبيعات وليست إيراداً إضافياً.'),9,y,192,8,false,[92,110,136]);y+=6;
  }
  T(tr('Selected fields only; missing values: —','فقط فیلدهای انتخابی؛ اطلاعات ناموجود: —','الحقول المختارة فقط؛ القيم غير المتاحة: —'),9,y,192,8,false,[92,110,136]);
 }
}
