import { isReportFixedCategory, expenseAllocationFields, invalidateExpenseClosingContext } from '@/lib/expenseConfiguration';
import { expenseGroupsForType, expenseGroupLabel, expenseGroupField, expenseCategoryPath } from '@/lib/expenseGroups';
import { resolveExpenseCategoryBranch, initialExpenseCategoryScope } from '@/lib/expenseCategoryBranch';
import { useBranchScope } from '@/lib/BranchScopeContext';
import { toast } from 'sonner';
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44, supabase } from '@/api/base44Client';
import { readAllPortalRows } from '@/lib/portalReliability';
import { useLanguage } from '@/lib/LanguageContext';
import { useTenant } from '@/lib/TenantContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Plus, Pencil, Trash2, Tag, FolderOpen, Lock, Zap } from 'lucide-react';

const localized = (lang, fa, ar, en) => lang === 'fa' ? fa : lang === 'ar' ? ar : en;
export const expenseCategoryLabel = expenseCategoryPath;
const COLOR_OPTIONS = ['#6366f1', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#84cc16'];

/** @typedef {{name: string, name_ar?:string|null, name_fa?:string|null, expense_group_code?:string, is_fixed?:boolean|null, color?:string, is_active:boolean, branch_scope:string, monthly_amount?:number|string, allocation_days?:number|string}} ExpenseCategoryInput */
export function CategoryForm({ initial = undefined, onSubmit, onCancel, lang, branchId, branches = [], isBranchScoped = false, isSaving = false }) {
  const [scope, setScope] = useState(() => initial ? (initial.branch_id || 'all') : initialExpenseCategoryScope(branchId, branches, isBranchScoped));
  const [form, setForm] = useState({
    name: initial?.name || '',
    expense_group_code: initial?.expense_group_code || '',
    name_ar: initial?.name_ar || '',
    name_fa: initial?.name_fa || '',
    color: initial?.color || '#6366f1',
    is_fixed: initial ? isReportFixedCategory(initial) : null,
    monthly_amount: initial?.monthly_amount ?? 0,
    allocation_days: initial?.allocation_days ?? 30,
    is_active: initial?.is_active !== false,
  });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v, ...(k === 'is_fixed' && f.is_fixed !== v ? {expense_group_code: ''} : {}) }));

  const copy = (fa, ar, en) => localized(lang, fa, ar, en);
  let valid = Boolean(form.name.trim());
  let effectiveBranchId = initial ? initial.branch_id || null : null;
  try { if (!initial) effectiveBranchId = resolveExpenseCategoryBranch(scope, branches, {isBranchScoped, managerBranchId:branchId}); expenseAllocationFields(form, effectiveBranchId); expenseGroupField(form.expense_group_code, form.is_fixed); } catch { valid = false; }
  return (
    <div className="space-y-3">
      <div>
        <Label htmlFor="expense-category-branch">{copy('محدوده شعبه *','نطاق الفرع *','Branch scope *')}</Label>
        <select id="expense-category-branch" className="mt-1 w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm" value={scope}
          disabled={Boolean(initial) || isBranchScoped || isSaving}
          onChange={e=>{setScope(e.target.value);if(e.target.value==='all')set('monthly_amount',0);}}>
          {!scope && <option value="">{copy('انتخاب شعبه','اختر الفرع','Select branch')}</option>}
          {(!isBranchScoped || scope==='all') && <option value="all">{copy('تمام شعبه‌ها (مشترک)','جميع الفروع (مشتركة)','All branches (shared)')}</option>}
          {branches.filter(b=>b.id&&(!isBranchScoped||b.id===branchId)).map(b=><option key={b.id} value={b.id}>{b.label||b.name||b.branch_key||b.key}</option>)}
          {initial?.branch_id&&!branches.some(b=>b.id===initial.branch_id)&&<option value={initial.branch_id}>{copy('شعبه قبلی','الفرع السابق','Existing branch')}</option>}
        </select>
        <p className="mt-1 text-xs text-muted-foreground">{initial?copy('محدوده دسته موجود برای حفاظت از اسناد قبلی قابل تغییر نیست.','نطاق الفئة الحالية ثابت لحماية السجلات السابقة.','Existing category scope is locked to protect historical records.'):scope==='all'?copy('یک دسته مشترک برای همه شعبه‌ها؛ بدون بودجه اختصاصی شعبه.','فئة مشتركة لجميع الفروع دون ميزانية خاصة بفرع.','One shared category for all branches; no branch-specific budget.'):copy('این دسته فقط در شعبه انتخاب‌شده قابل استفاده است.','هذه الفئة خاصة بالفرع المحدد.','This category belongs only to the selected branch.')}</p>
      </div>
      <div>
        <Label>{copy("نام ساب‌کتگوری / دسته *", "اسم الفئة الفرعية *", "Subcategory / category name *")}</Label>
        <Input value={form.name} onChange={e => set('name', e.target.value)} placeholder={copy("مثلاً کرایه", "مثال: الإيجار", "e.g. Rent")} />
      </div>

      <div>
        <Label>{copy("نام عربی (اختیاری)", "الاسم بالعربية (اختياري)", "Arabic name (optional)")}</Label>
        <Input dir="rtl" value={form.name_ar} onChange={e => set('name_ar', e.target.value)} />
      </div>
      <div>
        <Label>{copy("نام فارسی (اختیاری)", "الاسم بالفارسية (اختياري)", "Persian name (optional)")}</Label>
        <Input dir="rtl" value={form.name_fa} onChange={e => set('name_fa', e.target.value)} />
      </div>
      {/* ── Expense Type Toggle ── */}
      <div>
        <Label className="mb-1 block">{copy("نوع مصرف *", "نوع المصروف *", "Expense Type *")}</Label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => set('is_fixed', true)}
            className={`flex flex-col items-center gap-1 p-3 rounded-xl border-2 transition-all ${
              form.is_fixed
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40'
                : 'border-border bg-card hover:bg-muted/60'
            }`}
          >
            <Lock className={`w-5 h-5 ${form.is_fixed ? 'text-blue-600' : 'text-muted-foreground'}`} />
            <span className={`text-xs font-bold ${form.is_fixed ? 'text-blue-700 dark:text-blue-300' : 'text-muted-foreground'}`}>
              {copy('ثابت ماهانه', 'مصروفات ثابتة شهرية', 'Fixed Monthly')}
            </span>
            <span className="text-[10px] text-muted-foreground text-center leading-tight">
              {copy('کرایه · معاش · اشتراک', 'إيجار · رواتب · اشتراك', 'Rent · Salary · Subscription')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => set('is_fixed', false)}
            className={`flex flex-col items-center gap-1 p-3 rounded-xl border-2 transition-all ${
              form.is_fixed === false
                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40'
                : 'border-border bg-card hover:bg-muted/60'
            }`}
          >
            <Zap className={`w-5 h-5 ${form.is_fixed === false ? 'text-amber-600' : 'text-muted-foreground'}`} />
            <span className={`text-xs font-bold ${form.is_fixed === false ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}>
              {copy('متغیر عملیاتی', 'مصروفات تشغيلية متغيرة', 'Daily Operating')}
            </span>
            <span className="text-[10px] text-muted-foreground text-center leading-tight">
              {copy('سوخت · لوازم · مصارف روزانه', 'وقود · مستلزمات · تكاليف يومية', 'Fuel · Supplies · Daily costs')}
            </span>
          </button>
        </div>
        <p className="text-[10px] text-muted-foreground mt-1.5">
          {form.is_fixed
            ? copy('سهم روزانه = مبلغ ماهانه ÷ روزهای تخصیص. نام دسته نوع حسابداری را تعیین نمی‌کند.', 'الحصة اليومية = المبلغ الشهري ÷ أيام التوزيع. اسم الفئة لا يحدد نوعها المحاسبي.', 'Daily allocation = monthly amount ÷ allocation days. The category name does not set its accounting type.')
            : copy('مصارف روزانه در تاریخ ثبت به‌طور کامل محاسبه می‌شوند.', 'تحتسب المصروفات اليومية بالكامل في تاريخ تسجيلها.', 'Daily expenses are counted in full on the day they are entered.')}
        </p>
      </div>

      {form.is_fixed === null && <p role="alert" className="text-xs text-amber-700">{copy('نوع مصرف را صریحاً انتخاب کنید.', 'اختر نوع المصروف صراحةً.', 'Select an expense type explicitly.')}</p>}
      {typeof form.is_fixed === 'boolean' && <div className="space-y-1">
        <Label>{copy('دسته مادر', 'الفئة الرئيسية', 'Parent category')}</Label>
        <select className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={form.expense_group_code} onChange={e => set('expense_group_code', e.target.value)}>
          <option value="">{copy('بدون گروه (قدیمی)', 'بدون مجموعة (قديم)', 'Ungrouped (legacy)')}</option>
          {expenseGroupsForType(form.is_fixed).map(g => <option key={g.code} value={g.code}>{expenseGroupLabel(g.code, lang)}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">{copy('گروه مادر صرفاً طبقه‌بندی است؛ مبلغ فقط در دسته فرعی محاسبه می‌شود.', 'الفئة الرئيسية للتصنيف فقط، ويُحسب المبلغ في الفئة الفرعية فقط.', 'The parent group is a classification only; amounts belong to the posting subcategory.')}</p>
      </div>}
      {form.is_fixed === true && <div className="space-y-2 rounded-xl border p-3">
        <Label>{copy('مبلغ ماهانهٔ همین شعبه', 'المبلغ الشهري لهذا الفرع', 'Monthly amount for this branch')}</Label>
        <Input aria-label="Monthly allocation amount" type="number" min="0" step="0.01" disabled={!effectiveBranchId || isSaving} value={form.monthly_amount} onChange={e => set('monthly_amount', e.target.value)} />
        <Label>{copy('تعداد روزهای تخصیص', 'عدد أيام التوزيع', 'Allocation days')}</Label>
        <Input aria-label="Allocation days" type="number" min="1" max="366" step="1" value={form.allocation_days} onChange={e => set('allocation_days', e.target.value)} />
        <p className="text-xs text-muted-foreground">{copy('هر هزینهٔ ثابت مثل کرایه یا معاش، دستهٔ جدا داشته باشد. مبلغ تنظیم‌شده جایگزین سند ماهانه می‌شود؛ دوباره جمع نمی‌شود. صفر یعنی استفاده از آخرین سند واجد شرایط همان ماه، تا تاریخ کلوزینگ.', 'أنشئ فئة منفصلة لكل تكلفة ثابتة كالإيجار والرواتب. المبلغ المحدد يحل محل مستند الشهر ولا يضاف إليه. الصفر يستخدم آخر مستند مؤهل للشهر حتى تاريخ الإقفال.', 'Use a separate category for each recurring cost, such as rent or salaries. Configuration replaces the monthly source; it is not added twice. Zero uses the latest eligible monthly record on or before closing.')}</p>
        {!effectiveBranchId && <p className="text-xs text-amber-700">{copy('برای مبلغ ماهانه، دسته باید مخصوص یک شعبه باشد.', 'يجب تخصيص الفئة لفرع لضبط المبلغ الشهري.', 'A configured monthly amount requires a branch-owned category.')}</p>}
      </div>}
      <div>
        <Label>{copy('رنگ', 'اللون', 'Color')}</Label>
        <div className="flex flex-wrap gap-1.5 mt-1">
          {COLOR_OPTIONS.map(c => (
            <button type="button" key={c} aria-label={c} aria-pressed={form.color === c} onClick={() => set('color', c)}
              className={`w-7 h-7 rounded-full border-2 transition-all ${form.color === c ? 'border-foreground scale-110' : 'border-transparent'}`}
              style={{ background: c }} />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <input type="checkbox" id="cat_active" checked={form.is_active} onChange={e => set('is_active', e.target.checked)} className="w-4 h-4" />
        <Label htmlFor="cat_active">{copy("فعال", "نشط", "Active")}</Label>
      </div>
      <div className="flex gap-2 pt-2">
        <Button className="flex-1" onClick={() => { if (valid) onSubmit({...form, branch_scope: scope, name: form.name.trim(), name_ar: form.name_ar.trim() || null, name_fa: form.name_fa.trim() || null}); }} disabled={!valid || isSaving}>{isSaving ? copy("در حال ذخیره", "جارٍ الحفظ", "Saving…") : copy("ذخیره", "حفظ", "Save")}</Button>
        {onCancel && <Button variant="outline" onClick={onCancel} disabled={isSaving}>{copy("لغو", "إلغاء", "Cancel")}</Button>}
      </div>
    </div>
  );
}

export function useExpenseCategories() {
  const { activeRestaurantId } = useTenant();
  
  return useQuery({
    queryKey: ['expense_categories', activeRestaurantId],
    queryFn: () => readAllPortalRows(() => supabase.from('expense_categories').select('*').eq('restaurant_id',activeRestaurantId).order('sort_order').order('id')),
    enabled: Boolean(activeRestaurantId),
    staleTime: 30000,
  });
}

export default function ExpenseCategoryManager({ onClose = undefined }) {
  const { lang } = useLanguage();
  const qc = useQueryClient();
  const { selectedBranchId } = useBranchScope();
  const { activeRestaurantId, isBranchScoped, managerBranchObject, managerBranch, branches = [] } = useTenant();
  const newCategoryBranchId = isBranchScoped ? (managerBranchObject?.id || branches.find(b => (b.key || b.branch_key) === managerBranch || b.id === managerBranch)?.id || null) : (selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : null);
  const copy = (fa, ar, en) => localized(lang, fa, ar, en);
  const scopeLabel = cat => cat.branch_id ? (branches.find(b=>b.id===cat.branch_id)?.label || branches.find(b=>b.id===cat.branch_id)?.name || copy('شعبه اختصاصی','فرع محدد','Specific branch')) : copy('همه شعبه‌ها','جميع الفروع','All branches');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const { data: allCategories = [], isLoading, isError, refetch } = useExpenseCategories();
  const categories = allCategories.filter(c=>!newCategoryBranchId || !c.branch_id || c.branch_id===newCategoryBranchId);

  const createMut = useMutation({
    /** @param {ExpenseCategoryInput} d */
    mutationFn: async (d) => {
      if (!activeRestaurantId || (isBranchScoped && !newCategoryBranchId)) throw new Error(copy('شعبه معتبر انتخاب نشده است.', 'لم يتم تحديد فرع صالح.', 'A valid tenant and branch are required.'));
      const targetBranchId = resolveExpenseCategoryBranch(d.branch_scope, branches, {isBranchScoped, managerBranchId:newCategoryBranchId});
      const payload = { 
        name: d.name,
        expense_group_code: expenseGroupField(d.expense_group_code, d.is_fixed),
        name_ar: d.name_ar,
        name_fa: d.name_fa,
        color: d.color,
        ...expenseAllocationFields(d, targetBranchId),
        branch_id: targetBranchId,
        is_active: d.is_active,
        restaurant_id: activeRestaurantId,

      };
      return base44.entities.ExpenseCategory.create(payload);
    },
    onError: error => toast.error(error.message),
    onSuccess: () => { 
      qc.invalidateQueries({ queryKey: ['expense_categories'] }); 
      qc.invalidateQueries({ queryKey: ['expense_categories_dash'] });
      qc.invalidateQueries({ queryKey: ['purchase-expense-categories'] });
      qc.invalidateQueries({ queryKey: ['purchase-expense-shortcut-categories'] });
      invalidateExpenseClosingContext(qc);
      setShowForm(false); 
    }
  });
  const updateMut = useMutation({
    /** @param {{id:string, data:ExpenseCategoryInput}} change */
    mutationFn: ({ id, data }) => {
      return base44.entities.ExpenseCategory.update(id, {
        name: data.name,
        expense_group_code: expenseGroupField(data.expense_group_code, data.is_fixed),
        name_ar: data.name_ar,
        name_fa: data.name_fa,
        color: data.color,
        ...expenseAllocationFields(data, categories.find(category => category.id === id)?.branch_id),
        is_active: data.is_active
      });
    },
    onError: error => toast.error(error.message),
    onSuccess: () => { 
      qc.invalidateQueries({ queryKey: ['expense_categories'] }); 
      qc.invalidateQueries({ queryKey: ['expense_categories_dash'] });
      qc.invalidateQueries({ queryKey: ['purchase-expense-categories'] });
      qc.invalidateQueries({ queryKey: ['purchase-expense-shortcut-categories'] });
      invalidateExpenseClosingContext(qc);
      setEditing(null); 
    }
  });
  const deleteMut = useMutation({
    /** @param {string} id */
    mutationFn: id => base44.entities.ExpenseCategory.delete(id),
    onError: error => toast.error(error.message),
    onSuccess: () => { 
      qc.invalidateQueries({ queryKey: ['expense_categories'] }); 
      qc.invalidateQueries({ queryKey: ['expense_categories_dash'] });
      qc.invalidateQueries({ queryKey: ['purchase-expense-categories'] });
      qc.invalidateQueries({ queryKey: ['purchase-expense-shortcut-categories'] });
      invalidateExpenseClosingContext(qc);
      setDeleting(null); 
    }
  });

  // Split categories into fixed and variable for display
  const byGroup = (a, b) => (a.expense_group_code || '').localeCompare(b.expense_group_code || '') || expenseCategoryLabel(a, lang).localeCompare(expenseCategoryLabel(b, lang));
  const fixedCategories = categories.filter(isReportFixedCategory).sort(byGroup);
  const variableCategories = categories.filter(c => !isReportFixedCategory(c)).sort(byGroup);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold">{copy("دسته‌های مصارف","فئات المصروفات","Expense Categories")}</span>
          <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">{categories.length}</span>
        </div>
        <Button size="sm" onClick={() => { setShowForm(true); setEditing(null); }}>
          <Plus className="w-3.5 h-3.5 mr-1" /> {copy("افزودن دسته", "إضافة فئة", "Add Category")}
        </Button>
      </div>

      {isError ? <Card className="p-3 text-sm text-destructive" role="alert">{copy('بارگیری دسته‌ها ناموفق بود.', 'تعذر تحميل الفئات.', 'Could not load categories.')} <Button variant="outline" size="sm" onClick={()=>refetch()}>{copy('تلاش دوباره','إعادة المحاولة','Retry')}</Button></Card> : isLoading ? (
        <p className="text-center text-muted-foreground text-sm py-4">{copy("در حال بارگیری","جارٍ التحميل","Loading...")}</p>
      ) : categories.length === 0 ? (
        <Card className="p-6 text-center border-dashed">
          <Tag className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm font-semibold text-foreground mb-1">{copy("هنوز دسته‌ای وجود ندارد","لا توجد فئات مصروفات بعد","No expense categories yet")}</p>
          <p className="text-xs text-muted-foreground mb-3">{copy("اولین دسته را برای ثبت مصارف بسازید","أنشئ أول فئة لتتبع المصروفات","Create your first category to start tracking expenses")}</p>
          <Button size="sm" onClick={() => setShowForm(true)}>
            <Plus className="w-3.5 h-3.5 mr-1" /> {copy("ساخت اولین دسته", "إنشاء أول فئة", "Create First Category")}
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          {/* Fixed Monthly Expenses */}
          {fixedCategories.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <Lock className="w-3.5 h-3.5 text-blue-600" />
                <span className="text-xs font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wider">{copy("ثابت ماهانه","مصروفات ثابتة شهرية","Fixed Monthly")}</span>
                <span className="text-[10px] text-muted-foreground bg-blue-100 dark:bg-blue-900/40 px-1.5 py-0.5 rounded-full">{fixedCategories.length}</span>
              </div>
              <div className="space-y-1.5">
                {fixedCategories.map(cat => (
                  <div key={cat.id} className={`flex items-center gap-2 p-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 ${!cat.is_active ? 'opacity-50' : ''}`}>
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ background: cat.color || '#888' }} />
                    <div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{expenseCategoryLabel(cat, lang)}</p><p className="text-[10px] text-muted-foreground">{scopeLabel(cat)}</p></div>
                    <Badge variant="outline" className="text-[10px] border-blue-300 text-blue-700 dark:text-blue-300">{copy("ثابت","ثابت","Fixed")}</Badge>
                    {!cat.is_active && <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{copy("غیرفعال","غير نشط","Inactive")}</span>}
                    <Button variant="ghost" size="icon" className="h-7 w-7" disabled={isBranchScoped} onClick={() => setEditing(cat)}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" disabled={isBranchScoped && (!cat.branch_id || cat.branch_id!==newCategoryBranchId)} onClick={() => setDeleting(cat)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Daily Operating Expenses */}
          {variableCategories.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <Zap className="w-3.5 h-3.5 text-amber-600" />
                <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 uppercase tracking-wider">{copy("متغیر عملیاتی","مصروفات تشغيلية متغيرة","Daily Operating")}</span>
                <span className="text-[10px] text-muted-foreground bg-amber-100 dark:bg-amber-900/40 px-1.5 py-0.5 rounded-full">{variableCategories.length}</span>
              </div>
              <div className="space-y-1.5">
                {variableCategories.map(cat => (
                  <div key={cat.id} className={`flex items-center gap-2 p-2 rounded-lg border bg-card ${!cat.is_active ? 'opacity-50' : ''}`}>
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ background: cat.color || '#888' }} />
                    <div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{expenseCategoryLabel(cat, lang)}</p><p className="text-[10px] text-muted-foreground">{scopeLabel(cat)}</p></div>
                    {!cat.is_active && <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{copy("غیرفعال","غير نشط","Inactive")}</span>}
                    <Button variant="ghost" size="icon" className="h-7 w-7" disabled={isBranchScoped} onClick={() => setEditing(cat)}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" disabled={isBranchScoped && (!cat.branch_id || cat.branch_id!==newCategoryBranchId)} onClick={() => setDeleting(cat)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {onClose && (
        <Button variant="outline" className="w-full mt-2" onClick={onClose}>{copy("تمام","تم","Done")}</Button>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="w-[calc(100%_-_2rem)] max-w-sm max-h-[85dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{copy("افزودن دسته مصرف","إضافة فئة مصروف","Add Expense Category")}</DialogTitle></DialogHeader>
          <CategoryForm lang={lang} isSaving={createMut.isPending} branchId={newCategoryBranchId} branches={branches} isBranchScoped={isBranchScoped} onSubmit={d => createMut.mutate(d)} onCancel={() => setShowForm(false)} />
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={open => { if (!open) setEditing(null); }}>
        <DialogContent className="w-[calc(100%_-_2rem)] max-w-sm max-h-[85dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{copy("ویرایش دسته","تعديل الفئة","Edit Category")}</DialogTitle></DialogHeader>
          {editing && <CategoryForm lang={lang} isSaving={updateMut.isPending} branchId={editing.branch_id} branches={branches} isBranchScoped={isBranchScoped} initial={editing} onSubmit={d => updateMut.mutate({ id: editing.id, data: d })} onCancel={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={open => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy("حذف دسته؟","حذف الفئة؟","Delete Category?")}</AlertDialogTitle>
            <AlertDialogDescription>{copy("این کار اسناد مصرف موجود را حذف نمی‌کند.","لن يؤدي ذلك إلى حذف المصروفات المسجلة.","This will not delete existing expenses using this category.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{copy("لغو","إلغاء","Cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteMut.mutate(deleting.id)}>{copy("حذف","حذف","Delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
