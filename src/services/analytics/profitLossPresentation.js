// Presentation only: the current Retail P&L uses net purchases as a proxy
// for inventory COGS. It doesn't reconcile Retail POS to finalized closing.
const ESTIMATE_NOTE = [
  'Purchase-based estimate only. This report uses net purchases instead of verified inventory COGS. Retail POS receipts and refunds are not reconciled to daily closing here.',
  'تقدير قائم على المشتريات فقط. يستخدم هذا التقرير صافي المشتريات بدلاً من تكلفة البضاعة المباعة المثبتة من المخزون. لم تتم مطابقة مبيعات ومرتجعات نقاط البيع مع الإقفال اليومي هنا.',
  'فقط برآورد بر پایهٔ خرید است. این گزارش به‌جای بهای تمام‌شدهٔ تأییدشده از دفتر موجودی، از خالص خرید استفاده می‌کند. فروش و مرجوعی صندوق ریتیل در این گزارش با بستن فروش روزانه تطبیق نشده‌اند.',
];

const LABELS = {
  'Profit & Loss': ['Profit & Loss (Estimate)', 'الأرباح والخسائر (تقدير)', 'سود و زیان (برآورد)'],
  'Profit': ['Estimated Profit', 'الربح التقديري', 'سود برآوردی'],
  'COGS': ['Purchase-based Cost Estimate', 'تقدير التكلفة من المشتريات', 'برآورد هزینه بر پایهٔ خرید'],
  'Less: COGS': ['Less: Purchase-based Cost Estimate', 'ناقص: تقدير التكلفة من المشتريات', 'کسر: برآورد هزینه بر پایهٔ خرید'],
  'Gross Profit': ['Estimated Gross Profit', 'إجمالي الربح التقديري', 'سود ناخالص برآوردی'],
  'Operating Profit': ['Estimated Operating Profit', 'الربح التشغيلي التقديري', 'سود عملیاتی برآوردی'],
  'Net Profit': ['Estimated Net Profit', 'صافي الربح التقديري', 'سود خالص برآوردی'],
  'Profit Margin': ['Estimated Profit Margin', 'هامش الربح التقديري', 'حاشیهٔ سود برآوردی'],
  'Profit Margin %': ['Estimated Profit Margin %', 'هامش الربح التقديري %', 'درصد حاشیهٔ سود برآوردی'],
  'Gross Margin %': ['Estimated Gross Margin %', 'هامش الربح الإجمالي التقديري %', 'درصد حاشیهٔ ناخالص برآوردی'],
  'Operating Margin %': ['Estimated Operating Margin %', 'هامش التشغيل التقديري %', 'درصد حاشیهٔ عملیاتی برآوردی'],
  'Net Margin %': ['Estimated Net Margin %', 'هامش الربح الصافي التقديري %', 'درصد حاشیهٔ خالص برآوردی'],
  'Average Daily Profit': ['Estimated Average Daily Profit', 'متوسط الربح اليومي التقديري', 'میانگین سود روزانهٔ برآوردی'],
  'Top Performing Branches': ['Highest Estimated Branch Profit', 'أعلى ربح تقديري للفروع', 'بیشترین سود برآوردی شعبه‌ها'],
  'Worst Performing Branches': ['Lowest Estimated Branch Profit', 'أدنى ربح تقديري للفروع', 'کمترین سود برآوردی شعبه‌ها'],
};

const languageIndex = (lang) => lang === 'ar' ? 1 : lang === 'fa' ? 2 : 0;

export function retailPurchaseEstimateNote(lang) {
  return ESTIMATE_NOTE[languageIndex(lang)];
}

export function profitLossDisplayLabel(label, isRetail, lang) {
  return (isRetail && LABELS[label]?.[languageIndex(lang)]) || label;
}

export function presentProfitLossExport(rows, isRetail, lang) {
  if (!isRetail) return rows;
  let isBranchData = false;
  const replaceLabel = (label) => profitLossDisplayLabel(label, true, lang);
  return rows.map((row, index) => {
    if (index === 1 && row.length === 0) return [retailPurchaseEstimateNote(lang), ''];
    if (isBranchData) return row;
    if (row[0] === 'Branch Comparison') {
      isBranchData = true;
      return row.map(replaceLabel);
    }
    return row.length > 0 ? [replaceLabel(row[0]), ...row.slice(1)] : row;
  });
}
