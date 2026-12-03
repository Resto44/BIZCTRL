// Presentation-only registry: does not grant access or change financial calculations.
const metric = (id, en, fa, ar, get, format='money') => ({id, labels:{en,fa,ar},get,format});
const money = (key) => ({snapshot})=>snapshot?.[key];
export const PDF_REPORT_FIELDS = [
 metric('sales','Total sales','مجموع فروش','إجمالي المبيعات',money('sales')),
 metric('cash','Cash sales','فروش نقدی','المبيعات النقدية',money('cash')),
 metric('network','Card / network sales','فروش شبکه','مبيعات الشبكة',money('network')),
 metric('credit','Credit sales','فروش قرضه','المبيعات الآجلة',money('credit')),
 metric('other','Other sales sources','سایر منابع فروش','مصادر المبيعات الأخرى',money('other')),
 metric('purchases','Approved purchases','خرید تأییدشده','المشتريات المعتمدة',money('purchases')),
 metric('fixed','Allocated fixed costs','سهم مصارف ثابت','التكاليف الثابتة الموزعة',money('fixedDeduction')),
 metric('variable','Variable expenses','مصارف متغیر','المصروفات المتغيرة',money('variableExpenses')),
 metric('expenses','Total expenses','مجموع مصارف','إجمالي المصروفات',money('totalExpenses')),
 metric('totalCost','Purchases + expenses','خرید و مصارف','المشتريات والمصروفات',({snapshot:s})=>s?.purchases==null||s?.totalExpenses==null?null:s.purchases+s.totalExpenses),
 metric('gross','Sales less purchases*','فروش منهای خرید*','المبيعات ناقص المشتريات*',money('grossProfit')),
 metric('operating','Estimated operating result*','نتیجه عملیاتی تخمینی*','النتيجة التشغيلية التقديرية*',money('netProfit')),
 metric('margin','Estimated operating margin*','حاشیه عملیاتی تخمینی*','الهامش التشغيلي التقديري*',money('netMargin'),'percent'),
 metric('closingCount','Finalized closings','کلوزینگ نهایی','الإقفالات النهائية',money('finalizedClosings'),'number'),
 metric('averageSales','Average daily sales','میانگین فروش روزانه','متوسط المبيعات اليومية',money('averageDailySales')),
 metric('priorSales','Prior period sales','فروش دوره قبلی','مبيعات الفترة السابقة',({previousSnapshot:s})=>s?.sales),
 metric('growth','Sales growth','رشد فروش','نمو المبيعات',({growth})=>growth,'percent'),
 metric('receipts','Recorded network receipts','دریافت ثبت‌شده شبکه','تحصيل الشبكة المسجل',({fullAnalytics:a})=>a?.network?.available?a.network.received:null),
 metric('receiptsDifference','Network flow difference (not bank balance)','اختلاف جریان شبکه (نه مانده بانک)','فرق تدفق الشبكة (ليس رصيد البنك)',({fullAnalytics:a})=>a?.network?.available?a.network.difference:null),
 metric('receivables','Current receivables','مطالبات فعلی','المستحقات الحالية',({operationsReport:r})=>r?.hasDebtData?r.debts?.receivables:null),
 metric('payables','Current payables','بدهی فعلی','الالتزامات الحالية',({operationsReport:r})=>r?.hasDebtData?r.debts?.payables:null),
 metric('lowStock','Low stock now','کمبود فعلی انبار','مخزون منخفض حالياً',({operationsReport:r})=>r?.hasInventoryData?r.lowStock?.length:null,'number'),
 metric('outOfStock','Out of stock now','کالاهای تمام‌شده','نفاد المخزون حالياً',({operationsReport:r})=>r?.hasInventoryData?r.noStock:null,'number'),
 metric('waste','Recorded waste cost','هزینه ضایعات ثبت‌شده','تكلفة الهدر المسجلة',({operationsReport:r})=>r?.hasWasteData&&r?.wasteCostComplete?r.wasteCost:null),
];
const ids=new Set(PDF_REPORT_FIELDS.map(f=>f.id));
export function normalizePdfFields(selection) {
 if(!Array.isArray(selection)) return PDF_REPORT_FIELDS.map(f=>f.id);
 return [...new Set(selection.filter(id=>ids.has(id)))];
}
export function selectPdfRows(data,selection,{lang='en',hideUnavailable=false}={}) {
 const allowed=new Set(normalizePdfFields(selection));
 return PDF_REPORT_FIELDS.filter(f=>allowed.has(f.id)).flatMap(f=>{
  const raw=f.get(data);
  const value=typeof raw==='number'&&Number.isFinite(raw)?raw:null;
  if(hideUnavailable&&value===null)return [];
  return [{id:f.id,label:f.labels[lang]||f.labels.en,value,format:f.format}];
 });
}
export const estimateFields = new Set(['gross','operating','margin']);
