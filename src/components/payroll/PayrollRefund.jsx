import React,{useState,useRef} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/api/base44Client';
import {useLanguage} from '@/lib/LanguageContext';
import {Button} from '@/components/ui/button';
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogFooter,AlertDialogCancel} from '@/components/ui/alert-dialog';
import {formatCurrency} from '@/lib/helpers';
import {toast} from 'sonner';

export default function PayrollRefund({row,restaurantId,disabled}){
 const {lang}=useLanguage(),qc=useQueryClient();
 const l=(en,ar,fa)=>lang==='ar'?ar:lang==='fa'?fa:en;
 const [open,setOpen]=useState(false),[selected,setSelected]=useState(''),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false),request=useRef(null);
 const {data:payments=[],isLoading,isError}=useQuery({
  queryKey:['payroll_refund_history',restaurantId,row.id],
  enabled:open&&row.restaurant_id===restaurantId,
  queryFn:async()=>{
   const {data,error}=await supabase.from('wallet_transactions').select('id,account_id,amount,currency,description,transaction_date')
    .eq('restaurant_id',restaurantId).eq('reference_id','payroll:'+row.id).eq('transaction_type','owner_salary_payment').eq('direction','out').order('transaction_date',{ascending:false}).limit(100);
   if(error)throw error;
   if((data||[]).length===100)throw new Error('Payment history requires reconciliation before refund.');
   if(!data?.length)return [];
   const {data:refunds,error:refundError}=await supabase.from('wallet_transactions').select('reference_id').eq('restaurant_id',restaurantId).eq('transaction_type','owner_salary_refund').in('reference_id',data.map(p=>'payroll:reverse:'+p.id));
   if(refundError)throw refundError;
   const reversed=new Set((refunds||[]).map(r=>r.reference_id));
   return data.filter(p=>!reversed.has('payroll:reverse:'+p.id));
  }
 });
 const payment=payments.find(p=>p.id===selected);
 const canRefund=open&&!disabled&&!busy&&!isLoading&&!isError&&row.restaurant_id===restaurantId&&payment&&Number(payment.amount)<=Number(row.treasury_paid_amount)&&reason.trim().length>=8&&reason.trim().length<=300&&confirmed;
 const submit=async()=>{
  if(!canRefund||lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const signature=JSON.stringify([row.id,selected,reason.trim()]);
   if(request.current?.signature!==signature)request.current={signature,id:crypto.randomUUID()};
   const {data,error}=await supabase.rpc('erp_reverse_payroll_payment',{p_run:row.id,p_payment:selected,p_request:request.current.id,p_reason:reason.trim(),p_confirm:true});
   if(error)throw error;
   if(data?.id!==row.id)throw new Error('Server response not confirmed. Refresh before retrying.');
   qc.setQueryData(['payroll_runs',restaurantId,row.month],old=>Array.isArray(old)?old.map(r=>r.id===data.id?{...r,...data}:r):old);
   for(const key of ['payroll_runs','payroll_refund_history','wallet_transactions','treasury_accounts','treasury_owner_central_transactions','payroll-dashboard-history'])void qc.invalidateQueries({queryKey:[key]});
   setOpen(false);toast.success(l('Refund recorded','تم تسجيل الاسترداد','برگشت پرداخت ثبت شد'));
  }catch(e){setError(e?.message||'Refund failed');}finally{lock.current=false;setBusy(false);}
 };
 return <>
 <Button variant="outline" size="sm" className="min-h-11 text-xs" disabled={disabled} onClick={()=>{setSelected('');setReason('');setConfirmed(false);setError('');request.current=null;setOpen(true);}}>{l('Record refund','تسجيل استرداد','ثبت برگشت معاش')}</Button>
 <AlertDialog open={open} onOpenChange={v=>!v&&!lock.current&&setOpen(false)}>
  <AlertDialogContent className="max-h-[85dvh] overflow-y-auto">
   <AlertDialogHeader><AlertDialogTitle>{l('Return salary payment','استرداد دفعة راتب','برگشت پرداخت معاش')}</AlertDialogTitle></AlertDialogHeader>
   <p className="text-sm">{row.employee_name} · {row.month}</p>
   <p className="text-xs text-muted-foreground">{l('Only record a full refund of an original payment after the money has actually returned to the same Treasury account. The original record stays locked.','سجّل استرداد الدفعة كاملة فقط بعد عودة المبلغ فعلياً لنفس حساب الخزينة. يبقى السجل الأصلي مقفلاً.','فقط پس از برگشت واقعی تمام مبلغ یک پرداخت به همان حساب خزانه ثبت کن. سند اصلی محفوظ می‌ماند.')}</p>
   <label className="text-xs">{l('Original payment','الدفعة الأصلية','پرداخت اصلی')}<select className="mt-1 w-full min-h-11 rounded-md border bg-background px-2 text-base" disabled={busy||isLoading||isError} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">{l('Select payment','اختر الدفعة','انتخاب پرداخت')}</option>{payments.map(p=><option key={p.id} value={p.id}>{p.transaction_date} · {formatCurrency(Number(p.amount),p.currency)} · {p.description}</option>)}</select></label>
   {isLoading&&<p className="text-xs">{l('Loading...','جار التحميل...','در حال بارگذاری...')}</p>}
   {isError&&<p role="alert" className="text-xs text-red-700">{l('Payment history unavailable','سجل الدفع غير متاح','تاریخچه پرداخت در دسترس نیست')}</p>}
   <label className="text-xs">{l('Reason and refund receipt','السبب ومرجع الاسترداد','دلیل و مرجع رسید برگشت')}<input className="mt-1 w-full min-h-11 rounded-md border bg-background px-2 text-base" maxLength={300} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
   <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{l('I confirm the money was actually returned to the original account. Reopen the salary payable.','أؤكد عودة المبلغ فعلياً إلى الحساب الأصلي وإعادة فتح مستحق الراتب.','تأیید می‌کنم پول واقعاً به حساب اصلی برگشته است. بدهی معاش دوباره باز شود.')}</label>
   {error&&<p role="alert" className="text-xs text-red-700 break-words">{error}</p>}
   <AlertDialogFooter><AlertDialogCancel disabled={busy}>{l('Cancel','إلغاء','لغو')}</AlertDialogCancel><Button disabled={!canRefund} onClick={submit}>{busy?l('Recording...','جار التسجيل...','در حال ثبت...'):l('Confirm refund','تأكيد الاسترداد','تأیید برگشت')}</Button></AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>
 </>;
}
