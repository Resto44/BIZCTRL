import { isReportFixedCategory, invalidateExpenseClosingContext } from '@/lib/expenseConfiguration';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { deleteExpenseRecord } from '@/lib/expenseDeletion';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44, supabase } from '@/api/base44Client';
import { useLanguage } from '@/lib/LanguageContext';
import PageHeader from '@/components/shared/PageHeader';
import BranchSelect from '@/components/shared/BranchSelect';
import EmptyState from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Plus, Pencil, Trash2, ScanLine, BarChart3, FolderOpen, Tag } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import ExpenseAnalytics from '@/components/expenses/ExpenseAnalytics';
import ExpensePurchaseHistory from '@/components/expenses/ExpensePurchaseHistory';
import ExpenseCategoryManager, { useExpenseCategories, expenseCategoryLabel } from '@/components/expenses/ExpenseCategoryManager';
import { format } from 'date-fns';
import { formatCurrency } from '@/lib/helpers';
import ReceiptScanner from '@/components/expenses/ReceiptScanner';
import { expenseMonthModel, riyadhCurrentMonth } from '@/lib/expenseInvoiceMonthly';
import { Dialog as ScanDialog, DialogContent as ScanDialogContent, DialogHeader as ScanDialogHeader, DialogTitle as ScanDialogTitle } from '@/components/ui/dialog';
import { useNotify } from '@/lib/useNotify';
import { useTenant } from '@/lib/TenantContext';
import { useRole } from '@/lib/RoleContext';
import { employeeFixedBudget } from '@/lib/employeeFixedBudget';
import { readAllPortalRows } from '@/lib/portalReliability';
import { useBranchScope } from '@/lib/BranchScopeContext';

function ExpenseForm({ initial, onSubmit, onCancel, categories, isSaving = false }) {
  const { t, lang } = useLanguage();
  const copy = (fa, ar, en) => lang === 'fa' ? fa : lang === 'ar' ? ar : en;
  const { branches, managerBranch, isBranchScoped } = useTenant();
  const { selectedBranchId, selectedBranchKey, isAllBranches } = useBranchScope();
  const defaultBranch = !isAllBranches ? (selectedBranchKey || '') : (managerBranch || branches[0]?.key || branches[0]?.branch_key || '');
  // Resolve branch_key: use stored value only if it matches a known branch or is 'all';
  // otherwise fall back to defaultBranch to prevent blank dropdown on edit.
  const knownBranchKeys = ['all', ...branches.map(b => b.key)];
  const resolvedBranchKey = (initial?.branch_key && knownBranchKeys.includes(initial.branch_key))
    ? initial.branch_key
    : (initial?.branch_key ? defaultBranch : (defaultBranch || 'all'));
  const [form, setForm] = useState({
    date: initial?.date || format(new Date(), 'yyyy-MM-dd'),
    branch_key: resolvedBranchKey,
    branch_id: initial?.branch_id || (!isAllBranches ? selectedBranchId : (branches.find((branch) => (branch.key || branch.branch_key) === resolvedBranchKey)?.id || null)),
    category_id: initial?.expense_category_id || initial?.category_id || '',
    description: initial?.description || '',
    amount: initial?.amount || '',
  });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const effectiveBranchId=branches.find(b=>(b.key||b.branch_key)===form.branch_key)?.id||form.branch_id;
  const activeCats=categories.filter(cat=>cat.is_active!==false
    && (!cat.branch_id||cat.branch_id===effectiveBranchId));

  return (
    <div className="space-y-3">
      <div><Label>{t('date')}</Label><Input type="date" value={form.date} onChange={e => set('date', e.target.value)} /></div>
      <div><Label>{t('branch')}</Label>
        <Select value={form.branch_key} onValueChange={v => {
          const target=branches.find(b=>(b.key||b.branch_key)===v);
          setForm(current=>({
            ...current,branch_key:v,branch_id:target?.id||null,
            category_id:categories.find(cat=>cat.id===current.category_id
              && (!cat.branch_id||cat.branch_id===target?.id))?.id||'',
          }));
        }}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {!isBranchScoped && <SelectItem value="all">{t('all_branches')}</SelectItem>}
            {branches.map(b => <SelectItem key={b.key} value={b.key}>{b.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div>
        <Label>{t('expense_category')}</Label>
        {activeCats.length === 0 ? (
          <div className="mt-1 p-3 rounded-lg border border-dashed text-center">
            <Tag className="w-4 h-4 text-muted-foreground mx-auto mb-1" />
            <p className="text-xs text-muted-foreground">{copy('هنوز دسته‌ای وجود ندارد. در تب دسته‌ها ایجاد کنید.', 'لا توجد فئات بعد. أنشئها في تبويب الفئات.', 'No categories yet. Create them in the Categories tab.')}</p>
          </div>
        ) : (
          <Select value={form.category_id} onValueChange={v => set('category_id', v)}>
            <SelectTrigger><SelectValue placeholder={copy('انتخاب دسته...', 'اختر فئة...', 'Select category...')} /></SelectTrigger>
            <SelectContent>
              {activeCats.filter(c => isReportFixedCategory(c)).length > 0 && (
                <>
                  <div className="px-2 py-1 text-[10px] font-bold text-blue-600 uppercase tracking-wider">{copy('ثابت ماهانه', 'مصروفات ثابتة شهرية', 'Fixed Monthly')}</div>
                  {activeCats.filter(c => isReportFixedCategory(c)).map(c => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: c.color || '#888' }} />
                        <span>{expenseCategoryLabel(c, lang)}</span>
                        <span className="text-[10px] text-blue-500">({copy('ثابت', 'ثابت', 'Fixed')})</span>
                      </span>
                    </SelectItem>
                  ))}
                </>
              )}
              {activeCats.filter(c => !isReportFixedCategory(c)).length > 0 && (
                <>
                  <div className="px-2 py-1 text-[10px] font-bold text-amber-600 uppercase tracking-wider">{copy('متغیر عملیاتی', 'مصروفات تشغيلية متغيرة', 'Daily Operating')}</div>
                  {activeCats.filter(c => !isReportFixedCategory(c)).map(c => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: c.color || '#888' }} />
                        <span>{expenseCategoryLabel(c, lang)}</span>
                      </span>
                    </SelectItem>
                  ))}
                </>
              )}
            </SelectContent>
          </Select>
        )}
      </div>
      <div><Label>{t('description')}</Label><Input value={form.description} onChange={e => set('description', e.target.value)} /></div>
      <div><Label>{t('amount')}</Label><Input type="number" value={form.amount} onChange={e => set('amount', e.target.value)} /></div>
      <div className="flex gap-2 pt-2">
        <Button disabled={isSaving} className="flex-1" onClick={() => onSubmit({
          ...form,
          branch_id: branches.find((branch) => (branch.key || branch.branch_key) === form.branch_key)?.id || form.branch_id || null,
          amount: Number(form.amount) || 0,
        })}>{t('save')}</Button>
        {onCancel && <Button variant="outline" onClick={onCancel}>{t('cancel')}</Button>}
      </div>
    </div>
  );
}

export default function Expenses() {
  const { t, currency, lang } = useLanguage();
  const { branches, ownerFilter, activeRestaurant } = useTenant();
  const { role, user, can } = useRole();
  const { selectedBranchId, selectedBranchKey, isAllBranches, setSelectedBranchId } = useBranchScope();
  const qc = useQueryClient();
  const notif = useNotify();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const filterBranch = isAllBranches ? 'all' : (selectedBranchKey || 'all');
  const [showScanner, setShowScanner] = useState(false);
  const [scannedData, setScannedData] = useState(null);
  const [expenseMonth,setExpenseMonth] = useState(riyadhCurrentMonth);
  const [expenseType,setExpenseType] = useState('all');
  const [expenseCategory,setExpenseCategory] = useState('all');
  const labels = {
    en:{month:'Calendar month (Saudi time)',type:'Expense type',all:'All types',
      fixed:'Fixed monthly',variable:'Variable / occasional',category:'Category',allCategories:'All categories',
      actual:'Recorded expenses',actualFixed:'Fixed expense records',actualVariable:'Variable expense records',
      budget:'Configured fixed monthly budget',budgetNote:'Current budget settings, not historical payments. The fixed budget is NOT added to recorded spending.',
      monthlyNote:'Only entries dated in the selected month are counted. Change month to inspect older records.',
      entries:'Records'},
    ar:{month:'الشهر (بتوقيت السعودية)',type:'نوع المصروف',all:'كل الأنواع',
      fixed:'ثابت شهري',variable:'متغير / حسب الحاجة',category:'الفئة',allCategories:'كل الفئات',
      actual:'مصروفات الشهر المسجلة',actualFixed:'المصروفات الثابتة المسجلة',actualVariable:'المصروفات المتغيرة المسجلة',
      budget:'ميزانية الثابت الشهري المحددة',budgetNote:'هذه الميزانية الحالية وليست دفعة تاريخية. لا نضيف الميزانية مرة ثانية إلى المصروفات.',
      monthlyNote:'يعرض السجل مصروفات الشهر المحدد فقط؛ يمكن اختيار شهر سابق.',
      entries:'سجل'},
    fa:{month:'ماه (به وقت عربستان)',type:'نوع مصرف',all:'همه',
      fixed:'ثابت ماهانه',variable:'متغیر / موردی',category:'دسته',allCategories:'همه دسته‌ها',
      actual:'مصارف ثبت‌شدهٔ ماه',actualFixed:'مصارف ثابت ثبت‌شده',actualVariable:'مصارف متغیر ثبت‌شده',
      budget:'بودجهٔ ثابت ماهانهٔ تنظیم‌شده',budgetNote:'این بودجه فعلی است، نه سند پرداخت تاریخی. بودجه دوباره به مصرف واقعی جمع نمی‌شود.',
      monthlyNote:'فقط رکوردهای همین ماه شمرده می‌شود؛ برای دیدن ماه‌های گذشته ماه را عوض کنید.',
      entries:'رکورد'},
  }[lang]||{};


  // Canonical and legacy records are both restricted by restaurant server-side.
  // The legacy path accepts only null-UUID rows of the selected branch key.
  const { data: expenses = [], isLoading } = useQuery({
    queryKey: ['expenses', activeRestaurant?.id, selectedBranchId],
    queryFn: async () => {
      if (!activeRestaurant?.id) return [];
      const baseQuery = () => supabase.from('expenses').select('*')
        .eq('restaurant_id', activeRestaurant.id)
        .order('date', { ascending: false })
        .limit(2000);
      if (isAllBranches) {
        const { data, error } = await baseQuery();
        if (error) throw error;
        return data || [];
      }
      if (!selectedBranchId || !selectedBranchKey) return [];
      const [canonical, legacy] = await Promise.all([
        baseQuery().eq('branch_id', selectedBranchId),
        baseQuery().is('branch_id', null).eq('branch_key', selectedBranchKey),
      ]);
      if (canonical.error || legacy.error) throw canonical.error || legacy.error;
      return Array.from(new Map([...(canonical.data || []), ...(legacy.data || [])]
        .map((record) => [record.id, record])).values());
    },
    staleTime: 120000,
    enabled: Boolean(activeRestaurant?.id),
  });

  const { data: categories = [], isSuccess: categoriesReady } = useExpenseCategories();
  // Salaries are sensitive: use the existing employee read RLS plus payroll permission.
  // Only owners see the all-branch payroll budget; scoped users see an authorized branch.
  const payrollAllowed = role === 'owner' || (can?.viewPayroll === true && can?.viewEmployees === true && !isAllBranches && !!selectedBranchId);
  const payrollBudget = useQuery({
    queryKey:['employee-fixed-budget',activeRestaurant?.id,user?.id,role,isAllBranches?'all':selectedBranchId,selectedBranchKey],
    enabled:!!activeRestaurant?.id && payrollAllowed,
    staleTime:0,
    queryFn:()=>readAllPortalRows(()=>{
      let q=supabase.from('employees').select('id,restaurant_id,branch_id,branch,is_active,base_salary,salary,joining_date,hire_date')
        .eq('restaurant_id',activeRestaurant.id).order('id');
      if(!isAllBranches) {
        if(!selectedBranchId||!selectedBranchKey)throw Error('Branch scope unavailable');
        q=q.or(`branch_id.eq.${selectedBranchId},and(branch_id.is.null,branch.eq.${selectedBranchKey})`);
      }
      return q;
    }),
  });
  const payrollCopy={
    en:{title:'Employee base salaries · monthly budget',combined:'Total fixed monthly budget',manual:'Configured category budget',note:'Current active employee base salaries, full monthly amounts. Not a historical payroll statement or payment. Salary payments remain separate. Do not enter the same salaries as a manual monthly budget.',count:'Active employees',conflict:'A manual salary budget also exists. The combined total is withheld to prevent double counting; review the salary category configuration.',unavailable:'Salary budget could not be loaded. Category budget excludes automatic salaries.',restricted:'Automatic salary budget requires payroll and employee access.',retry:'Retry'},
    ar:{title:'الرواتب الأساسية للموظفين · ميزانية شهرية',combined:'إجمالي الميزانية الشهرية الثابتة',manual:'ميزانية الفئات المحددة',note:'الرواتب الأساسية الحالية للموظفين النشطين بمبالغ شهرية كاملة، وليست كشفاً تاريخياً أو دفعة. دفع الرواتب منفصل. لا تسجل الرواتب نفسها مرة أخرى كميزانية يدوية.',count:'الموظفون النشطون',conflict:'توجد ميزانية رواتب يدوية أيضاً. لم يتم جمع الإجمالي منعاً للتكرار؛ راجع إعدادات فئة الرواتب.',unavailable:'تعذر تحميل ميزانية الرواتب. ميزانية الفئات لا تشمل الرواتب التلقائية.',restricted:'عرض ميزانية الرواتب يتطلب صلاحية الرواتب والموظفين.',retry:'إعادة المحاولة'},
    fa:{title:'معاش پایه کارمندان · بودجه ماهانه',combined:'مجموع بودجه مصارف ثابت ماهانه',manual:'بودجه تنظیم‌شده دسته‌ها',note:'معاش پایه فعلی کارمندان فعال، به مبلغ کامل ماهانه؛ نه گزارش تاریخی معاش و نه سند پرداخت. پرداخت معاش جداگانه است. معاش یکسان را دوباره به‌عنوان بودجه دستی درج نکنید.',count:'کارمندان فعال',conflict:'بودجه دستی معاش هم وجود دارد. برای جلوگیری از دوباره‌شماری، مجموع ترکیبی نشان داده نمی‌شود؛ تنظیمات دسته معاش را بررسی کنید.',unavailable:'بودجه معاش بارگیری نشد. بودجه دسته‌ها شامل معاش خودکار نیست.',restricted:'نمایش بودجه معاش به دسترسی معاش و کارمندان نیاز دارد.',retry:'تلاش دوباره'}
  }[lang]||{title:'Employee base salaries · monthly budget',combined:'Total fixed monthly budget',manual:'Configured category budget',note:'Current monthly base salaries, not a payment. Avoid duplicate manual salary budgets.',count:'Active employees',conflict:'Review manual salary budget before combining.',unavailable:'Salary budget unavailable.',restricted:'Payroll permission required.',retry:'Retry'};

  const getCatById = (id) => categories.find(c => c.id === id);
  const getCatDisplayName = (categoryId) => {
    const cat = getCatById(categoryId);
    return cat ? (lang === 'fa' && cat.name_fa || lang === 'ar' && cat.name_ar || cat.name) : t('uncategorized');
  };

  const { activeRestaurantId, restaurants: tenantRestaurants } = useTenant();
  // Resolve restaurant_id: prefer the actively selected one, fall back to the first
  // restaurant in the list. This handles the case where localStorage has no saved
  // selection yet (first login / cleared storage) and activeRestaurantId is null.
  const resolvedRestaurantId = activeRestaurant?.id || activeRestaurantId || tenantRestaurants?.[0]?.id || null;
  const createMut = useMutation({
    mutationFn: async (d) => {
      console.log('[Expenses] createMut called with form data:', JSON.stringify(d));
      console.log('[Expenses] resolvedRestaurantId:', resolvedRestaurantId);
      const payload = {
        ...d,
        restaurant_id: resolvedRestaurantId,
        // Use the selected branch key only when a branch is in scope. All-branch
        // creation still requires an explicit form branch, never an unsafe fallback.
        branch_key: d.branch_key || selectedBranchKey || '',
        branch_id: d.branch_id || (selectedBranchId === 'all' ? null : selectedBranchId),
        // category_id must be null (not empty string) when not selected — UUID column
        category_id: d.category_id || null,
      };
      console.log('[Expenses] payload to Expense.create():', JSON.stringify(payload));
      console.log('[Expenses] payload fields check:', {
        restaurant_id: payload.restaurant_id,
        branch_key: payload.branch_key,
        category_id: payload.category_id,
        amount: payload.amount,
        description: payload.description,
        date: payload.date,
      });
      let exp;
      try {
        exp = await base44.entities.Expense.create(payload);
        console.log('[Expenses] Expense.create() SUCCESS:', JSON.stringify(exp));
      } catch (createErr) {
        console.error('[Expenses] Expense.create() THREW:', createErr?.code, createErr?.message, createErr?.details, createErr?.hint, createErr);
        throw createErr;
      }
      try {
        await notif.expense({ branch: d.branch_key, amount: d.amount, category: d.category_id ? getCatDisplayName(d.category_id) : '', action: 'create' });
      } catch (notifErr) {
        console.warn('[Expenses] notif.expense() failed (non-fatal):', notifErr?.message);
      }
      return exp;
    },
    onError: error => toast.error(error?.message || 'Expense could not be saved'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses'] });
      invalidateExpenseClosingContext(qc);
      qc.invalidateQueries({ queryKey: ['expenses_today'] });
      qc.invalidateQueries({ queryKey: ['expenses_yesterday'] });
      qc.invalidateQueries({ queryKey: ['expenses_week'] });
      qc.invalidateQueries({ queryKey: ['expenses_month'] });
      qc.invalidateQueries({ queryKey: ['expenses_year'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setShowForm(false);
    }
  });
  const updateMut = useMutation({
    mutationFn: async ({ id, data }) => {
      const exp = await base44.entities.Expense.update(id, data);
      await notif.expense({ branch: data.branch_key, amount: data.amount, category: data.category_id ? getCatDisplayName(data.category_id) : '', action: 'update' });
      return exp;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses'] });
      invalidateExpenseClosingContext(qc);
      qc.invalidateQueries({ queryKey: ['expenses_today'] });
      qc.invalidateQueries({ queryKey: ['expenses_yesterday'] });
      qc.invalidateQueries({ queryKey: ['expenses_week'] });
      qc.invalidateQueries({ queryKey: ['expenses_month'] });
      qc.invalidateQueries({ queryKey: ['expenses_year'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setEditing(null);
    }
  });
  const deleteMut = useMutation({
    mutationFn: async (expense) => {
      await deleteExpenseRecord(supabase, expense?.id);
      try {
        await notif.expense({ branch: expense.branch_key, amount: expense.amount, category: expense.category_id, action: 'delete' });
      } catch (notifErr) {
        // non-fatal
      }
      return { success: true };
    },
    onSuccess: () => {
      // Invalidate all expense-related query keys
      qc.invalidateQueries({ queryKey: ['expenses'] });
      invalidateExpenseClosingContext(qc);
      qc.invalidateQueries({ queryKey: ['expenses_today'] });
      qc.invalidateQueries({ queryKey: ['expenses_yesterday'] });
      qc.invalidateQueries({ queryKey: ['expenses_week'] });
      qc.invalidateQueries({ queryKey: ['expenses_month'] });
      qc.invalidateQueries({ queryKey: ['expenses_year'] });
      // Invalidate dashboard KPI queries that depend on expenses
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['reports'] });
      // Also invalidate sales/profit queries that embed expense data
      qc.invalidateQueries({ queryKey: ['sales_today'] });
      qc.invalidateQueries({ queryKey: ['sales_month'] });
      setDeleting(null);
    },
    onError: (err) => {
      toast.error(err?.message || 'Expense could not be deleted');
    },
  });

  const model = expenseMonthModel(expenses,categories,{
    month:expenseMonth,type:expenseType,categoryId:expenseCategory,
    branchId:isAllBranches?null:selectedBranchId,
  });
  const payrollModel=payrollAllowed && payrollBudget.isSuccess && categoriesReady ? employeeFixedBudget(payrollBudget.data,categories,{
    restaurantId:activeRestaurant?.id,branchId:isAllBranches?null:selectedBranchId,branchKey:selectedBranchKey,branches,configuredFixed:model.configuredFixed,
  }):null;
  const combinedBudget=payrollModel?.combined;
  const filtered=model.visible;
  const expenseDisplayName=cat=>lang==='fa'?(cat.name_fa||cat.name):
    lang==='ar'?(cat.name_ar||cat.name):cat.name;

  return (
    <div>
      <PageHeader
        title={t('expenses')}
        action={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setShowScanner(true)}>
              <ScanLine className="w-4 h-4 mr-1" /> Scan
            </Button>
            <Button size="sm" onClick={() => { setShowForm(true); setEditing(null); setScannedData(null); }}>
              <Plus className="w-4 h-4 mr-1" />{t('add_expense')}
            </Button>
          </div>
        }
      />

      <Tabs defaultValue="list">
        <TabsList className="w-full mb-4">
          <TabsTrigger value="list" className="flex-1 text-xs">List</TabsTrigger>
          <TabsTrigger value="analytics" className="flex-1 text-xs">
            <BarChart3 className="w-3.5 h-3.5 mr-1" />Analytics
          </TabsTrigger>
          <TabsTrigger value="categories" className="flex-1 text-xs">
            <FolderOpen className="w-3.5 h-3.5 mr-1" />Categories
          </TabsTrigger>
        </TabsList>

        <TabsContent value="list">
          <div className="mb-4">
            <BranchSelect
              value={filterBranch}
              onChange={(branchKey) => setSelectedBranchId(
                branchKey === 'all' ? 'all' : branches.find((branch) => (branch.key || branch.branch_key) === branchKey)?.id || 'all'
              )}
              includeAll
            />
          </div>

          <Card className="mb-3 space-y-3 p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div><Label className="mb-1 block text-xs">{labels.month}</Label>
                <Input aria-label={labels.month} type="month" value={expenseMonth}
                  onChange={e=>setExpenseMonth(e.target.value||riyadhCurrentMonth())}
                  className="h-10"/>
              </div>
              <div><Label className="mb-1 block text-xs">{labels.type}</Label>
                <Select value={expenseType} onValueChange={setExpenseType}>
                  <SelectTrigger className="h-10"><SelectValue/></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{labels.all}</SelectItem>
                    <SelectItem value="fixed">{labels.fixed}</SelectItem>
                    <SelectItem value="variable">{labels.variable}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div><Label className="mb-1 block text-xs">{labels.category}</Label>
                <Select value={expenseCategory} onValueChange={setExpenseCategory}>
                  <SelectTrigger className="h-10"><SelectValue/></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{labels.allCategories}</SelectItem>
                    {categories.filter(cat=>cat.is_active!==false||cat.id===expenseCategory)
                      .filter(cat=>isAllBranches||!cat.branch_id||cat.branch_id===selectedBranchId)
                      .map(cat=><SelectItem key={cat.id} value={cat.id}>{expenseDisplayName(cat)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{labels.monthlyNote}</p>
          </Card>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              [labels.actual,model.recordedTotal,'text-red-700'],
              [labels.actualFixed,model.recordedFixed,'text-blue-700'],
              [labels.actualVariable,model.recordedVariable,'text-amber-700'],
              [combinedBudget!=null?payrollCopy.combined:labels.budget,combinedBudget??model.configuredFixed,'text-slate-700'],
            ].map(([title,value,color])=><Card key={title} className="min-w-0 p-3">
              <p className="text-[11px] leading-4 text-muted-foreground">{title}</p>
              <p className={`mt-1 break-words text-base font-bold tabular-nums ${color}`}>{formatCurrency(value,currency)}</p>
            </Card>)}
          </div>
          {payrollAllowed ? <Card className="mb-3 space-y-2 p-3" data-testid="employee-fixed-budget">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">{payrollCopy.title}</p>
              {payrollModel && <p className="font-bold tabular-nums text-blue-700">{formatCurrency(payrollModel.salary,currency)}</p>}
            </div>
            {payrollBudget.isError ? <div role="alert" className="space-y-2 text-xs text-destructive">{payrollCopy.unavailable}<Button size="sm" variant="outline" onClick={()=>payrollBudget.refetch()}>{payrollCopy.retry}</Button></div>
              : !payrollModel ? <p className="text-xs text-muted-foreground">{t('loading')}</p>
              : <>
                <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"><span>{payrollModel.count} {payrollCopy.count}</span><span>{payrollCopy.manual}: {formatCurrency(model.configuredFixed,currency)}</span></div>
                {payrollModel.manualSalaryConflict && <p role="alert" className="text-xs text-amber-700">{payrollCopy.conflict}</p>}
              </>}
            <p className="text-xs text-muted-foreground">{payrollCopy.note}</p>
          </Card> : <p className="mb-3 text-xs text-muted-foreground">{payrollCopy.restricted}</p>}
          <p className="mb-3 text-xs text-muted-foreground">{labels.budgetNote} · {model.recordCount} {labels.entries}</p>
          <ExpensePurchaseHistory restaurantId={activeRestaurant?.id}
            branchId={selectedBranchId} branchKey={selectedBranchKey}
            isAllBranches={isAllBranches} month={expenseMonth}
            type={expenseType} categoryId={expenseCategory}
            categories={categories} expenses={expenses} currency={currency}/>


          {isLoading ? <p className="text-center text-muted-foreground text-sm py-8">{t('loading')}</p>
            : filtered.length === 0 ? <EmptyState />
            : (
              <div className="space-y-2">
                {filtered.map(e => {
                  const cat = getCatById(e.expense_category_id || e.category_id);
                  return (
                    <Card key={e.id} className="p-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          {cat && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: cat.color || '#888' }} />}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold">{e.description || getCatDisplayName(e.category_id)}</p>
                            <p className="text-xs text-muted-foreground">{e.date} · {e.branch_key === 'all' ? t('all_branches') : (branches.find(b => b.key === e.branch_key)?.label || e.branch_key)}</p>
                            <p className="text-xs text-muted-foreground italic">{getCatDisplayName(e.expense_category_id || e.category_id)}</p>
                            <span data-testid="expense-accounting-type" className={`mt-1 inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${isReportFixedCategory(cat)?'bg-blue-50 text-blue-700':'bg-amber-50 text-amber-700'}`}>
                              {isReportFixedCategory(cat)?(lang==='fa'?'ثابت ماهانه':lang==='ar'?'ثابت شهري':'Fixed monthly'):
                                (lang==='fa'?'متغیر · روز ثبت':lang==='ar'?'متغير · يوم التسجيل':'Variable · recorded date')}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-bold text-destructive">{formatCurrency(e.amount, currency)}</span>
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditing(e)}><Pencil className="w-3.5 h-3.5" /></Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeleting(e)}><Trash2 className="w-3.5 h-3.5" /></Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
        </TabsContent>

        <TabsContent value="analytics">
          <ExpenseAnalytics expenses={expenses} categories={categories} />
        </TabsContent>

        <TabsContent value="categories">
          <ExpenseCategoryManager />
        </TabsContent>
      </Tabs>

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{t('add_expense')}</DialogTitle></DialogHeader>
          <ExpenseForm isSaving={createMut.isPending} initial={scannedData} categories={categories} onSubmit={d => createMut.mutate(d)} onCancel={() => setShowForm(false)} />
        </DialogContent>
      </Dialog>

      <ScanDialog open={showScanner} onOpenChange={setShowScanner}>
        <ScanDialogContent className="max-w-sm">
          <ScanDialogHeader><ScanDialogTitle>Scan Receipt</ScanDialogTitle></ScanDialogHeader>
          <ReceiptScanner
            onExtracted={(data) => {
              setScannedData({ amount: data.amount, date: data.date, description: data.vendor || data.description, category_id: data.category_id });
              setShowScanner(false);
              setShowForm(true);
            }}
            onClose={() => setShowScanner(false)}
          />
        </ScanDialogContent>
      </ScanDialog>

      <Dialog open={!!editing} onOpenChange={open => { if (!open) setEditing(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{t('edit_expense')}</DialogTitle></DialogHeader>
          {editing && <ExpenseForm initial={editing} categories={categories} onSubmit={d => updateMut.mutate({ id: editing.id, data: d })} onCancel={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={open => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{t('confirm_delete')}</AlertDialogTitle><AlertDialogDescription /></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction disabled={deleteMut.isPending} onClick={event => { event.preventDefault(); deleteMut.mutate(deleting); }}>{t('delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
