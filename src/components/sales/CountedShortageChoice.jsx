import React, {useEffect} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/api/supabaseClient';
import {buildCountedShortageFundingChoices} from '@/lib/closing/CountedShortageFunding';

const labels={
 en:{title:'Settle counted shortage',restaurant:'Restaurant wallet',treasury:'Owner wallet',owner:'Owner personal cash',available:'Available',unavailable:'Balance unavailable',insufficient:'Insufficient funds',confirm:'I confirm the selected funds were actually used to cover this shortage.',clear:'Clear selection',refresh:'Refresh balances',note:'This is a settlement, not new sales. Original cash count and shortage remain recorded.',fallback:'Available only when verified owner wallet balances are zero.'},
 fa:{title:'تسویه کمبود شمارش صندوق',restaurant:'والت ریستورنت',treasury:'والت مالک',owner:'نقد شخصی مالک',available:'موجودی',unavailable:'موجودی تأیید نشده',insufficient:'موجودی ناکافی',confirm:'تأیید می‌کنم مبلغ انتخاب‌شده واقعاً برای تسویه این کسری استفاده شده است.',clear:'لغو انتخاب',refresh:'تازه‌سازی موجودی',note:'تمویل فروش جدید نیست؛ شمارش اصلی و کسری حفظ می‌شوند.',fallback:'تنها وقتی موجودی والت مالک تأیید شده و صفر باشد.'},
 ar:{title:'تسوية عجز الصندوق',restaurant:'محفظة المطعم',treasury:'محفظة المالك',owner:'نقد شخصي من المالك',available:'المتاح',unavailable:'الرصيد غير مؤكد',insufficient:'الرصيد غير كافٍ',confirm:'أؤكد استخدام الأموال المحددة فعلياً لتسوية هذا العجز.',clear:'إلغاء الاختيار',refresh:'تحديث الأرصدة',note:'التسوية ليست مبيعات جديدة؛ يبقى العد الأصلي والعجز مسجلين.',fallback:'متاح فقط عندما يكون الرصيد المؤكد لمحفظة المالك صفراً.'}
};
export default function CountedShortageChoice({restaurantId,branchId,branchKey,currency,restaurantCurrency,expectedCash,actualCash,cashContextReady,role,lang='en',value,onChange,disabled=false}){
 const t=labels[lang]||labels.en;
 const eligible=role==='owner'&&cashContextReady&&expectedCash!==null&&actualCash!==null&&expectedCash>actualCash&&expectedCash>=0&&Boolean(restaurantId&&branchId)&&restaurantCurrency===currency;
 const q=useQuery({queryKey:['counted-shortage-wallets',restaurantId,branchId,currency],enabled:eligible,queryFn:async()=>{
  const {data,error}=await supabase.rpc('erp_closing_funding_accounts',{p_restaurant:restaurantId,p_branch:branchId,p_currency:currency});
  if(error)throw error;
  if(!Array.isArray(data))throw Error('Wallet data invalid');
  return data;
 }});
 const rows=q.isSuccess&&!q.isError&&!q.isFetching?q.data:[];
 const pick=(branch)=>rows.filter(a=>a.currency===currency&&a.available_balance!==null&&Number.isFinite(Number(a.available_balance))&&(branch?((a.branch_id===branchId||(!a.branch_id&&a.branch_key===branchKey))&&['cash','petty_cash'].includes(a.account_type)):(!a.branch_id&&!a.branch_key&&['cash','bank','digital_wallet'].includes(a.account_type)))).sort((a,b)=>Number(b.available_balance)-Number(a.available_balance)||String(a.id).localeCompare(String(b.id)))[0];
 const verified=a=>a?{id:a.id,currency:a.currency,availableBalance:a.available_balance,verified:true}:null;
 const preview=buildCountedShortageFundingChoices({expectedCash,actualCash,cashContextReady:eligible,currency,role,restaurantWallet:verified(pick(true)),ownerWallet:verified(pick(false)),ownerWallets:rows.filter(a=>a.currency===currency&&!a.branch_id&&!a.branch_key&&['cash','bank','digital_wallet'].includes(a.account_type)).map(verified)});
 const valid=preview.choices.some(c=>c.enabled&&c.source===value?.source&&c.accountId===value?.account_id&&preview.shortage===value?.amount&&value?.currency===currency);
 useEffect(()=>{if(value&&!valid)onChange(null);},[value,valid,onChange]);
 if(!eligible||!preview.shortage)return null;
 return <section data-testid="counted-shortage-choice" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3" dir={lang==='en'?'ltr':'rtl'}>
  <h3 className="font-black">{t.title} · <bdi>{currency} {preview.shortage.toFixed(2)}</bdi></h3>
  <div role="radiogroup" aria-label={t.title} className="grid gap-2 sm:grid-cols-3">
   {preview.choices.map(c=><button type="button" key={c.source} role="radio" aria-checked={valid&&value?.source===c.source} disabled={disabled||!c.enabled} onClick={()=>onChange({source:c.source,account_id:c.accountId,amount:preview.shortage,currency,confirmed:false})} className={'min-h-16 rounded-lg border bg-white p-3 text-sm disabled:opacity-60 '+(valid&&value?.source===c.source?'ring-2 ring-blue-600':'')}>
    <strong className="block">{t[c.source]}</strong>
    {c.source==='owner'?<span className="text-xs">{t.fallback}</span>:<span className="block text-xs">{c.availableBalance===null?t.unavailable:<bdi>{currency} {c.availableBalance.toFixed(2)}</bdi>}{c.availableBalance!==null&&!c.enabled&&' · '+t.insufficient}</span>}
   </button>)}
  </div>
  {valid&&<label className="flex gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={value.confirmed===true} onChange={e=>onChange({...value,confirmed:e.target.checked})}/>{t.confirm}</label>}
  <div className="flex gap-3 text-sm"><button type="button" disabled={disabled||q.isFetching} onClick={()=>q.refetch()}>{t.refresh}</button>{value&&<button type="button" disabled={disabled} onClick={()=>onChange(null)}>{t.clear}</button>}</div>
  <p className="text-xs">{t.note}</p>
 </section>;
}
