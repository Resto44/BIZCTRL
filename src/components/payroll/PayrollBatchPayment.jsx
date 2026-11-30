import React,{useState,useRef} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/api/base44Client';
import {useLanguage} from '@/lib/LanguageContext';
import {Button} from '@/components/ui/button';
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogFooter,AlertDialogCancel} from '@/components/ui/alert-dialog';
import {toast} from 'sonner';
import {formatCurrency} from '@/lib/helpers';

export default function PayrollBatchPayment({rows,restaurantId,month,disabled}){
 const {lang}=useLanguage();
 const label=(en,ar,fa)=>lang==='ar'?ar:lang==='fa'?fa:en;
 const qc=useQueryClient();
 const [batch,setBatch]=useState(null);
 const [selected,setSelected]=useState([]);
 const [account,setAccount]=useState('');
 const [reference,setReference]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const lock=useRef(false),request=useRef(null);
 const remaining=r=>Math.round((Number(r.final_salary)-Number(r.treasury_paid_amount||0))*100)/100;
 const eligible=rows.filter(r=>r._saved&&r.restaurant_id===restaurantId&&r.month===month&&r.status==='finalized'&&r.settlement_currency&&r.branch_id&&remaining(r)>0);
 const currency=batch?.currency;
 const {data:accounts=[],isLoading,isError}=useQuery({
  queryKey:['payroll_batch_accounts',restaurantId,currency],
  enabled:!!batch,
  queryFn:async()=>{
   const {data,error}=await supabase.from('treasury_accounts').select('id,account_name,currency,legacy_wallet_key')
    .eq('restaurant_id',restaurantId).eq('currency',currency).eq('is_active',true).is('branch_id',null).is('branch_key',null).in('account_type',['cash','bank','digital_wallet']).order('account_name');
   if(error)throw error;
   return (data||[]).filter(a=>!a.legacy_wallet_key||['owner_cash','owner_network'].includes(a.legacy_wallet_key));
  }
 });
 const open=()=>{
  const curr=eligible[0]?.settlement_currency;
  if(!curr)return;
  setBatch({currency:curr,rows:eligible.filter(r=>r.settlement_currency===curr),restaurantId,month});
  setSelected([]);setAccount('');setReference('');setConfirmed(false);setError('');request.current=null;
 };
 const chosen=batch?.rows.filter(r=>selected.includes(r.id))||[];
 const total=chosen.reduce((sum,r)=>sum+Math.round(remaining(r)*100),0)/100;
 const canPay=!!batch&&batch.restaurantId===restaurantId&&batch.month===month&&!busy&&!disabled&&!isLoading&&!isError&&chosen.length>0&&chosen.length<=100&&accounts.some(a=>a.id===account)&&reference.trim().length>=3&&reference.trim().length<=150&&confirmed;
 const submit=async()=>{
  if(!canPay||lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const entries=chosen.map(r=>({run_id:r.id,amount:remaining(r)})).sort((a,b)=>a.run_id.localeCompare(b.run_id));
   const signature=JSON.stringify([restaurantId,account,reference.trim(),entries]);
   if(request.current?.signature!==signature)request.current={signature,items:entries.map(x=>({...x,request_id:crypto.randomUUID()}))};
   const {data,error}=await supabase.rpc('erp_record_payroll_batch',{p_restaurant:restaurantId,p_account:account,p_items:request.current.items,p_reference:reference.trim(),p_confirm:true});
   if(error)throw error;
   if(!Array.isArray(data)||data.length!==entries.length||!entries.every(e=>data.some(r=>r.id===e.run_id)))throw new Error('Server response not confirmed. Refresh before retrying.');
   qc.setQueryData(['payroll_runs',restaurantId,month],old=>Array.isArray(old)?old.map(r=>({...r,...data.find(x=>x.id===r.id)})):old);
   for(const key of ['payroll_runs','wallet_transactions','treasury_accounts','treasury_owner_central_transactions','payroll_treasury_accounts','payroll_batch_accounts'])void qc.invalidateQueries({queryKey:[key]});
   setBatch(null);request.current=null;toast.success(label('Batch recorded','تم تسجيل الدفعة الجماعية','پرداخت گروهی ثبت شد'));
  }catch(e){setError(e?.message||'Batch failed');}finally{lock.current=false;setBusy(false);}
 };
 return <>
  <Button className="w-full min-h-11" variant="outline" disabled={disabled||!eligible.length} onClick={open}>{label('Batch salary payment','دفع الرواتب جماعياً','پرداخت گروهی معاش')}</Button>
  <AlertDialog open={!!batch} onOpenChange={v=>!v&&!lock.current&&setBatch(null)}>
   <AlertDialogContent className="max-h-[85dvh] overflow-y-auto">
    <AlertDialogHeader><AlertDialogTitle>{label('Record batch payment','تسجيل دفعة جماعية','ثبت پرداخت گروهی')}</AlertDialogTitle></AlertDialogHeader>
    <p className="text-xs text-muted-foreground">{month} · {currency} · {label('Select up to 100 employees to record their full remaining salary, from one account.','اختر حتى 100 موظف لسداد المتبقي من حساب واحد.','حداکثر ۱۰۰ کارمند را برای تسویه باقی‌مانده معاش از یک حساب انتخاب کنید.')}</p>
    <div className="max-h-56 overflow-y-auto space-y-2">
     {batch?.rows.map(r=><label key={r.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm"><input type="checkbox" checked={selected.includes(r.id)} disabled={busy||(!selected.includes(r.id)&&selected.length>=100)} onChange={e=>setSelected(old=>e.target.checked?[...old,r.id]:old.filter(id=>id!==r.id))}/><span className="flex-1">{r.employee_name}</span><strong>{formatCurrency(remaining(r),currency)}</strong></label>)}
    </div>
    <div className="flex justify-between font-bold text-sm"><span>{chosen.length} / 100</span><span>{formatCurrency(total,currency||'SAR')}</span></div>
    <label className="text-xs">{label('Owner Treasury account','حساب الخزينة','حساب خزانه مالک')}<select className="mt-1 min-h-11 w-full rounded-md border bg-background px-2 text-base" value={account} disabled={busy} onChange={e=>setAccount(e.target.value)}><option value="">{label('Select account','اختر الحساب','انتخاب حساب')}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.account_name} · {a.currency}</option>)}</select></label>
    {isError&&<p role="alert" className="text-red-700 text-xs">{label('Accounts unavailable','الحسابات غير متاحة','حساب‌ها در دسترس نیستند')}</p>}
    <label className="text-xs">{label('Batch receipt reference','مرجع الدفعة','مرجع رسید گروهی')}<input className="mt-1 min-h-11 w-full rounded-md border bg-background px-2 text-base" maxLength={150} disabled={busy} value={reference} onChange={e=>setReference(e.target.value)}/></label>
    <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{label('I confirm all selected salaries have actually been paid. This records the Treasury debits; it does not send money.','أؤكد دفع الرواتب فعلياً. هذا يسجل الخصم من الخزينة ولا يرسل الأموال.','تأیید می‌کنم معاش تمام کارمندان انتخاب‌شده واقعاً پرداخت شده است. این فقط برداشت خزانه را ثبت می‌کند و پول ارسال نمی‌کند.')}</label>
    {error&&<p role="alert" className="text-xs text-red-700 break-words">{error}</p>}
    <AlertDialogFooter><AlertDialogCancel disabled={busy}>{label('Cancel','إلغاء','لغو')}</AlertDialogCancel><Button disabled={!canPay} onClick={submit}>{busy?label('Recording...','جار التسجيل...','در حال ثبت...'):label('Confirm batch','تأكيد الدفعة','تأیید گروه')}</Button></AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>
 </>;
}
