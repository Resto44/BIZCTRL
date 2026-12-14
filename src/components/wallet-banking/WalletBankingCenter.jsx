import React,{useEffect,useMemo,useRef,useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/api/supabaseClient';
import {ArrowDownLeft,ArrowRight,ArrowUpRight,Bell,Building2,CheckCircle2,Clock3,Copy,FileText,Landmark,Send,ShieldCheck,Users,Wallet} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {WalletTrend,WalletPersonalCategories} from './WalletInsights';
import {walletPushRecord} from '@/lib/walletPushLink';
import {walletCopy,reasons,transferNote} from './walletPresentation';

const notificationCopy={en:{title:'Wallet notifications',hint:'Latest 100 transfers · refreshes every 20 seconds',empty:'No transfer notifications',read:'Mark all read',details:'Account details'},ar:{title:'إشعارات المحفظة',hint:'آخر ١٠٠ تحويل · تحديث كل ٢٠ ثانية',empty:'لا توجد إشعارات تحويل',read:'تحديد الكل كمقروء',details:'تفاصيل الحساب'},fa:{title:'اعلان‌های والت',hint:'آخرین ۱۰۰ انتقال · تازه‌سازی هر ۲۰ ثانیه',empty:'اعلان انتقال موجود نیست',read:'همه خوانده شد',details:'جزئیات حساب'}};
const L={
 en:{
  userPending:'Awaiting beneficiary approval',userHelp:'Review the owner’s transfer. Your balance changes only after you approve.',reviewAction:'Review transfer',remaining:'Balance after',before:'Before',added:'Added',deducted:'Deducted',unposted:'No balance change',ownerHelp:'Review requests submitted by this wallet holder. Funds move only after your approval.',noRequests:'No pending requests in this direction.',walletIn:'Receive · requests into wallet',walletOut:'Transfer · requests from wallet',recipientHelp:'Your internal wallet transfers are between you and this linked business.',
  title:'Wallet Banking Center',arabic:'مركز المحفظة البنكية',sub:'Internal business wallet with counterparty-approved transfers',
  account:'Wallet Account ID',linked:'Linked Business',active:'Active',currency:'Currency',
  balance:'Available Wallet Balance',pending:'Pending Transfers',received:'Transfers In',sent:'Transfers Out',
  actions:'Quick Actions',transfer:'Transfer',receive:'Receive',statement:'Statement',beneficiaries:'Beneficiaries',
  treasury:'Linked to Owner Treasury',treasurySub:'Approved internal transfers are posted with a linked Treasury movement.',
  recent:'Recent Transactions',all:'View all',payer:'Payer',payee:'Recipient',
  posted:'Posted',rejected:'Rejected',pendingStatus:'Pending Owner Review',note:'Note',today:'Date',
  transferTitle:'Return wallet funds to business',receiveTitle:'Request funds from business',
  transferHelp:'Available balance only. This records a request; no bank payment happens.',
  receiveHelp:'Ask the owner to allocate business Treasury funds into your internal wallet.',
  submit:'Submit for owner approval',amount:'Amount',message:'Reason / reference',cancel:'Cancel',
  reviews:'Transfer Approvals',approve:'Approve & Post',reject:'Reject',approvalNote:'Approval / rejection reason (minimum 8 characters)',
  source:'Owner Treasury account',none:'No activity in this currency',noWallet:'No approved wallet account selected.',
  noSource:'No eligible, same-currency Treasury account exists.',insufficient:'Please confirm available Treasury balance before approving.',
  select:'Select account',accounts:'Wallet accounts',ownerInfo:'Select a person to review their wallet and pending transactions.',
  bankNotice:'This is an internal ERP ledger, not a bank account or external payment system. Old loans and custody stay archived, never added to spendable funds.',
  processing:'Processing…',refresh:'Refresh',error:'Unable to load verified wallet records. No balance is assumed.',success:'The request was submitted.',reviewed:'Transfer review completed.',currencySafe:'Each currency is accounted for separately.',copy:'Copy internal wallet ID',empty:'No personal wallets yet. Add/approve a person in membership management.',
  waiting:'Awaiting verification',reason:'Explain the transfer',activeAccount:'Selected wallet account',postedOnce:'Each approval creates one linked Treasury transaction and two balancing wallet entries.',
 },
 ar:{
  userPending:'بانتظار موافقة المستفيد',userHelp:'راجع تحويل المالك. لا يتغير رصيدك إلا بعد موافقتك.',reviewAction:'مراجعة التحويل',remaining:'الرصيد بعد',before:'قبل',added:'مضاف',deducted:'مخصوم',unposted:'لا تغيير في الرصيد',ownerHelp:'راجع طلبات صاحب المحفظة. لا تتحرك الأموال إلا بعد موافقتك.',noRequests:'لا توجد طلبات معلقة بهذا الاتجاه.',walletIn:'استلام · طلبات واردة للمحفظة',walletOut:'تحويل · طلبات صادرة من المحفظة',recipientHelp:'التحويلات الداخلية بينك وبين المنشأة المرتبطة.',
  title:'مركز المحفظة البنكية',arabic:'Wallet Banking Center',sub:'محفظة داخلية للأشخاص المعتمدين وتحويلات بموافقة الطرف الآخر',
  account:'رقم حساب المحفظة',linked:'المنشأة المرتبطة',active:'نشط',currency:'العملة',
  balance:'الرصيد المتاح بالمحفظة',pending:'التحويلات قيد المعالجة',received:'التحويلات الواردة',sent:'التحويلات الصادرة',
  actions:'إجراءات سريعة',transfer:'تحويل',receive:'استلام',statement:'كشف الحساب',beneficiaries:'المستفيدون',
  treasury:'مرتبطة بخزينة المالك',treasurySub:'تُرحل التحويلات المعتمدة داخلياً مع حركة خزينة مرتبطة.',
  recent:'أحدث المعاملات',all:'عرض الكل',payer:'من حساب',payee:'إلى حساب',
  posted:'تم الترحيل',rejected:'مرفوض',pendingStatus:'بانتظار موافقة المالك',note:'ملاحظة',today:'التاريخ',
  transferTitle:'إعادة الرصيد إلى المنشأة',receiveTitle:'طلب رصيد من المنشأة',
  transferHelp:'في حدود الرصيد المتاح؛ هذا طلب وليس تحويلاً بنكياً خارجياً.',
  receiveHelp:'اطلب تخصيص أموال من خزينة المالك إلى محفظتك الداخلية.',
  submit:'إرسال للموافقة',amount:'المبلغ',message:'السبب / المرجع',cancel:'إلغاء',
  reviews:'اعتماد التحويلات',approve:'اعتماد وترحيل',reject:'رفض',approvalNote:'سبب الاعتماد أو الرفض (٨ أحرف على الأقل)',
  source:'حساب خزينة المالك',none:'لا معاملات بهذه العملة',noWallet:'لم يُحدد حساب محفظة معتمد.',
  noSource:'لا يوجد حساب خزينة مؤهل بهذه العملة.',insufficient:'تحقق من توفر رصيد الخزينة قبل الاعتماد.',
  select:'اختر الحساب',accounts:'حسابات المحفظة',ownerInfo:'اختر شخصاً لمراجعة محفظته والتحويلات المعلقة.',
  bankNotice:'دفتر داخلي في ERP، ليس حساباً بنكياً أو نظام دفع خارجي. القروض والعهد القديمة مؤرشفة ولا تدخل في الرصيد المتاح.',
  processing:'جاري التنفيذ…',refresh:'تحديث',error:'تعذر قراءة المحفظة الموثقة. لن نفترض رصيداً صفرياً.',success:'تم إرسال الطلب.',reviewed:'اكتملت مراجعة التحويل.',currencySafe:'تُحاسب كل عملة على حدة.',copy:'نسخ المعرف الداخلي',empty:'لا توجد محفظة شخصية. أضف أو اعتمد عضوية الشخص أولاً.',
  waiting:'بانتظار التحقق',reason:'سبب التحويل',activeAccount:'الحساب المختار',postedOnce:'كل اعتماد ينتج حركة خزينة واحدة وقيدين متوازنين في المحفظة.',
 },
 fa:{
  userPending:'منتظر تأیید مستفید',userHelp:'معاملۀ اونر را بررسی کنید. موجودی فقط پس از تأیید شما تغییر می‌کند.',reviewAction:'بررسی معامله',remaining:'مانده پس از معامله',before:'موجودی قبلی',added:'اضافه‌شده',deducted:'کسرشده',unposted:'بدون تغییر موجودی',ownerHelp:'درخواست‌های صاحب والت را بررسی کنید. وجه پس از تأیید شما ثبت می‌شود.',noRequests:'در این جهت درخواست در انتظار نیست.',walletIn:'دریافت · درخواست‌های ورودی والت',walletOut:'انتقال · درخواست‌های خروجی والت',recipientHelp:'انتقال‌های داخلی والت میان شما و این کسب‌وکار انجام می‌شود.',
  title:'مرکز بانکداری والت',arabic:'Wallet Banking Center',sub:'والت داخلی با تأیید طرف مقابل برای انتقال‌ها',
  account:'شناسه حساب والت',linked:'بیزنس مرتبط',active:'فعال',currency:'ارز',
  balance:'موجودی قابل‌استفاده والت',pending:'انتقال‌های در انتظار',received:'انتقال‌های ورودی',sent:'انتقال‌های خروجی',
  actions:'عملیات سریع',transfer:'انتقال',receive:'دریافت',statement:'صورت‌حساب',beneficiaries:'حساب‌های اشخاص',
  treasury:'مرتبط به خزانه اونر',treasurySub:'انتقال داخلی پس از تأیید طرف مقابل با یک حرکت خزانه مرتبط ثبت می‌شود.',
  recent:'آخرین معاملات',all:'نمایش همه',payer:'از حساب',payee:'به حساب',
  posted:'ثبت قطعی',rejected:'ردشده',pendingStatus:'منتظر تأیید اونر',note:'یادداشت',today:'تاریخ',
  transferTitle:'برگشت موجودی والت به کسب‌وکار',receiveTitle:'درخواست دریافت وجه از بیزنس',
  transferHelp:'فقط تا موجودی قابل‌استفاده. این درخواست است؛ پول به بانک بیرونی انتقال نمی‌یابد.',
  receiveHelp:'از اونر بخواهید از خزانه، به حساب والت داخلی‌تان وجه اختصاص دهد.',
  submit:'ارسال برای تأیید اونر',amount:'مبلغ',message:'دلیل / مرجع',cancel:'انصراف',
  reviews:'تأیید انتقال‌ها',approve:'تأیید و ثبت قطعی',reject:'رد درخواست',approvalNote:'دلیل تأیید یا رد (حداقل ۸ حرف)',
  source:'حساب خزانه اونر',none:'برای این ارز معامله‌ای نیست',noWallet:'حساب والت تأییدشده انتخاب نشده است.',
  noSource:'حساب خزانه مناسب با همین ارز موجود نیست.',insufficient:'پیش از تأیید، موجودی خزانه را بررسی کنید.',
  select:'انتخاب حساب',accounts:'حساب‌های والت',ownerInfo:'شخص موردنظر را برای بررسی موجودی و درخواست‌هایش انتخاب کنید.',
  bankNotice:'این یک دفتر داخلی ERP است، نه حساب بانکی یا سیستم پرداخت خارجی. قرض و امانت قدیمی فقط در آرشیو محفوظ‌اند و به موجودی قابل‌مصرف تبدیل نمی‌شوند.',
  processing:'در حال اجرا…',refresh:'تازه‌سازی',error:'خواندن اطلاعات معتبر والت ناموفق شد؛ موجودی فرضی نشان داده نمی‌شود.',success:'درخواست ثبت شد.',reviewed:'بررسی معامله انجام شد.',currencySafe:'هر ارز حساب جداگانه دارد.',copy:'کاپی شناسه والت',empty:'هنوز والت شخصی نیست. ابتدا عضویت شخص را اضافه یا تأیید کنید.',
  waiting:'منتظر تأیید',reason:'دلیل انتقال',activeAccount:'حساب انتخاب‌شده',postedOnce:'هر تأیید یک حرکت خزانه و دو سطر مالی متوازن ثبت می‌کند.',
 }
};
const num=(v,lang)=>new Intl.NumberFormat(lang==='ar'?'ar-SA':lang==='fa'?'fa-AF':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)||0);
export default function WalletBankingCenter({person=null,owner=false,lang='en',onBeneficiaries=undefined,headerControl=null,onOwnerTransfer=undefined,initialCurrency='SAR',initialRequestId=null}){
 const t=L[lang]||L.en,extra=walletCopy[lang]||walletCopy.en,client=useQueryClient();
 const nt=notificationCopy[lang]||notificationCopy.en;
 const [notificationsOpen,setNotificationsOpen]=useState(false),[seen,setSeen]=useState(()=>new Set()),[focusedTransaction,setFocusedTransaction]=useState(null);
 const eventKey=r=>`${r.id}:${r.status}`;
 const actionRef=useRef(null);
 const [actionVersion,setActionVersion]=useState(0),[pendingKind,setPendingKind]=useState(null);
 useEffect(()=>{if(actionVersion){actionRef.current?.scrollIntoView?.({behavior:'smooth',block:'start'});actionRef.current?.focus?.({preventScroll:true});}},[actionVersion]);
 const [reasonId,setReasonId]=useState('funding');
 const [currency,setCurrency]=useState(initialCurrency||'SAR'),[panel,setPanel]=useState('home'),[kind,setKind]=useState('fund_wallet');
 const [amount,setAmount]=useState(''),[note,setNote]=useState(''),[requestId,setRequestId]=useState(()=>crypto.randomUUID()),[reviewId,setReviewId]=useState(null),[reviewNote,setReviewNote]=useState(''),[treasuryId,setTreasuryId]=useState('');
 const [message,setMessage]=useState(''),[reviewError,setReviewError]=useState('');
 const query=useQuery({queryKey:['erp-bank-wallet',person?.id],enabled:!!person?.id,
  queryFn:async()=>{
   const {data,error}=await supabase.rpc('erp_bank_wallet_dashboard',{p_person:person.id,p_limit:100});
   if(error)throw error;
   if(!data||!Array.isArray(data.currencies)||!Array.isArray(data.transactions))throw Error('WALLET_INCOMPLETE_SNAPSHOT');
   return data;
  },staleTime:10000,refetchInterval:20000});
 const currencies=useMemo(()=>[...new Set([initialCurrency||'SAR','SAR',...(query.data?.currencies||[]).map(x=>x.currency),...(query.data?.transactions||[]).map(x=>x.currency)])], [query.data,initialCurrency]);
 const activeCurrency=currencies.includes(currency)?currency:currencies[0]||'SAR';
 // Funding sources must use the same authoritative posted balance calculation
 // as the owner approval RPC; opening_balance alone is often zero in legacy data.
 const accounts=useQuery({queryKey:['erp-bank-wallet-treasury',person?.restaurant_id,activeCurrency],
  enabled:owner&&!!person?.restaurant_id&&!!activeCurrency,
  queryFn:async()=>{
   const {data,error}=await supabase.rpc('erp_bank_wallet_owner_funding_accounts',{
    p_restaurant:person.restaurant_id,p_currency:activeCurrency
   });
   if(error)throw error;
   if(!Array.isArray(data)||data.some(a=>!a.id||a.currency!==activeCurrency||!Number.isFinite(Number(a.available_balance))))throw Error('WALLET_FUNDING_SNAPSHOT_INVALID');
   return data;
  },staleTime:10000,refetchInterval:15000});
 const current=(query.data?.currencies||[]).find(x=>x.currency===activeCurrency);
 const linked=useQuery({queryKey:['erp-wallet-push-record',initialRequestId],queryFn:()=>walletPushRecord(initialRequestId),enabled:!!initialRequestId&&!!person?.id,retry:false});
 const linkedRecord=linked.data?.person_id===person?.id?linked.data:null;
 const recent=query.data?.transactions||[];
 const transactions=(linkedRecord&&!recent.some(r=>r.id===linkedRecord.id)?[linkedRecord,...recent]:recent).filter(x=>x.currency===activeCurrency);
 const pendingRequests=(query.data?.pending_requests||transactions).filter(r=>r.status==='pending'&&r.currency===activeCurrency);
 const canReviewRequest=r=>r?.status==='pending'&&(owner?!r.initiated_by_owner:!!r.initiated_by_owner);
 const pending=pendingRequests.filter(x=>x.status==='pending'&&(!pendingKind||x.kind===pendingKind));
 const selectedRequest=pendingRequests.find(x=>x.id===reviewId&&x.status==='pending');
 const eligible=(accounts.data||[]).filter(x=>x.currency===activeCurrency);
 const selectedTreasury=eligible.find(x=>x.id===treasuryId);
 const sufficientForFunding=!!selectedRequest&&selectedRequest.kind!=='fund_wallet'||(!!selectedTreasury&&Number(selectedTreasury.available_balance)>=Number(selectedRequest?.amount));
 const invalidate=async()=>{await Promise.all([client.invalidateQueries({queryKey:['erp-bank-wallet',person?.id]}),client.invalidateQueries({queryKey:['erp-wallet-push-record']}),client.invalidateQueries({queryKey:['erp-wallet-trend',person?.id]}),client.invalidateQueries({queryKey:['erp-owner-wallet',person?.restaurant_id]}),client.invalidateQueries({queryKey:['erp-owner-wallet-timeline',person?.restaurant_id]})]);};
 const request=useMutation({mutationFn:async()=>{
   const raw=Number(amount);
   if(!/^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,2})?$/.test(amount)||!Number.isFinite(raw)||raw<=0||raw>10000000)throw Error('INVALID_AMOUNT');
   const {error}=await supabase.rpc('erp_bank_wallet_request',{
    p_person:person.id,p_kind:kind,p_amount:raw,p_currency:activeCurrency,
    p_request_id:requestId,p_note:transferNote(reasonId,note,lang,kind)
   });if(error)throw error;
  },onSuccess:async()=>{setAmount('');setNote('');setRequestId(crypto.randomUUID());setPanel('home');setMessage(t.success);await invalidate();},
   onError:e=>setMessage(e?.message||t.error)});
 const review=useMutation({mutationFn:async (/** @type {boolean} */ approved)=>{
   const {error}=await supabase.rpc('erp_bank_wallet_review',{
    p_request_id:reviewId,p_approve:approved,p_treasury_account:approved&&owner?treasuryId:null,
    p_review_note:reviewNote.trim()
   });if(error)throw error;
  },onSuccess:async()=>{setReviewError('');setReviewId(null);setReviewNote('');setTreasuryId('');setPanel('home');setMessage(t.reviewed);await Promise.all([invalidate(),client.invalidateQueries({queryKey:['erp-bank-wallet-treasury',person?.restaurant_id]})]);},
   onError:e=>{setReviewError(e?.message||t.error);setMessage('');}});
 const submit=()=>{
   setMessage('');request.mutate();
 };
 const selectReview=r=>{setReviewId(r.id);setReviewNote('');setTreasuryId('');setReviewError('');setMessage('');setPanel('review');setActionVersion(v=>v+1);};
 const start=next=>{
  if(owner&&onOwnerTransfer&&(next==='transfer'||next==='receive')){onOwnerTransfer(next==='transfer'?'fund_wallet':'return_to_owner',activeCurrency);return;}

  setFocusedTransaction(null);setMessage('');setReviewId(null);setPendingKind(null);setRequestId(crypto.randomUUID());
  if(next==='transfer'||next==='receive'){
   setKind(next==='transfer'?'return_to_owner':'fund_wallet');
   setReasonId(next==='transfer'?'return':'funding');setNote('');
   if(owner)setPendingKind(next==='transfer'?'return_to_owner':'fund_wallet');
  }
  setPanel(owner&&(next==='transfer'||next==='receive')?'pending':next);
  setActionVersion(v=>v+1);
 };
 const displayParty=value=>value?.startsWith('WLT-')?(query.data?.person_name||person?.name):value;

 const loaded=!query.isPending&&!query.isError;
 const canSubmit=loaded&&!!person?.id&&!owner&&amount!==''&&Number(amount)>0&&!request.isPending&&(reasonId!=='other'||!!note.trim());
 const canApprove=loaded&&canReviewRequest(selectedRequest)&&reviewNote.trim().length>=8&&!review.isPending&&(!owner||(!accounts.isFetching&&!accounts.isError&&!!selectedTreasury&&sufficientForFunding));
 const canReject=loaded&&canReviewRequest(selectedRequest)&&reviewNote.trim().length>=8&&!review.isPending;
 const status=r=>r.status==='posted'?t.posted:r.status==='rejected'?t.rejected:r.initiated_by_owner?t.userPending:t.pendingStatus;
 const direction=r=>r.kind==='fund_wallet'?'incoming':'outgoing';
 const openedRequest=useRef(null);
 useEffect(()=>{if(!linkedRecord||openedRequest.current===linkedRecord.id)return;openedRequest.current=linkedRecord.id;setCurrency(linkedRecord.currency);if(canReviewRequest(linkedRecord))selectReview(linkedRecord);else{setPanel('statement');setFocusedTransaction(linkedRecord.id);setActionVersion(v=>v+1);}},[linkedRecord]);
 return <section dir={lang==='en'?'ltr':'rtl'} className="mx-auto max-w-6xl min-w-0 space-y-3 pb-20 sm:space-y-4">
   <header className="flex min-w-0 items-center gap-2 px-1 py-1 text-slate-950">
     {!headerControl&&<Wallet className="size-6 shrink-0 text-blue-300"/>}
     <h1 className={headerControl?"sr-only":"min-w-0 flex-1 break-words text-base font-black"}>{t.title}</h1>
     {headerControl}
     <button type="button" aria-label={nt.title} aria-expanded={notificationsOpen} aria-controls="wallet-notifications" onClick={()=>setNotificationsOpen(x=>!x)} className="relative grid size-11 shrink-0 place-items-center rounded-xl border bg-white text-blue-900"><Bell className="size-5"/>{loaded&&transactions.some(r=>!seen.has(eventKey(r)))&&<span className="absolute -end-1 -top-1 rounded-full bg-rose-600 px-1.5 text-xs font-bold text-white">{transactions.filter(r=>!seen.has(eventKey(r))).length}</span>}</button>
   </header>
   {!person?<p className="rounded-2xl border bg-white p-5 text-center text-sm">{t.noWallet}</p>:<>
     {query.isError&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{t.error}<Button variant="outline" size="sm" className="ms-2" onClick={()=>query.refetch()}>{t.refresh}</Button></div>}
     <div aria-label={t.balance} aria-busy={query.isPending} className="min-w-0 overflow-hidden rounded-2xl border border-blue-900/20 bg-gradient-to-br from-slate-900 to-blue-950 text-white shadow-md">
       <div className="p-4 sm:p-5">
         <div className="flex min-w-0 items-center gap-3">
           <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/10"><Wallet aria-hidden="true" className="size-5 text-blue-200"/></span>
           <p dir="auto" className="min-w-0 flex-1 break-words text-sm font-bold">{query.data?.person_name||person.name}</p>
           <span dir="ltr" translate="no" className="shrink-0 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-bold tracking-wide">{activeCurrency}</span>
         </div>
         <p className="mt-4 text-xs font-semibold text-slate-300">{t.balance}</p>
         <strong dir="ltr" className="mt-1 block break-words text-start text-3xl font-black leading-tight tabular-nums sm:text-4xl">{loaded?num(current?.balance??0,lang):'—'}</strong>
         <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/15 pt-3 text-[11px] text-slate-300">
           <span>{extra.allTime}</span><span dir="ltr" translate="no">{activeCurrency}</span>
         </div>
         <div className="mt-2 grid grid-cols-2 gap-2">
           {[[t.received,current?.transfers_in,ArrowDownLeft,'text-emerald-300','bg-emerald-400/10'],[t.sent,current?.transfers_out,ArrowUpRight,'text-rose-300','bg-rose-400/10']].map(([label,value,Icon,color,background])=><button key={label} type="button" onClick={()=>start('statement')} className={`min-w-0 rounded-xl border border-white/10 p-3 text-start transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${background}`}>
             <span className="flex items-start gap-1.5 text-xs leading-5 text-slate-200"><Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${color}`}/><span>{label}</span></span>
             <strong dir="ltr" className={`mt-1 block break-words text-start text-lg font-bold tabular-nums ${color}`}>{loaded?num(value??0,lang):'—'}</strong>
           </button>)}
         </div>
       </div>
       <button type="button" onClick={()=>start('pending')} className="flex min-h-12 w-full flex-wrap items-center gap-x-2 gap-y-1 border-t border-white/10 bg-white/5 px-4 py-3 text-start text-xs hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-white sm:px-5">
         <Clock3 aria-hidden="true" className="size-4 shrink-0 text-amber-300"/><span className="min-w-0 flex-1 text-slate-200">{t.pending}</span>
         <strong dir="ltr" className="max-w-full break-words font-bold tabular-nums text-amber-200">{loaded?num(current?.pending_amount??0,lang):'—'} <span translate="no">{activeCurrency}</span></strong>
       </button>
     </div>
     {!owner&&loaded&&pendingRequests.some(canReviewRequest)&&<button type="button" onClick={()=>start('pending')} className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-start text-sm font-bold text-amber-900"><span>{t.userPending} · {pendingRequests.filter(canReviewRequest).length}</span><span>{t.reviewAction}</span></button>}
     <details className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
       <summary className="cursor-pointer text-sm font-bold">{nt.details} · {query.data?.person_name||person.name}</summary>
       <div className="flex min-w-0 flex-wrap items-center gap-3">
         <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100 text-blue-950"><Users className="size-7"/></span>
         <div className="min-w-0 flex-1">
           <p dir="auto" className="break-words text-xl font-black text-slate-950">{query.data?.person_name||person.name}</p>
           <p className="mt-1 text-xs font-semibold text-emerald-700">{loaded?(current?.status==='active'||!current?t.active:current.status):t.waiting}</p>
           <p className="mt-2 text-xs text-slate-600">{t.account}</p>
           <div className="flex min-w-0 items-center gap-1.5">
             <span dir="ltr" title={query.data?.account_reference} className="min-w-0 font-mono text-xs font-bold text-blue-900">{query.data?.account_reference?`${query.data.account_reference.slice(0,8)}…${query.data.account_reference.slice(-4)}`:'…'}</span>
             {query.data?.account_reference&&<button aria-label={t.copy} title={t.copy} type="button" className="grid size-9 shrink-0 place-items-center rounded-lg text-blue-600" onClick={()=>navigator.clipboard?.writeText(query.data.account_reference)}><Copy className="size-4"/></button>}
           </div>
         </div>
       </div>
       <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t pt-3">
         <div className="min-w-0"><p className="flex items-center gap-1.5 text-xs text-slate-600"><Building2 className="size-4"/>{t.linked}</p><strong dir="auto" className="mt-1 block break-words text-sm font-black text-slate-900">{query.data?.business_name||person.business||'…'}</strong></div>
         <label className="text-xs font-bold text-slate-600">{t.currency}
           <select aria-label={t.currency} className="mt-1 block min-h-11 rounded-xl border bg-white px-3 text-sm font-black text-slate-900" value={activeCurrency} onChange={e=>{setCurrency(e.target.value);setPanel('home');}}>{currencies.map(c=><option key={c} value={c}>{c}</option>)}</select>
         </label>
       </div>
     </details>
     <div className="min-w-0 rounded-2xl border bg-white p-3.5 shadow-sm sm:p-5">
       <h2 className="text-lg font-black text-slate-950">{t.actions}</h2>
       <div className="mt-3 grid grid-cols-4 gap-2">
         {[
           {key:'transfer',icon:Send,active:'bg-slate-50 text-blue-950'},
           {key:'receive',icon:ArrowDownLeft,active:'bg-emerald-50 text-emerald-700'},
           {key:'statement',icon:FileText,active:'bg-slate-50 text-blue-950'},
           {key:'beneficiaries',icon:Users,active:'bg-slate-50 text-blue-950'},
         ].map(({key,icon:Icon,active})=><button key={key} type="button" onClick={()=>key==='beneficiaries'&&onBeneficiaries?onBeneficiaries():start(key)} className={'flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl p-2 text-center text-xs font-black leading-5 '+active}>
           <span className="grid size-11 place-items-center rounded-full bg-white/80"><Icon className="size-5"/></span><span className="break-words">{t[key]}</span>
         </button>)}
       </div>
     </div>
     {notificationsOpen&&<section id="wallet-notifications" className="rounded-2xl border bg-white p-3" aria-label={nt.title}>
       <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-black">{nt.title}</h2><Button variant="ghost" onClick={()=>setSeen(new Set(transactions.map(eventKey)))}>{nt.read}</Button></div>
       <p className="mb-2 text-xs text-slate-500">{nt.hint}</p>
       {query.isPending?<p role="status">{t.processing}</p>:query.isError?<p role="alert">{t.error}</p>:!transactions.length?<p>{nt.empty}</p>:<div className="max-h-80 overflow-y-auto divide-y">{transactions.map(r=><button key={eventKey(r)} type="button" className={'block w-full rounded-lg p-3 text-start text-sm '+(seen.has(eventKey(r))?'text-slate-600':'bg-blue-50 font-bold text-blue-950')} onClick={()=>{setSeen(prev=>new Set([...prev,eventKey(r)]));setNotificationsOpen(false);setCurrency(r.currency);if(canReviewRequest(r))selectReview(r);else{setPanel('statement');setFocusedTransaction(r.id);setActionVersion(v=>v+1);}}}>
         <span className="block">{status(r)} · {r.kind==='fund_wallet'?t.received:t.sent}</span><span dir="ltr">{num(r.amount,lang)} {r.currency}</span><span className="ms-2 text-xs">{new Date(r.posted_at||r.created_at).toLocaleDateString(lang==='en'?'en-GB':lang==='ar'?'ar-SA':'fa-IR')}</span>
       </button>)}</div>}
     </section>}
     <div ref={actionRef} tabIndex={-1} className="scroll-mt-44 space-y-3 rounded-2xl focus:outline-none" aria-live="polite">
     {message&&<p role="status" className="rounded-xl border bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
     {(panel==='transfer'||panel==='receive')&&!owner&&<div className="space-y-3 rounded-2xl border border-blue-200 bg-white p-4 shadow-sm">
       <h3 className="text-lg font-black">{panel==='transfer'?t.transferTitle:t.receiveTitle}</h3>
       <p className="text-xs leading-5 text-slate-600">{panel==='transfer'?t.transferHelp:t.receiveHelp}</p>
       <label className="block text-xs font-bold">{t.amount}
         <Input type="number" inputMode="decimal" min="0.01" max="10000000" step="0.01" value={amount} disabled={request.isPending} onChange={e=>{setAmount(e.target.value);setRequestId(crypto.randomUUID());}} className="mt-1 h-12"/>
       </label>
       <label className="block text-xs font-bold">{extra.reason}
         <select disabled={request.isPending} value={reasonId} onChange={e=>{setReasonId(e.target.value);setRequestId(crypto.randomUUID());}} className="mt-1 min-h-12 w-full min-w-0 rounded-xl border bg-white px-3 text-base">{reasons.filter(r=>!r.kind||r.kind===kind).map(r=><option key={r.id} value={r.id}>{r[lang]||r.en}</option>)}</select>
       </label>
       <p dir="auto" className="rounded-xl bg-slate-50 p-3 text-sm font-semibold text-slate-700">{reasons.find(r=>r.id===reasonId)?.[lang]||reasons.find(r=>r.id===reasonId)?.en}</p>
       <label className="block text-xs font-bold">{extra.details}
         <Textarea disabled={request.isPending} rows={2} maxLength={400} value={note} onChange={e=>{setNote(e.target.value);setRequestId(crypto.randomUUID());}} className="mt-1 text-base"/>
       </label>
       {reasonId==='other'&&!note.trim()&&<p className="text-xs text-amber-800">{extra.otherRequired}</p>}
       <div className="flex gap-2"><Button type="button" disabled={!canSubmit} onClick={submit} className="min-h-11 flex-1">{request.isPending?t.processing:t.submit}</Button><Button variant="outline" type="button" onClick={()=>setPanel('home')}>{t.cancel}</Button></div>
     </div>}
     {panel==='review'&&canReviewRequest(selectedRequest)&&<div className="space-y-3 rounded-2xl border border-orange-200 bg-white p-4">
       <h3 className="font-black">{t.reviews}</h3>
       <p className="text-xs">{displayParty(selectedRequest.payer)} → {displayParty(selectedRequest.payee)} · {num(selectedRequest.amount,lang)} {selectedRequest.currency}</p>
       <p dir="auto" className="break-words rounded-xl bg-slate-50 p-3 text-sm">{selectedRequest.note}</p>
       {!owner&&<p className="text-sm text-amber-800">{t.userHelp}</p>}
       {owner&&<>
       <label className="block text-xs font-bold">{t.source}
         <select value={treasuryId} onChange={e=>setTreasuryId(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border p-2">
           <option value="">{t.select}</option>
           {eligible.filter(x=>x.currency===selectedRequest.currency).map(x=><option key={x.id} value={x.id} disabled={selectedRequest.kind==='fund_wallet'&&Number(x.available_balance)<Number(selectedRequest.amount)}>{x.account_name} · {new Intl.NumberFormat(lang==='ar'?'ar-SA':lang==='fa'?'fa-AF':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(x.available_balance))} {x.currency}</option>)}
         </select>
       </label>
       {accounts.isPending&&<p role="status" className="text-xs text-slate-600">{t.processing}</p>}
       {accounts.isError&&<p role="alert" className="text-xs text-rose-700">{t.error} <Button type="button" variant="outline" size="sm" onClick={()=>accounts.refetch()}>{t.refresh}</Button></p>}
       {accounts.isSuccess&&!eligible.length&&<p className="text-xs text-orange-700">{t.noSource}</p>}
       {selectedTreasury&&<p className="rounded-lg bg-blue-50 p-2 text-xs font-semibold text-blue-950">{selectedTreasury.account_name} · {new Intl.NumberFormat(lang==='ar'?'ar-SA':lang==='fa'?'fa-AF':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(selectedTreasury.available_balance))} {selectedTreasury.currency}</p>}
       {accounts.isSuccess&&selectedRequest.kind==='fund_wallet'&&eligible.every(a=>Number(a.available_balance)<Number(selectedRequest.amount))&&<p role="alert" className="text-xs text-amber-800">{t.insufficient}</p>}
       {accounts.isSuccess&&selectedTreasury&&!sufficientForFunding&&<p role="alert" className="text-xs text-amber-800">{t.insufficient}</p>}
       </>}
       <label className="block text-xs font-bold">{t.approvalNote}
         <Textarea rows={2} maxLength={500} value={reviewNote} onChange={e=>setReviewNote(e.target.value)} className="mt-1"/>
       </label>
       {reviewNote.trim().length<8&&<p className="text-xs font-semibold text-amber-800">{t.approvalNote}</p>}
       <p className="text-xs text-slate-600">{t.postedOnce}</p>
       {reviewError&&<p role="alert" aria-live="assertive" className="break-words rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-800">{reviewError}</p>}
       <div className="flex flex-wrap gap-2"><Button type="button" disabled={!canApprove} aria-busy={review.isPending} onClick={()=>{setReviewError('');review.mutate(true);}} className="min-h-11 bg-emerald-700">{review.isPending?t.processing:t.approve}</Button><Button type="button" variant="destructive" disabled={!canReject} aria-busy={review.isPending} onClick={()=>{setReviewError('');review.mutate(false);}} className="min-h-11">{t.reject}</Button><Button type="button" variant="outline" onClick={()=>setPanel('home')}>{t.cancel}</Button></div>
     </div>}
     {panel==='beneficiaries'&&<div className="rounded-2xl border bg-white p-4">
       <h2 className="font-bold">{t.beneficiaries}</h2><p className="mt-2 text-sm text-slate-600">{t.recipientHelp}</p>
       <p dir="auto" className="mt-3 font-bold">{query.data?.business_name||person.business||'—'}</p>
       <Button className="mt-3" onClick={()=>start('transfer')}>{t.transfer}</Button>
     </div>}
     {panel==='pending'&&owner&&<div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm">
       <h2 className="font-bold">{pendingKind==='fund_wallet'?t.walletIn:pendingKind==='return_to_owner'?t.walletOut:t.reviews}</h2>
       <p className="mt-1 text-slate-600">{t.ownerHelp}</p>
     </div>}
     <section className="min-w-0 rounded-2xl border bg-white shadow-sm">
       <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
         <h2 className="text-lg font-black text-slate-950">{panel==='pending'?t.reviews:panel==='statement'?t.statement:t.recent}</h2>
         <Button variant="ghost" onClick={()=>{start(panel==='statement'?'home':'statement');}}>{panel==='statement'?t.cancel:t.all}<ArrowRight className="ms-1 size-4"/></Button>
       </div>
       {query.isPending?<p className="p-4 text-sm text-slate-500">{t.processing}</p>:
        loaded&&!(panel==='pending'?pending:transactions.filter(r=>!focusedTransaction||r.id===focusedTransaction).slice(0,panel==='statement'?100:5)).length?<p className="p-5 text-center text-sm text-slate-600">{panel==='pending'?t.noRequests:t.none}</p>:
        <div className="divide-y">{(panel==='pending'?pending:transactions.filter(r=>!focusedTransaction||r.id===focusedTransaction).slice(0,panel==='statement'?100:5)).map(r=>{
          const incoming=direction(r)==='incoming',isPosted=r.status==='posted';
          return <article key={r.id} className="min-w-0 space-y-1 px-3 py-2.5 sm:px-4">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className={'grid size-8 shrink-0 place-items-center rounded-lg '+(r.status==='pending'?'bg-orange-50 text-orange-700':incoming?'bg-emerald-50 text-emerald-700':'bg-rose-50 text-rose-700')}>
                {r.status==='pending'?<Clock3 className="size-5"/>:incoming?<ArrowDownLeft className="size-5"/>:<ArrowUpRight className="size-5"/>}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <div className="min-w-0 text-xs leading-6"><span dir="auto" className="break-words font-bold text-slate-900">{displayParty(r.payer)}</span><span className="mx-2 text-slate-400">→</span><span dir="auto" className="break-words font-bold text-slate-900">{displayParty(r.payee)}</span></div>
                  <strong dir="ltr" className={'text-start text-sm font-black tabular-nums '+(r.status==='pending'?'text-orange-700':incoming?'text-emerald-700':'text-rose-700')}><span className="sr-only">{isPosted?(incoming?t.added:t.deducted):t.amount} </span>{!isPosted?'':incoming?'+':'−'}{num(r.amount,lang)} {r.currency}</strong>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>{new Date(r.posted_at||r.created_at).toLocaleDateString(lang==='en'?'en-GB':lang==='ar'?'ar-SA':'fa-IR')}</span>
                  <span className={'rounded-lg px-2 py-0.5 font-bold '+(r.status==='pending'?'bg-orange-50 text-orange-700':r.status==='posted'?'bg-emerald-50 text-emerald-700':'bg-rose-50 text-rose-700')}>{status(r)}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                  {isPosted?<>
                    <span className="text-slate-500">{t.before}: <b dir="ltr">{r.balance_before!=null?num(r.balance_before,lang):'—'}</b></span>
                    <span className="font-semibold text-blue-950">{t.remaining}: <b dir="ltr">{r.balance_after!=null?num(r.balance_after,lang):'—'} {r.currency}</b></span>
                  </>:<span className="text-slate-500">{t.unposted}</span>}
                </div>
                {r.note&&<p dir="auto" title={r.note} className="mt-1 line-clamp-1 break-words text-xs text-slate-500">{r.note}</p>}
                {canReviewRequest(r)&&<Button size="sm" variant="outline" onClick={()=>selectReview(r)} className="mt-2 min-h-10">{t.reviews}</Button>}
              </div>
            </div>
          </article>;
        })}</div>}
     </section>
     </div>
     <WalletTrend person={person} currency={activeCurrency} lang={lang}/>
     <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-2xl border bg-white p-4 shadow-sm">
       <span className="grid size-12 shrink-0 place-items-center rounded-full bg-blue-100 text-blue-700"><Landmark className="size-6"/></span>
       <div className="min-w-0 flex-1"><h3 className="text-sm font-black text-slate-900">{t.treasury}</h3><p className="mt-1 text-xs leading-5 text-slate-600">{t.treasurySub}</p></div>
       <span className="flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="size-4"/> ERP</span>
     </div>
     {!owner&&loaded&&<WalletPersonalCategories key={`${person.id}:${activeCurrency}`} person={person} transactions={transactions} lang={lang}/>}
     <p className="flex items-start gap-1.5 rounded-xl border border-blue-100 bg-blue-50/70 p-3 text-xs leading-5 text-blue-950"><ShieldCheck className="mt-0.5 size-4 shrink-0"/>{t.bankNotice} {t.currencySafe}</p>
   </>}
 </section>;
}
