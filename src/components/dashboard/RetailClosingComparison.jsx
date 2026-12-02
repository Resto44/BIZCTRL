import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { calculateSalesRevenue, formatCurrency } from '@/lib/helpers';
import { compareRetailClosing } from '@/lib/retailClosingComparison';

const COPY = {
  en: { title: 'Retail closing comparison', branch: 'Branch', day: 'Business day', pos: 'POS net receipts', closing: 'Finalized closing sales', delta: 'POS minus closing',
    choose: 'Select a branch and day.', loading: 'Checking records…', error: 'Could not verify both sources. Try again.', retry: 'Retry',
    equal: 'Amounts agree; individual receipts are not matched.', different: 'Amounts differ; review both records.', missingClosing: 'No finalized closing found.',
    missingPos: 'No posted POS records found.', missingBoth: 'No records found in either source.',
    note: 'Read-only. POS receipts include tax and subtract refunds and voids on their recorded business day. Closing sales can include non-POS sources. Records without a branch ID are excluded. This does not change accounting totals.' },
  ar: { title: 'مقارنة إقفال التجزئة', branch: 'الفرع', day: 'يوم العمل', pos: 'صافي إيصالات نقاط البيع', closing: 'مبيعات الإقفال النهائي', delta: 'نقاط البيع ناقص الإقفال',
    choose: 'اختر الفرع ويوم العمل.', loading: 'جارٍ التحقق من السجلات…', error: 'تعذر التحقق من المصدرين. حاول مرة أخرى.', retry: 'إعادة المحاولة',
    equal: 'المبلغان متساويان؛ لم تتم مطابقة الإيصالات الفردية.', different: 'يوجد فرق؛ راجع السجلات في المصدرين.', missingClosing: 'لا يوجد إقفال نهائي.',
    missingPos: 'لا توجد عمليات نقاط بيع مرحّلة.', missingBoth: 'لا توجد سجلات في المصدرين.',
    note: 'للقراءة فقط. تشمل إيصالات نقاط البيع الضريبة وتُطرح المرتجعات والإلغاءات في يوم تسجيلها. قد يشمل الإقفال مبيعات من مصادر أخرى. تُستبعَد السجلات بلا معرّف فرع. لا تتغير المجاميع المحاسبية.' },
  fa: { title: 'مقایسهٔ بستن حساب فروشگاه', branch: 'شعبه', day: 'روز کاری', pos: 'خالص رسیدهای صندوق', closing: 'فروش ثبت‌شده در بستن نهایی', delta: 'صندوق منهای بستن حساب',
    choose: 'شعبه و روز کاری را انتخاب کنید.', loading: 'در حال بررسی ثبت‌ها…', error: 'بررسی هر دو منبع ممکن نشد. دوباره تلاش کنید.', retry: 'تلاش دوباره',
    equal: 'مبلغ‌ها برابرند؛ رسیدها جداگانه تطبیق نشده‌اند.', different: 'مبلغ‌ها فرق دارند؛ هر دو منبع را بررسی کنید.', missingClosing: 'بستن نهایی حساب پیدا نشد.',
    missingPos: 'فروش یا برگشت ثبت‌شده در صندوق پیدا نشد.', missingBoth: 'در هیچ‌یک از دو منبع ثبت پیدا نشد.',
    note: 'فقط برای بررسی. مبلغ رسید صندوق شامل مالیات است؛ برگشت و ابطال در روز کاری ثبت خودشان کسر می‌شوند. بستن حساب می‌تواند فروش بیرون از صندوق را هم داشته باشد. ثبت‌های بدون شناسهٔ شعبه حساب نمی‌شوند. جمع‌های حسابداری تغییر نمی‌کنند.' },
};

function businessToday() {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return [values.year, values.month, values.day].join('-');
}

// A truncated page or changed count is an error, not a partial financial total.
async function readScope(queryFactory, pageSize = 250) {
  const rows = [];
  const ids = new Set();
  let expected = null;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error, count } = await queryFactory().range(offset, offset + pageSize - 1);
    if (error) throw error;
    if (!Array.isArray(data) || !Number.isInteger(count) || (expected != null && count !== expected)) {
      throw new Error('Could not verify a complete scoped comparison');
    }
    expected = count;
    for (const row of data) {
      if (!row.id || ids.has(row.id)) throw new Error('Scoped rows changed during read');
      ids.add(row.id);
      rows.push(row);
    }
    if (rows.length === expected) return rows;
    if (rows.length > expected || data.length < pageSize) throw new Error('Incomplete scoped read');
  }
}

export default function RetailClosingComparison({ restaurantId, branches, currency, lang }) {
  const t = COPY[lang] || COPY.en;
  const [isOpen, setOpen] = useState(false);
  const [branchPick, setBranchPick] = useState('');
  const [day, setDay] = useState(businessToday);
  const branchId = branches.find((branch) => String(branch.id) === branchPick)?.id
    || (branches.length === 1 ? branches[0].id : null);
  const report = useQuery({
    queryKey: ['retail-closing-comparison', restaurantId, branchId, day],
    enabled: Boolean(isOpen && restaurantId && branchId && day),
    retry: false,
    refetchOnMount: 'always',
    queryFn: async () => {
      const scope = (table, columns) => supabase.from(table).select(columns, { count: 'exact' })
        .eq('restaurant_id', restaurantId).eq('branch_id', branchId).order('id');
      const [receipts, closings] = await Promise.all([
        readScope(() => scope('retail_pos_transactions', 'id,restaurant_id,branch_id,business_date,status,transaction_type,net_total')
          .eq('business_date', day).in('status', ['posted', 'approved'])),
        readScope(() => scope('daily_sales', 'id,restaurant_id,branch_id,date,closing_state,restaurant_cash,cash,restaurant_network,network,credit,custom_sources_total')
          .eq('date', day).eq('closing_state', 'finalized')),
      ]);
      return compareRetailClosing({ restaurantId, branchId, day, receipts, closings, closingRevenue: (row) => calculateSalesRevenue(row).total });
    },
  });
  const amount = (value) => value == null ? '—' : formatCurrency(value, currency);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)} className="rounded-2xl border border-border bg-card p-4">
      <summary className="cursor-pointer font-semibold">{t.title}</summary>
      {isOpen && <div className="mt-3 space-y-3">
        <p className="text-sm text-muted-foreground">{t.note}</p>
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">{t.branch}
            <select className="ms-2 rounded border bg-background p-2" value={branchId ? String(branchId) : ''} onChange={(event) => setBranchPick(event.target.value)}>
              <option value="">—</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.label || branch.name || branch.key}</option>)}
            </select>
          </label>
          <label className="text-sm">{t.day}
            <input className="ms-2 rounded border bg-background p-2" type="date" value={day} onChange={(event) => setDay(event.target.value)} />
          </label>
        </div>
        {!branchId || !day ? <p>{t.choose}</p> : report.isFetching ? <p role="status">{t.loading}</p>
          : report.isError ? <p role="alert">{t.error} <button className="underline" type="button" onClick={() => report.refetch()}>{t.retry}</button></p>
            : report.data && <div aria-live="polite">
              <dl className="grid gap-2 sm:grid-cols-3">
                <div><dt>{t.pos}</dt><dd className="font-semibold">{amount(report.data.pos)}</dd></div>
                <div><dt>{t.closing}</dt><dd className="font-semibold">{amount(report.data.closing)}</dd></div>
                <div><dt>{t.delta}</dt><dd className="font-semibold">{amount(report.data.difference)}</dd></div>
              </dl>
              <p className="mt-2 text-sm text-muted-foreground">{t[report.data.state]}</p>
            </div>}
      </div>}
    </details>
  );
}
