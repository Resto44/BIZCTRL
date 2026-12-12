import React, { useState, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44, supabase } from '@/api/base44Client';
import { useTenant } from '@/lib/TenantContext';
import { toast } from 'sonner';
import { useLanguage } from '@/lib/LanguageContext';
import { useRole } from '@/lib/RoleContext';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import BranchSelect from '@/components/shared/BranchSelect';
import { formatCurrency } from '@/lib/helpers';
import { buildPayrollRow, monthRange, currentMonth } from '@/lib/payrollEngine';
import { summarizePayrollWorkspace, filterPayrollWorkspace, payrollBranchScope } from '@/lib/payrollWorkspaceSummary';
import PayrollBatchPayment from './PayrollBatchPayment';
import PayrollRefund from './PayrollRefund';
import { Download, CheckCircle2, AlertTriangle  } from 'lucide-react';

const STATUS_COLORS = {
  draft: 'bg-secondary text-secondary-foreground',
  finalized: 'bg-blue-100 text-blue-700 border-blue-200',
  paid: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};

function toNumber(value) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

function safeToFixed(value, decimals = 1) {
  const num = toNumber(value);
  return num.toFixed(decimals);
}

export default function PayrollReport() {
  const { currency, translateLiteral, lang } = useLanguage();
  const label = (en, ar, fa) => lang === 'ar' ? ar : lang === 'fa' ? fa : en;
  const { activeRestaurant, branches: tenantBranches } = useTenant();
  const [confirmPaid, setConfirmPaid] = useState(null);
  const [paymentAccount,setPaymentAccount] = useState('');
  const [paymentAmount,setPaymentAmount] = useState('');
  const [paymentReference,setPaymentReference] = useState('');
  const [paymentConfirmed,setPaymentConfirmed] = useState(false);
  const [paymentBusy,setPaymentBusy] = useState(false);
  const [paymentError,setPaymentError] = useState('');
  const paymentLock = useRef(false);
  const paymentRequest = useRef(null);
  const { role } = useRole();
  const qc = useQueryClient();
  const [month, setMonth] = useState(currentMonth());
  const [filterBranch, setFilterBranch] = useState('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [confirmFinalize, setConfirmFinalize] = useState(null);
  const [generating, setGenerating] = useState(false);

  const { from, to } = monthRange(month);
  const fetchRows = async (table, selectQuery) => {
    const query = selectQuery(supabase.from(table).select('*'));
    const { data, error } = await query.limit(5000);
    if (error) throw error;
    return data || [];
  };
  const { data: employees = [], isLoading: loadingEmployees, isError: employeesError } = useQuery({
    queryKey: ['payroll-employees', activeRestaurant?.id],
    queryFn: () => fetchRows('employees', q => q.eq('restaurant_id', activeRestaurant.id).order('full_name')),
    enabled: !!activeRestaurant?.id,
  });
  const { data: attendanceAll = [], isLoading: loadingAttendance, isError: attendanceError } = useQuery({
    queryKey: ['payroll-attendance', activeRestaurant?.id, month],
    queryFn: () => fetchRows('attendance', q => q.eq('restaurant_id', activeRestaurant.id).gte('date', from).lte('date', to)),
    enabled: !!activeRestaurant?.id,
  });
  const { data: bonusesAll = [], isLoading: loadingBonuses, isError: bonusesError } = useQuery({
    queryKey: ['payroll-bonuses', activeRestaurant?.id, month],
    queryFn: () => fetchRows('employee_bonuses', q => q.eq('restaurant_id', activeRestaurant.id).gte('date', from).lte('date', to)),
    enabled: !!activeRestaurant?.id,
  });
  const { data: advancesAll = [], isLoading: loadingAdvances, isError: advancesError } = useQuery({
    queryKey: ['payroll-advances', activeRestaurant?.id, month],
    queryFn: () => fetchRows('salary_advances', q => q.eq('restaurant_id', activeRestaurant.id).eq('month', month)),
    enabled: !!activeRestaurant?.id,
  });
  const { data: rulesAll = [], isLoading: loadingRules, isError: rulesError } = useQuery({
    queryKey: ['payroll-rules', activeRestaurant?.id],
    queryFn: () => fetchRows('deduction_rules', q => q.eq('restaurant_id', activeRestaurant.id).order('created_date')),
    enabled: !!activeRestaurant?.id,
  });
  const { data: payrollRuns = [], isLoading: loadingRuns, isError: runsError } = useQuery({
    queryKey: ['payroll_runs', activeRestaurant?.id, month],
    queryFn: () => fetchRows('payroll_runs', q => q.eq('month', month).eq('restaurant_id', activeRestaurant.id)),
    enabled: !!activeRestaurant?.id,
  });
  const {data: paymentAccounts=[],isLoading:loadingPaymentAccounts,isError:paymentAccountsError}=useQuery({
    queryKey:['payroll_treasury_accounts',activeRestaurant?.id,confirmPaid?.settlement_currency],
    queryFn:()=>fetchRows('treasury_accounts',q=>q.eq('restaurant_id',activeRestaurant.id)
      .eq('currency',confirmPaid.settlement_currency).eq('is_active',true).is('branch_id',null).is('branch_key',null)
      .in('account_type',['cash','bank','digital_wallet']).order('account_name')),
    enabled:role==='owner' && !!activeRestaurant?.id && !!confirmPaid?.settlement_currency,
    select:accounts=>accounts.filter(a=>!a.legacy_wallet_key||['owner_cash','owner_network'].includes(a.legacy_wallet_key)),
  });
  const loadingData = !activeRestaurant?.id || loadingEmployees || loadingAttendance || loadingBonuses || loadingAdvances || loadingRules || loadingRuns;
  const loadingError = employeesError || attendanceError || bonusesError || advancesError || rulesError || runsError;
  const invalidRules = rulesAll.filter(rule => rule.deduction_type === 'daily_fraction'
    && !(Number(rule.amount) > 0 && Number(rule.amount) <= 1));

  const rows = useMemo(() => {
    const filteredEmp = (Array.isArray(employees) ? employees : []).filter(e =>
      e && e.is_active !== false &&
      e.restaurant_id === activeRestaurant?.id
    );

    const currentRows = filteredEmp.map(emp => {
      // Check if payroll already finalized for this employee this month
      const existing = (Array.isArray(payrollRuns) ? payrollRuns : []).find(r => r && r.employee_id === emp.id && r.month === month);
      if (existing) return { ...existing, _saved: true, ...payrollBranchScope({...existing,_saved:true},emp,tenantBranches || []) };

      const empAttendance = (Array.isArray(attendanceAll) ? attendanceAll : []).filter(r => r && r.employee_id === emp.id && r.date >= from && r.date <= to);
      const empBonuses = (Array.isArray(bonusesAll) ? bonusesAll : []).filter(b => b && b.employee_id === emp.id && b.date >= from && b.date <= to);
      const empAdvances = (Array.isArray(advancesAll) ? advancesAll : []).filter(a => a && a.employee_id === emp.id && a.month === month);
      const draft = buildPayrollRow(emp, empAttendance, empBonuses, empAdvances, rulesAll);
      return { ...draft, ...payrollBranchScope(draft,emp,tenantBranches || []) };
    });
    // Preserve financial history if an employee was later deactivated.
    const listedIds = new Set(currentRows.map(r => String(r.employee_id)));
    const archived = payrollRuns.filter(r => !listedIds.has(String(r.employee_id)))
      .map(r => ({ ...r, _saved: true, ...payrollBranchScope({...r,_saved:true},employees.find(e => String(e.id) === String(r.employee_id)),tenantBranches || []) }));
    return [...currentRows, ...archived].filter(r => filterBranch === 'all' || r.branch === filterBranch);
  }, [employees, filterBranch, month, attendanceAll, bonusesAll, advancesAll, rulesAll, payrollRuns, from, to, activeRestaurant?.id, tenantBranches]);

  const updateRun = useMutation({
    mutationFn: (/** @type {{id:string,data:{status?:string}}} */ { id, data }) => base44.entities.PayrollRun.update(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['payroll_runs'] }),
  });

  const createRun = useMutation({
    mutationFn: (/** @type {{restaurant_id:string, employee_id:string, employee_name:string, month:string, base_salary:number, bonuses:number, deductions:number, advances:number, final_salary:number, status:string}} */ d) => base44.entities.PayrollRun.create(d),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['payroll_runs', activeRestaurant?.id, month] }),
  });

  const saving = createRun.isPending || updateRun.isPending || paymentBusy;
  const handleFinalize = async (row) => {
    if (saving || loadingData || loadingError || invalidRules.length || !activeRestaurant?.id || row.status === 'paid') return;
    try {
      if (row._saved) {
        if (row.status !== 'draft') throw new Error('Only draft payroll can be finalized.');
        const { data: changed, error: updateError } = await supabase.from('payroll_runs')
          .update({ status: 'finalized' }).eq('id', row.id)
          .eq('restaurant_id', activeRestaurant.id).eq('status', 'draft')
          .select('id').maybeSingle();
        if (updateError) throw updateError;
        if (!changed) throw new Error('Payroll status changed. Refresh before retrying.');
        qc.invalidateQueries({ queryKey: ['payroll_runs'] });
      } else {
        // Only fields present in public.payroll_runs may be inserted.
        // Never submit UI-only attendance totals or branch labels to PostgREST.
        const payload = {
          restaurant_id: activeRestaurant.id,
          employee_id: row.employee_id,
          employee_name: row.employee_name,
          month, base_salary: toNumber(row.base_salary),
          bonuses: toNumber(row.bonuses),
          deductions: toNumber(row.deductions),
          advances: toNumber(row.advances),
          final_salary: toNumber(row.final_salary),
          status: 'finalized',
        };
        const { data: duplicates, error: duplicateError } = await supabase.from('payroll_runs')
          .select('id').eq('employee_id', row.employee_id).eq('month', month)
          .eq('restaurant_id', activeRestaurant.id).limit(2);
        if (duplicateError) throw duplicateError;
        if (duplicates.length) throw new Error('Payroll already finalized in another session. Refresh before retrying.');
        await createRun.mutateAsync(payload);
      }
      setConfirmFinalize(null);
      toast.success(translateLiteral('Payroll finalized'));
    } catch (error) {
      toast.error(error?.message || translateLiteral('Unable to finalize payroll'));
    }
  };

  const openPayment = row => {
    if (!row?._saved || !row.settlement_currency || row.status!=='finalized') return;
    setPaymentAccount('');setPaymentAmount(String(Math.max(0,toNumber(row.final_salary)-toNumber(row.treasury_paid_amount))));
    setPaymentReference('');setPaymentConfirmed(false);setPaymentError('');paymentRequest.current=null;
    setConfirmPaid(row);
  };
  const remainingPayment = Math.round((toNumber(confirmPaid?.final_salary)-toNumber(confirmPaid?.treasury_paid_amount))*100)/100;
  const canPay = !!confirmPaid?.settlement_currency && confirmPaid.restaurant_id===activeRestaurant?.id &&
    !paymentBusy && !loadingPaymentAccounts && !paymentAccountsError &&
    paymentAccounts.some(a=>a.id===paymentAccount) && /^\d+(?:\.\d{1,2})?$/.test(paymentAmount) &&
    Number(paymentAmount)>0 && Number(paymentAmount)<=remainingPayment && paymentReference.trim().length>=3 && paymentConfirmed;
  const handleRecordPayment = async () => {
    if (!canPay || paymentLock.current || role!=='owner') return;
    paymentLock.current=true;setPaymentBusy(true);setPaymentError('');
    try {
      const payload={p_run:confirmPaid.id,p_account:paymentAccount,p_amount:Number(paymentAmount),
        p_reference:paymentReference.trim(),p_confirm:true};
      const signature=JSON.stringify(payload);
      if(!paymentRequest.current || paymentRequest.current.signature!==signature){
        paymentRequest.current={signature,id:crypto.randomUUID()};
      }
      const {data,error}=await supabase.rpc('erp_record_payroll_payment',{...payload,p_request:paymentRequest.current.id});
      if(error)throw error;
      if(data?.id!==confirmPaid.id)throw new Error('Server did not confirm payment; refresh before retrying.');
      qc.setQueryData(['payroll_runs',activeRestaurant.id,month],old=>Array.isArray(old)?old.map(r=>r.id===data.id?{...r,...data}:r):old);
      for(const key of ['payroll_runs','wallet_transactions','treasury_accounts','treasury_owner_central_transactions','payroll_treasury_accounts','payroll-dashboard-history'])void qc.invalidateQueries({queryKey:[key]});
      paymentRequest.current=null;setConfirmPaid(null);toast.success(label('Treasury payment recorded','تم تسجيل دفعة الخزينة','پرداخت خزانه ثبت شد'));
    } catch(error) {
      const message=error?.message||label('Payment could not be recorded','تعذر تسجيل الدفع','پرداخت ثبت نشد');
      setPaymentError(message);toast.error(message);
    } finally {paymentLock.current=false;setPaymentBusy(false);}
  };

  const exportCSV = () => {
    if (loadingData || loadingError) return;
    const headers = ['Employee','Branch','Base Salary','Bonuses','Deductions','Advances','Final Salary','Treasury paid','Settlement currency','Status'];
    const csvCell = value => {
      const raw = String(value ?? '');
      const safe = /^[=+@-]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csvRows = visibleRows.map(r => [r.employee_name, r.branch_label || label('Unverified branch','فرع غير موثق','شعبه تأییدنشده'), r.base_salary,
      r.bonuses, r.deductions, r.advances, r.final_salary, r.settlement_currency ? r.treasury_paid_amount : '',r.settlement_currency||'',r.status || 'draft']);
    const csv = '\uFEFF' + [headers, ...csvRows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `payroll_${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const visibleRows = useMemo(() => filterPayrollWorkspace(rows,search,statusFilter),[rows,search,statusFilter]);
  const totals = useMemo(() => summarizePayrollWorkspace(rows),[rows]);
  const ready = !loadingData && !loadingError;

  // Deduction warnings (>20% of base)
  const highDeductions = rows.filter(r => r && toNumber(r.base_salary) > 0 && (toNumber(r.deductions) / toNumber(r.base_salary)) > 0.2);

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
        <input type="month" value={month} onChange={e => setMonth(e.target.value)}
          className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm flex-1" />
        <div className="min-w-0"><BranchSelect value={filterBranch} onChange={setFilterBranch} includeAll /></div>
        <Button size="sm" variant="outline" aria-label={label("Export CSV","تصدير CSV","خروجی CSV")} disabled={!ready} onClick={exportCSV}><Download className="w-3.5 h-3.5" /></Button>
      </div>

      {!activeRestaurant?.id && <p className="text-sm text-amber-700">{translateLiteral('Select a business to view payroll')}</p>}
      {activeRestaurant?.id && loadingData && <p className="text-sm text-muted-foreground">{translateLiteral('Loading...')}</p>}
      {loadingError && <Card className="p-3 border-red-200 text-red-700 text-sm">
        {translateLiteral('Unable to load payroll data. Check access and try again.')}
      </Card>}
      {invalidRules.length > 0 && <Card className="p-3 border-amber-300 text-amber-700 text-sm">
        {translateLiteral('Some deduction rules have invalid daily fractions. Finalization is blocked until these rules are corrected.')}
      </Card>}
      {ready && <>
      <div className="rounded-xl bg-blue-700 p-4 text-white">
        <p className="text-xs text-blue-100">{label('Approved payroll','الرواتب المعتمدة','معاشات تأییدشده')} · {month}</p>
        <p className="text-2xl font-bold tabular-nums">{formatCurrency(totals.approved,currency)}</p>
        <p className="text-xs text-blue-100">{totals.count} {label('employees / records','موظفون / سجلات','کارمند / رکورد')}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[
          [label('Draft estimate','تقدير المسودة','برآورد پیش‌نویس'),totals.estimated,'text-slate-700'],
          [label('Treasury payable','مستحقات قابلة للسداد من الخزينة','معاش قابل پرداخت از خزانه'),totals.treasuryOutstanding,'text-red-600'],
          [label('Legacy unpaid · review','مستحقات سابقة تحتاج مطابقة','بدهی تاریخی نیازمند تطبیق'),totals.legacyOutstanding,'text-amber-700'],
          [label('Treasury paid','مدفوع من الخزينة','پرداخت ثبت‌شده خزانه'),totals.treasuryPaid,'text-emerald-700'],
          [label('Marked paid (legacy)','مدفوع يدوياً (سابق)','پرداخت علامت‌خورده (قدیمی)'),totals.legacyPaid,'text-slate-700'],
          [label('Advances in calculation','السلف في الاحتساب','مساعده در محاسبه'),totals.advances,'text-amber-700'],
        ].map(([name,value,color])=><Card key={name} className="min-w-0 p-3"><p className="text-xs text-muted-foreground">{name}</p><p className={`break-words text-base font-bold tabular-nums ${color}`}>{formatCurrency(value,currency)}</p></Card>)}
      </div>
      <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">{label('Legacy paid markers do not verify Treasury transfers. Reconcile actual payments before relying on these balances.','علامات الدفع القديمة لا تثبت التحويلات من الخزينة. طابق المدفوعات الفعلية أولاً.','وضعیت پرداخت قدیمی اثبات برداشت از خزانه نیست. ابتدا پرداخت واقعی را تطبیق دهید.')}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input className="min-h-11 min-w-0 rounded-lg border bg-background px-3 text-base" type="search" aria-label={label('Search employees','بحث الموظفين','جستجوی کارمند')} placeholder={label('Search employee or branch','ابحث عن موظف أو فرع','جستجوی کارمند یا شعبه')} value={search} onChange={e=>setSearch(e.target.value)}/>
        <select className="min-h-11 min-w-0 rounded-lg border bg-background px-3 text-base" aria-label={label('Payroll status','حالة الراتب','وضعیت معاش')} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
          <option value="all">{label('All statuses','جميع الحالات','تمام وضعیت‌ها')}</option><option value="draft">{label('Draft','مسودة','پیش‌نویس')}</option><option value="finalized">{label('Approved / unpaid','معتمد / غير مدفوع','تأییدشده / پرداخت‌نشده')}</option><option value="paid">{label('Paid / marked paid','مدفوع / مؤكد يدوياً','پرداخت‌شده / علامت‌خورده')}</option>
        </select>
      </div>

      {role==='owner' && <PayrollBatchPayment key={`${activeRestaurant.id}:${month}`} rows={visibleRows} restaurantId={activeRestaurant.id} month={month} disabled={saving||loadingData||loadingError} />}
      {/* Deduction warnings */}
      {highDeductions.length > 0 && (
        <Card className="p-3 border-amber-300 bg-amber-50">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-amber-700">High Deduction Warning</p>
              {highDeductions.map(r => (
                <p key={r.employee_id || r.employee_name} className="text-xs text-amber-600">
                  {r.employee_name}: {formatCurrency(r.deductions, currency)} deducted ({toNumber(r.base_salary) > 0 ? Math.round((toNumber(r.deductions) / toNumber(r.base_salary)) * 100) : 0}% of base)
                </p>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Employee rows */}
      <div className="space-y-2">
        {visibleRows.length === 0 ? (
          <p className="text-center py-8 text-muted-foreground text-sm">{translateLiteral("No assigned employees found. Assign the restaurant to legacy employee records before finalizing payroll.")}</p>
        ) : visibleRows.map((row, i) => (
          <Card key={row.employee_id || i} className="p-3">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div>
                <p className="font-semibold text-sm">{row.employee_name}</p>
                <p className="text-xs text-muted-foreground">{row.branch_label || label('Unverified branch','فرع غير موثق','شعبه تأییدنشده')}</p>
              </div>
              <Badge className={STATUS_COLORS[row.status || 'draft']}>{row.status === 'paid' ? (row.settlement_currency ? label('Paid','مدفوع','پرداخت‌شده') : label('Marked paid','مدفوع يدوياً','پرداخت علامت‌خورده')) : row.status === 'finalized' ? (toNumber(row.treasury_paid_amount)>0 ? label('Partial','مدفوع جزئياً','پرداخت قسمتی') : label('Approved','معتمد','تأییدشده')) : label('Draft','مسودة','پیش‌نویس')}</Badge>
            </div>

            {/* Attendance summary */}
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs mb-2">
              <span className="text-emerald-600">✓ {toNumber(row.present_days)} present</span>
              <span className="text-red-500">✗ {toNumber(row.absent_days)} absent</span>
              <span className="text-amber-600">⏱ {toNumber(row.late_days)} late</span>
              <span className="text-muted-foreground">{safeToFixed(row.total_hours, 0)}h</span>
            </div>

            {/* Salary breakdown */}
            <div className="bg-muted/40 rounded-lg p-2 space-y-1 text-xs mb-2">
              <div className="flex justify-between"><span>Base Salary</span><span>{formatCurrency(toNumber(row.base_salary), currency)}</span></div>
              {toNumber(row.bonuses) > 0 && <div className="flex justify-between text-emerald-600"><span>+ Bonuses</span><span>{formatCurrency(toNumber(row.bonuses), currency)}</span></div>}
              {toNumber(row.deductions) > 0 && <div className="flex justify-between text-red-500"><span>− Deductions</span><span>{formatCurrency(toNumber(row.deductions), currency)}</span></div>}
              {toNumber(row.advances) > 0 && <div className="flex justify-between text-amber-600"><span>− Advances</span><span>{formatCurrency(toNumber(row.advances), currency)}</span></div>}
              <div className="flex justify-between font-bold border-t border-border pt-1 text-sm">
                <span>= Final Payable</span><span className="text-primary">{formatCurrency(toNumber(row.final_salary), currency)}</span>
              </div>
            </div>

            {row.settlement_currency && row._saved && <div className="mb-2 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-emerald-50 p-2 text-emerald-800"><p>{label('Treasury paid','مدفوع من الخزينة','پرداخت خزانه')}</p><strong>{formatCurrency(toNumber(row.treasury_paid_amount),row.settlement_currency)}</strong></div>
              <div className="rounded-lg border p-2"><p>{label('Remaining','المتبقي','باقی‌مانده')}</p><strong>{formatCurrency(Math.max(0,toNumber(row.final_salary)-toNumber(row.treasury_paid_amount)),row.settlement_currency)}</strong></div>
            </div>}
            {row._saved && !row.settlement_currency && ['finalized','paid'].includes(row.status) && <p className="mb-2 text-xs text-amber-700">{label('Legacy payroll — reconciliation required before Treasury payment','راتب سابق — يلزم المطابقة قبل الدفع من الخزينة','معاش تاریخی — قبل از پرداخت نیاز به تطبیق دارد')}</p>}
            {/* Actions */}
            {role === 'owner' && (
              <div className="flex flex-wrap gap-2">
                {row._saved && row.settlement_currency && toNumber(row.treasury_paid_amount)>0 && <PayrollRefund row={row} restaurantId={activeRestaurant.id} disabled={saving||loadingData||loadingError}/>}
                {(!row.status || row.status === 'draft') && (
                  <Button size="sm" variant="outline" className="flex-1 text-xs min-h-11" onClick={() => setConfirmFinalize(row)} disabled={saving || loadingData || loadingError || invalidRules.length > 0}>
                    Finalize
                  </Button>
                )}
                {row.status === 'finalized' && row.settlement_currency && toNumber(row.final_salary)>toNumber(row.treasury_paid_amount) && (
                  <Button size="sm" variant="outline" className="flex-1 text-xs min-h-11 text-emerald-600" onClick={() => openPayment(row)} disabled={saving || loadingData || loadingError}>
                    <CheckCircle2 className="w-3 h-3 mr-1" /> {label("Record Treasury payment","تسجيل دفعة الخزينة","ثبت پرداخت از خزانه")}
                  </Button>
                )}
              </div>
            )}
          </Card>
        ))}
      </div>

      </>}
      <AlertDialog open={!!confirmPaid} onOpenChange={v => !v && !paymentLock.current && setConfirmPaid(null)}>
        <AlertDialogContent className="max-h-[85dvh] overflow-y-auto">
          <AlertDialogHeader><AlertDialogTitle>{label('Record salary payment','تسجيل دفع الراتب','ثبت پرداخت معاش')}</AlertDialogTitle></AlertDialogHeader>
          <p className="text-sm font-medium">{confirmPaid?.employee_name} · {confirmPaid?.month}</p>
          <p className="text-sm">{label('Remaining','المتبقي','باقی‌مانده')}: {formatCurrency(remainingPayment,confirmPaid?.settlement_currency||currency)}</p>
          <label className="text-xs">{label('Owner Treasury account','حساب خزينة المالك','حساب خزانه مالک')}
            <select className="mt-1 w-full min-h-11 rounded-md border bg-background px-2 text-base" value={paymentAccount} onChange={e=>setPaymentAccount(e.target.value)} disabled={paymentBusy}>
              <option value="">{label('Select account','اختر الحساب','انتخاب حساب')}</option>
              {paymentAccounts.map(a=><option key={a.id} value={a.id}>{a.account_name} · {a.currency}</option>)}
            </select>
          </label>
          {loadingPaymentAccounts && <p className="text-xs">{translateLiteral('Loading...')}</p>}
          {paymentAccountsError && <p role="alert" className="text-xs text-red-700">{label('Unable to load Treasury accounts','تعذر تحميل حسابات الخزينة','دریافت حساب‌های خزانه ناموفق بود')}</p>}
          <label className="text-xs">{label('Amount','المبلغ','مبلغ')}<input className="mt-1 w-full min-h-11 rounded-md border bg-background px-3 text-base" inputMode="decimal" value={paymentAmount} onChange={e=>setPaymentAmount(e.target.value)} disabled={paymentBusy}/></label>
          <label className="text-xs">{label('Receipt / payment reference','مرجع الدفع أو الإيصال','شماره رسید یا مرجع پرداخت')}<input className="mt-1 w-full min-h-11 rounded-md border bg-background px-3 text-base" maxLength={200} value={paymentReference} onChange={e=>setPaymentReference(e.target.value)} disabled={paymentBusy}/></label>
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={paymentConfirmed} onChange={e=>setPaymentConfirmed(e.target.checked)} disabled={paymentBusy}/>{label('I confirm this money has actually been paid. Record the outgoing Treasury transaction now; this does not send money to the bank.','أؤكد أن المبلغ دُفع فعلياً. سجّل حركة الخزينة الآن؛ هذا لا يرسل حوالة بنكية.','تأیید می‌کنم پول واقعاً پرداخت شده است. اکنون برداشت را در خزانه ثبت کن؛ این کار حواله بانکی ارسال نمی‌کند.')}</label>
          {paymentError && <p role="alert" className="break-words text-xs text-red-700">{paymentError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={paymentBusy}>{translateLiteral('Cancel')}</AlertDialogCancel>
            <Button disabled={!canPay} onClick={handleRecordPayment}>{paymentBusy ? translateLiteral('Loading...') : label('Confirm and record','تأكيد وتسجيل','تأیید و ثبت')}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Confirmation dialog */}
      {confirmFinalize && (
        <AlertDialog open={!!confirmFinalize} onOpenChange={v => !v && setConfirmFinalize(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Finalize Payroll?</AlertDialogTitle>
            </AlertDialogHeader>
            <p className="text-sm text-muted-foreground">
              Finalize payroll for <strong>{confirmFinalize.employee_name}</strong> ({month})?
            </p>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction disabled={saving || loadingData || loadingError || invalidRules.length > 0} onClick={() => handleFinalize(confirmFinalize)}>Finalize</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
