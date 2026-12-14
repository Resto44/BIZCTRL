import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { chooseClosingWallet, closingWalletFundingAmount } from './SimpleClosingFunding';

const copy = {
 en: {title:'Fund drawer with final closing',owner:'Owner wallet',restaurant:'Restaurant wallet',count:'Enter counted cash first.',note:'Only confirm funding if the cash was actually received. Wallet debit and drawer receipt post together with the final closing.',low:'Insufficient balance',error:'Unable to load wallets.',retry:'Refresh wallets',clear:'Clear selection',loading:'Loading wallet balances…',missing:'No eligible active wallet',destination:'An active branch cash wallet is required to receive owner funding.',scope:'Select an active branch first.',currency:'Check the business and wallet currency in Treasury. Funding requires matching recorded currencies.',manage:'Open Treasury accounts',empty:'No active accounts returned for this branch and currency. Check account setup; no balance is assumed.',draft:'You can save for review without recording funding.',invalid:'The wallet selection is no longer valid. Select an available wallet again.',recorded:'Recorded business currency'},
 fa: {title:'تمویل صندوق هنگام ثبت نهایی',owner:'والت اونر',restaurant:'والت ریستورنت',count:'اول نقد واقعی صندوق را وارد کنید.',note:'فقط در صورت دریافت واقعی نقد تمویل را تأیید کنید. برداشت والت و دریافت صندوق همراه ثبت نهایی انجام می‌شوند.',low:'موجودی کافی نیست',error:'موجودی والت بارگذاری نشد.',retry:'تازه‌کردن والت‌ها',clear:'لغو انتخاب',loading:'در حال دریافت موجودی والت‌ها…',missing:'والت فعال و قابل استفاده وجود ندارد',destination:'برای دریافت تمویل اونر، حساب نقدی فعال شعبه لازم است.',scope:'ابتدا شعبه فعال را انتخاب کنید.',currency:'ارز مؤسسه و والت‌ها را در خزانه بررسی کنید. ارز ثبت‌شده باید یکسان باشد.',manage:'باز کردن حساب‌های خزانه',empty:'برای این شعبه و ارز حساب فعالی یافت نشد. تنظیم حساب‌ها را بررسی کنید؛ موجودی فرضی در نظر گرفته نشده است.',draft:'بدون ثبت تمویل می‌توانید برای بررسی ذخیره کنید.',invalid:'انتخاب والت دیگر معتبر نیست؛ دوباره والت قابل استفاده را انتخاب کنید.',recorded:'ارز ثبت‌شده مؤسسه'},
 ar: {title:'تمويل الصندوق عند اعتماد الإقفال',owner:'محفظة المالك',restaurant:'محفظة المطعم',count:'أدخل النقد الفعلي أولاً.',note:'أكد التمويل فقط عند استلام النقد فعلياً. يُخصم المبلغ من المحفظة ويُضاف للصندوق مع اعتماد الإقفال.',low:'الرصيد غير كافٍ',error:'تعذر تحميل الأرصدة.',retry:'تحديث المحافظ',clear:'إلغاء الاختيار',loading:'جارٍ تحميل أرصدة المحافظ…',missing:'لا توجد محفظة نشطة مؤهلة',destination:'يلزم حساب نقدي نشط للفرع لاستلام تمويل المالك.',scope:'اختر فرعاً نشطاً أولاً.',currency:'راجع عملة المنشأة والمحافظ في الخزينة. يجب تطابق العملة المسجلة.',manage:'فتح حسابات الخزينة',empty:'لم تظهر حسابات نشطة لهذا الفرع والعملة. راجع إعداد الحسابات؛ لم يُفترض أي رصيد.',draft:'يمكنك الحفظ للمراجعة دون تسجيل التمويل.',invalid:'اختيار المحفظة لم يعد صالحاً. اختر محفظة متاحة مجدداً.',recorded:'عملة المنشأة المسجلة'},
};

export default function ClosingWalletChoice({ restaurantId, branchId, branchKey, currency, restaurantCurrency, expectedCash, actualCash, lang, role, value, onChange, disabled, date = '', shift = '', cashierId = '' }) {
 const t=copy[lang]||copy.en;
 const external=lang==='fa'?{title:'نقد شخصی مالک (خارج از والت)',help:'فقط اگر مالک واقعاً نقد لازم را برای همین نوبت فراهم کرده است، ثبت شود. این مبلغ سرمایه مالک است، نه فروش.',confirm:'تأیید می‌کنم نقد واقعاً دریافت شده یا برای پرداخت‌های ثبت‌شده فراهم شده است.',select:'انتخاب تمویل نقدی مالک'}:lang==='ar'?{title:'نقد شخصي من المالك (خارج المحفظة)',help:'سجل فقط النقد الذي قدمه المالك فعلياً لهذه الوردية. هذا تمويل رأسمالي وليس مبيعات.',confirm:'أؤكد استلام النقد فعلياً أو استخدامه لتمويل المدفوعات المسجلة.',select:'اختيار التمويل النقدي من المالك'}:{title:'Owner cash contribution (outside wallets)',help:'Use only for cash the owner actually supplied for this session. This is an owner capital contribution, not sales.',confirm:'I confirm the cash was actually received or supplied for the recorded payments.',select:'Select owner cash contribution'};
 const [externalAcknowledged,setExternalAcknowledged]=useState(false);
 const authorized=['owner','manager'].includes(role);
 const hasScope=Boolean(restaurantId&&branchId);
 const recorded=String(restaurantCurrency??'').trim();
 // The current funding RPC uses exact stored currency values. Do not silently
 // reinterpret a legacy symbol or transfer a different currency.
 const currencyMismatch=Boolean(recorded&&recorded!==currency);
 const accounts=useQuery({
  queryKey:['simple-closing-funding',restaurantId,branchId,currency,role],
  enabled:authorized&&hasScope&&!currencyMismatch,
  queryFn:async()=>{
   const {data,error}=await supabase.rpc('erp_closing_funding_accounts',{p_restaurant:restaurantId,p_branch:branchId,p_currency:currency});
   if(error)throw error;
   if(!Array.isArray(data))throw Error(t.error);
   return data;
  },
 });
 const amount=closingWalletFundingAmount(expectedCash,actualCash);
 const rows=accounts.data||[];
 const destination=chooseClosingWallet(rows,'restaurant',branchId,branchKey,currency);
 const source=chooseClosingWallet(rows,value?.source==='restaurant'?'restaurant':'owner',branchId,branchKey,currency);
 const walletSelectionValid=Boolean(value&&source&&String(source.id)===String(value.source_account_id)&&Number(source.available_balance)>=amount&&amount>0&&Number(value.amount)===amount&&(value.source==='restaurant'||(destination&&String(destination.id)===String(value.destination_account_id))));
 const externalAllowed=role==='owner'&&hasScope&&!currencyMismatch&&amount>0&&actualCash!==null;
 const externalSelected=value?.source==='owner';
 const selectionValid=externalSelected?externalAllowed&&externalAcknowledged&&Number(value.amount)===amount&&value.received===true:walletSelectionValid;
 useEffect(()=>{setExternalAcknowledged(false);},[restaurantId,branchId,amount,currency,date,shift,cashierId]);
 useEffect(()=>{
  if(value&&(currencyMismatch||!hasScope||(externalSelected?!selectionValid:accounts.isError||(accounts.isSuccess&&!accounts.isFetching&&!selectionValid))))onChange(null);
 },[value,currencyMismatch,hasScope,accounts.isError,accounts.isSuccess,accounts.isFetching,selectionValid,externalSelected,onChange]);
 if(!authorized||(expectedCash>=0&&amount===0))return null;
 const loading=hasScope&&!currencyMismatch&&accounts.isFetching;
 return <section id="closing-funding" data-testid="closing-wallet-choice" className="min-w-0 space-y-3 rounded-2xl border border-blue-200 bg-blue-50 p-3 sm:p-4" data-i18n-skip="true">
 <h3 className="font-black text-blue-950">{t.title} <span dir="ltr">{actualCash===null?'—':amount.toFixed(2)} {currency}</span></h3>
 {actualCash===null&&<p className="text-sm">{t.count}</p>}
 {!hasScope&&<p role="alert" className="text-sm text-amber-900">{t.scope}</p>}
 {currencyMismatch&&<p role="alert" data-testid="closing-wallet-currency-mismatch" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{t.currency} <span dir="ltr">{t.recorded}: {recorded} / {currency}</span></p>}
 {loading&&<p role="status" className="text-sm text-slate-600">{t.loading}</p>}
 {accounts.isSuccess&&rows.length===0&&!loading&&<p role="status" data-testid="closing-wallet-empty" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{t.empty}</p>}
 <div role="radiogroup" aria-label={t.title} className="grid min-w-0 grid-cols-1 gap-2 min-[360px]:grid-cols-2">{['restaurant','owner'].map(kind=>{
  const account=chooseClosingWallet(rows,kind,branchId,branchKey,currency);
  const balance=account&&Number(account.available_balance);
  const ready=Boolean(accounts.isSuccess&&!accounts.isError&&!currencyMismatch&&account&&Number.isFinite(balance)&&balance>=amount&&(kind==='restaurant'||destination));
  const reason=currencyMismatch?t.currency:loading?t.loading:accounts.isError?t.error:!hasScope?t.scope:!account?t.missing:!Number.isFinite(balance)?t.error:balance<amount?t.low:kind==='owner'&&!destination?t.destination:null;
  return <button type="button" role="radio" aria-checked={Boolean(selectionValid&&value?.source===(kind==='owner'?'treasury':'restaurant'))} key={kind} disabled={disabled||loading||!ready||amount<=0} onClick={()=>onChange({source:kind==='owner'?'treasury':'restaurant',source_account_id:account.id,destination_account_id:kind==='restaurant'?null:destination.id,amount,received:true})} className={`min-h-20 min-w-0 rounded-xl border bg-white p-3 text-sm ${selectionValid&&value?.source===(kind==='owner'?'treasury':'restaurant')?'border-blue-600 ring-2 ring-blue-600':'border-slate-200'}`}>
   <span className="block font-bold">{t[kind]}</span>
   <span dir="ltr" className="block font-semibold">{account&&Number.isFinite(balance)?balance.toFixed(2):'—'} {currency}</span>
   {reason&&<span className="mt-1 block break-words text-xs font-medium text-amber-900">{reason}</span>}
  </button>;
 })}</div>
 {role==='owner'&&<div className="space-y-2 rounded-xl border border-blue-200 bg-white p-3" data-testid="closing-owner-external-cash">
  <p className="font-bold">{external.title}</p><p className="text-xs text-slate-600">{external.help}</p>
  <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={externalAcknowledged} disabled={disabled||!externalAllowed} onChange={e=>{setExternalAcknowledged(e.target.checked);if(!e.target.checked&&externalSelected)onChange(null);}} className="mt-1 h-5 w-5 shrink-0"/><span>{external.confirm}</span></label>
  <button type="button" data-testid="closing-owner-external-select" disabled={disabled||!externalAllowed||!externalAcknowledged} onClick={()=>onChange({source:'owner',source_account_id:null,destination_account_id:null,amount,received:true})} className={`min-h-11 w-full rounded-xl border px-3 py-2 text-sm font-bold disabled:opacity-50 ${externalSelected&&selectionValid?'border-blue-600 bg-blue-100 text-blue-900':'border-blue-200 text-blue-800'}`}>{external.select} · <span dir="ltr">{amount.toFixed(2)} {currency}</span></button>
 </div>}
 {accounts.isError&&<p role="alert" className="text-sm text-red-700">{t.error}</p>}
 <div className="flex flex-wrap gap-2">
 {hasScope&&!currencyMismatch&&<button type="button" onClick={()=>accounts.refetch()} disabled={disabled||loading} className="min-h-11 rounded-lg border border-blue-200 bg-white px-3 text-sm font-bold text-blue-800">{t.retry}</button>}
 {role==='owner'&&<a href="/treasury" target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center rounded-lg border border-blue-200 bg-white px-3 text-sm font-bold text-blue-800">{t.manage}</a>}
 </div>
 <p className="text-xs leading-6 text-blue-900">{t.note}</p>
 <p className="text-xs text-slate-600">{t.draft}</p>
 {value&&<button type="button" onClick={()=>onChange(null)} disabled={disabled} className="min-h-10 text-sm underline">{t.clear}</button>}
 </section>;
}
