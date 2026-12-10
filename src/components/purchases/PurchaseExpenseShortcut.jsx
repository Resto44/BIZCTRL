import React,{useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/api/supabaseClient';
import {useLanguage} from '@/lib/LanguageContext';
import {useRole} from '@/lib/RoleContext';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {expenseCategoryPath} from '@/lib/expenseGroups';
import {readAllPortalRows} from '@/lib/portalReliability';
import {invalidateExpenseClosingContext} from '@/lib/expenseConfiguration';
import {riyadhBudgetDate} from '@/lib/employeeFixedBudget';
import {shortcutCategories,independentExpensePayload,saveIndependentExpense} from '@/lib/purchaseExpenseShortcut';

export default function PurchaseExpenseShortcut({restaurantId,branches=[],defaultBranchId,disabled=false}) {
 const {lang,currency}=useLanguage();
 const {role,can,user}=useRole();
 const qc=useQueryClient();
 const copy=(en,ar,fa)=>lang==='ar'?ar:lang==='fa'?fa:en;
 const [branchId,setBranchId]=useState('');
 const [type,setType]=useState('');
 const [categoryId,setCategoryId]=useState('');
 const [amount,setAmount]=useState('');
 const [date,setDate]=useState(riyadhBudgetDate);
 const [description,setDescription]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState('');
 const [error,setError]=useState('');
 const pending=useRef(null);
 const lock=useRef(false);
 const allowed=role==='owner'||(can?.createExpenses===true && can?.viewExpenses===true);
 const effectiveBranchId=branchId||defaultBranchId||(branches.length===1?branches[0].id:'');
 const branch=branches.find(b=>b.id===effectiveBranchId);
 const {data:categories=[],isError,isSuccess,refetch}=useQuery({
  queryKey:['purchase-expense-shortcut-categories',restaurantId],
  enabled:!!restaurantId&&allowed,
  queryFn:()=>readAllPortalRows(()=>supabase.from('expense_categories').select('id,restaurant_id,branch_id,name,name_ar,name_fa,expense_group_code,is_fixed,expense_type,is_active,monthly_amount').eq('restaurant_id',restaurantId).order('name').order('id')),
 });
 const fixed=type==='fixed'?true:type==='variable'?false:null;
 const options=shortcutCategories(categories,branch?.id,fixed);
 const category=options.find(c=>c.id===categoryId);
 const frozen=busy||!!pending.current;
 const blocked=disabled||!allowed||frozen;
 const save=async()=>{
  if(lock.current||disabled||!allowed)return;
  lock.current=true;setBusy(true);setError('');setResult('');
  try {
   const payload=pending.current||independentExpensePayload({id:crypto.randomUUID(),restaurantId,branch,category,fixed,date,amount,description,cashConfirmed:confirmed,userId:user?.id});
   if(payload.restaurant_id!==restaurantId||!branches.some(b=>b.id===payload.branch_id))throw Error('Expense scope changed');
   pending.current=payload;
   setBranchId(payload.branch_id);
   const saved=await saveIndependentExpense(supabase,payload);
   pending.current=null;
   setResult(copy('Expense saved independently. Reference: ','تم تسجيل المصروف بشكل مستقل. المرجع: ','مصرف مستقل ثبت شد. شناسه: ')+saved.id);
   setAmount('');setDescription('');setConfirmed(false);
   for(const key of ['expenses','expenses_today','expenses_yesterday','expenses_week','expenses_month','expenses_year','dashboard','reports','purchase-existing-expenses','expense_purchase_invoice_history','cash_movements','daily_cash_settlements'])qc.invalidateQueries({queryKey:[key]});
   invalidateExpenseClosingContext(qc);
  }catch(err){setError(copy('Save not verified. Retry the same record; do not create another expense. ','لم يتم التحقق من الحفظ. أعد محاولة السجل نفسه ولا تنشئ مصروفاً آخر. ','ذخیره تأیید نشد. همین سند را دوباره امتحان کنید؛ مصرف دیگری نسازید. ')+(err?.message||''));}
  finally{lock.current=false;setBusy(false);}
 };
 if(!allowed)return null;
 return <section className="space-y-3 rounded-xl border border-blue-200 bg-white p-3" dir={lang==='en'?'ltr':'rtl'}>
  <h3 className="text-sm font-bold">{copy('Quick expense entry','تسجيل مصروف سريع','ثبت سریع مصرف')}</h3>
  <p className="text-xs leading-5 text-muted-foreground">{copy('Save a separate paid cash expense directly to Expenses. It is not part of this invoice or supplier payment. Saving is independent of the invoice draft.','سجّل مصروفاً نقدياً مدفوعاً مباشرة في المصروفات، دون إضافته إلى الفاتورة أو دفعة المورد. الحفظ مستقل عن مسودة الفاتورة.','مصرف نقدی پرداخت‌شده را مستقیماً در Expenses ثبت کنید؛ به مبلغ فاکتور یا پرداخت سپلایر اضافه نمی‌شود. ذخیره مستقل از پیش‌نویس خرید است.')}</p>
  <Label>{copy('Expense branch','فرع المصروف','شعبه مصرف')}</Label>
  <Select value={effectiveBranchId||''} disabled={blocked} onValueChange={id=>{setBranchId(id);setCategoryId('');setConfirmed(false);}}>
   <SelectTrigger><SelectValue placeholder={copy('Select branch','اختر الفرع','انتخاب شعبه')}/></SelectTrigger>
   <SelectContent>{branches.filter(b=>b.id).map(b=><SelectItem key={b.id} value={b.id}>{b.label||b.name||b.branch_key||b.key}</SelectItem>)}</SelectContent>
  </Select>
  <Label>{copy('Expense type','نوع المصروف','نوع مصرف')}</Label>
  <Select value={type} disabled={blocked||!branch} onValueChange={v=>{setType(v);setCategoryId('');setConfirmed(false);}}>
   <SelectTrigger><SelectValue placeholder={copy('Select type','اختر النوع','انتخاب نوع')}/></SelectTrigger>
   <SelectContent><SelectItem value="fixed">{copy('Fixed monthly','ثابت شهري','ثابت ماهانه')}</SelectItem><SelectItem value="variable">{copy('Variable operating','متغير تشغيلي','متغیر عملیاتی')}</SelectItem></SelectContent>
  </Select>
  <Label>{copy('Category / subcategory','الفئة / الفئة الفرعية','کتگوری / ساب‌کتگوری')}</Label>
  <Select value={category?.id||''} disabled={blocked||!isSuccess||!options.length} onValueChange={v=>{setCategoryId(v);setConfirmed(false);}}>
   <SelectTrigger><SelectValue placeholder={copy('Select category','اختر الفئة','انتخاب دسته')}/></SelectTrigger>
   <SelectContent>{options.map(c=><SelectItem key={c.id} value={c.id}>{expenseCategoryPath(c,lang)}</SelectItem>)}</SelectContent>
  </Select>
  {isError&&<Button type="button" variant="outline" onClick={()=>refetch()}>{copy('Retry categories','إعادة تحميل الفئات','بارگیری دوباره دسته‌ها')}</Button>}
  {isSuccess&&branch&&type&&!options.length&&<p className="text-xs text-amber-700">{copy('No matching category. Create one in Expenses or the reference section below.','لا توجد فئة مطابقة. أنشئ فئة في المصروفات أو قسم الربط أدناه.','دسته مطابق وجود ندارد؛ از Expenses یا بخش ارجاع پایین بسازید.')}</p>}
  {fixed&&<p className="text-xs text-muted-foreground">{copy('Actual cash payment only. Existing monthly budget and its allocation are not changed.','هذه دفعة نقدية فعلية فقط؛ لا تتغير الميزانية الشهرية أو توزيعها.','فقط پرداخت نقدی واقعی؛ بودجه ثابت ماهانه و تخصیص آن تغییر نمی‌کند.')}</p>}
  <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
   <div className="min-w-0"><Label>{copy('Amount','المبلغ','مبلغ')} ({currency})</Label><Input type="number" min="0.01" step="0.01" inputMode="decimal" disabled={blocked} value={amount} onChange={e=>{setAmount(e.target.value);setConfirmed(false);}}/></div>
   <div className="min-w-0"><Label>{copy('Expense date','تاريخ المصروف','تاریخ مصرف')}</Label><Input className="w-full min-w-0 max-w-full" type="date" disabled={blocked} value={date} onChange={e=>{setDate(e.target.value);setConfirmed(false);}}/></div>
  </div>
  <Label>{copy('Description','الوصف','توضیحات')}</Label><Input disabled={blocked} value={description} onChange={e=>{setDescription(e.target.value);setConfirmed(false);}}/>
  <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} disabled={blocked} onChange={e=>setConfirmed(e.target.checked)}/>{copy('I confirm this is a separate cash payment not already recorded in this invoice or Expenses.','أؤكد أن هذه دفعة نقدية مستقلة لم تسجل سابقاً في هذه الفاتورة أو المصروفات.','تأیید می‌کنم این پرداخت نقدی مستقل است و قبلاً در فاکتور یا مصارف ثبت نشده است.')}</label>
  <Button type="button" className="w-full" disabled={disabled||busy||(!pending.current&&(!category||!confirmed||!date||!Number.isFinite(Number(amount))||Number(amount)<=0))} onClick={save}>{busy?copy('Saving…','جارٍ الحفظ…','در حال ذخیره…'):pending.current?copy('Retry same expense','إعادة محاولة نفس المصروف','تلاش دوباره همین سند'):copy('Save to Expenses','حفظ في المصروفات','ثبت در مصارف')}</Button>
  {error&&<p role="alert" className="break-words text-xs text-destructive">{error}</p>}
  {result&&<p role="status" className="break-words text-xs text-emerald-700">{result}</p>}
 </section>;
}
