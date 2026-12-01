import React,{useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import {platformOwnerApi} from '@/lib/platformOwnerApi';
import OrganizationDeleteDialog from './OrganizationDeleteDialog';

export default function CleanupOrganizationInventory({lang='en'}){
 const t=(en,ar,fa)=>lang==='ar'?ar:lang==='fa'?fa:en;
 const qc=useQueryClient();
 const [snapshot,setSnapshot]=useState(null),[filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[target,setTarget]=useState(null),[progress,setProgress]=useState(0);
 const history=useQuery({queryKey:['platform-owner','cleanup-history'],queryFn:platformOwnerApi.cleanupHistory,retry:false});
 const scan=useMutation({
  mutationFn:async()=>{
   const items=new Map();let cursor=null,total=0,firstTotal=null,changed=false,scanTime=null;
   for(let page=0;page<5;page++){
    const data=await platformOwnerApi.cleanupOrganizations(cursor);
    if(!Array.isArray(data?.items)||!Number.isSafeInteger(data.total)||data.total<0)throw Error('INVALID_SCAN_RESPONSE');
    if(firstTotal===null){firstTotal=data.total;scanTime=data.scan_time;}else if(firstTotal!==data.total)changed=true;
    total=data.total;
    for(const item of data.items){if(items.has(item.id))changed=true;items.set(item.id,item);}
    setProgress(items.size);
    if(!data.next_cursor){cursor=null;break;}
    if(data.next_cursor===cursor||data.items.length===0)throw Error('INVALID_SCAN_CURSOR');
    cursor=data.next_cursor;
   }
   return {items:[...items.values()],total,scanTime,partial:!!cursor||changed||items.size!==total};
  },
  onMutate:()=>{setSnapshot(null);setProgress(0);},
  onSuccess:setSnapshot,
  onError:()=>setSnapshot(null)
 });
 const eligible=snapshot?.items.filter(x=>x.found&&x.eligible).length??0;
 const blocked=snapshot?.items.filter(x=>x.found&&!x.eligible).length??0;
 const unknown=snapshot?.items.length-eligible-blocked;
 const shown=snapshot?.items.filter(x=>(filter==='all'||(filter==='eligible'?x.found&&x.eligible:!x.eligible))&&[x.name,x.id].some(v=>String(v||'').toLowerCase().includes(search.trim().toLowerCase())))||[];
 const deleted=()=>{
  setSnapshot(null);
  void qc.invalidateQueries({queryKey:['platform-owner']});
  scan.mutate();
 };
 const fmtDate=value=>{try{return new Date(value).toLocaleString(lang==='fa'?'fa':lang==='ar'?'ar':'en',{dateStyle:'medium',timeStyle:'short'});}catch{return '—';}};
 return <div className="space-y-4">
  <div className="space-y-4 rounded-2xl border bg-white p-4 sm:p-6">
   <div className="flex flex-wrap items-start justify-between gap-3">
    <div><h2 className="font-black text-lg">{t('Organization cleanup inventory','جرد تنظيف المنظمات','بررسی پاک‌سازی سازمان‌ها')}</h2><p className="text-sm text-slate-600">{t('Scan up to 100 organizations; deletion always requires a fresh individual safety check.','افحص حتى 100 منظمة؛ يتطلب الحذف فحص أمان فردياً جديداً.','حداکثر ۱۰۰ سازمان در هر اسکن؛ حذف هر سازمان نیازمند بررسی تازه و تأیید جداگانه است.')}</p></div>
    <Button className="min-h-11" disabled={scan.isPending||!!target} onClick={()=>scan.mutate()}>{scan.isPending?t('Scanning…','جارٍ الفحص…','در حال بررسی…'):t('Scan organizations','فحص المنظمات','اسکن سازمان‌ها')}</Button>
   </div>
   {scan.isPending&&<p role="status" className="text-sm">{t('Organizations checked','المنظمات المفحوصة','سازمان بررسی‌شده')}: {progress}</p>}
   {scan.isError&&<p role="alert" className="text-sm text-rose-700">{t('Scan failed. No organization was deleted. Retry the scan.','تعذر الفحص ولم تُحذف أي منظمة. أعد الفحص.','اسکن ناموفق بود. سازمانی حذف نشد؛ دوباره اسکن کنید.')}</p>}
   {snapshot&&<>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
     {[[t('Total organizations','إجمالي المنظمات','کل سازمان‌ها'),snapshot.total],[t('Scanned','تم فحصها','بررسی‌شده'),snapshot.items.length],[t('Eligible','مؤهلة','قابل حذف'),eligible],[t('Protected','محمية','محافظت‌شده'),blocked]].map(([label,n])=><div key={label} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-600">{label}</p><p className="text-2xl font-black tabular-nums">{n}</p></div>)}
    </div>
    <p className="text-xs text-slate-500">{fmtDate(snapshot.scanTime)} · {t('Preview only','معاينة فقط','فقط پیش‌نمایش')}</p>
    {(snapshot.partial||unknown>0)&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{t('Partial or changing inventory; counts refer only to scanned records. No unchecked organization is eligible.','جرد جزئي أو متغير؛ الأعداد تخص السجلات المفحوصة فقط.','اسکن ناقص یا داده در حال تغییر است؛ ارقام فقط مربوط به رکوردهای بررسی‌شده‌اند.')}</p>}
    <div className="grid gap-2 sm:grid-cols-2">
     <input className="min-h-11 min-w-0 rounded-xl border px-3 text-base" type="search" aria-label={t('Search organizations','بحث المنظمات','جستجوی سازمان')} placeholder={t('Name or organization ID','الاسم أو المعرّف','نام یا شناسه سازمان')} value={search} onChange={e=>setSearch(e.target.value)}/>
     <select className="min-h-11 min-w-0 rounded-xl border bg-white px-3 text-base" aria-label={t('Filter eligibility','تصفية الأهلية','فیلتر وضعیت')} value={filter} onChange={e=>setFilter(e.target.value)}>
      <option value="all">{t('All scanned','كل المفحوصة','همه بررسی‌شده')}</option><option value="eligible">{t('Eligible only','المؤهلة فقط','فقط قابل حذف')}</option><option value="protected">{t('Protected / unavailable','محمية / غير متاحة','محافظت‌شده / نامشخص')}</option>
     </select>
    </div>
    <div className="max-h-[30rem] overflow-y-auto space-y-2">
     {shown.map(item=><div key={item.id} className="min-w-0 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 flex-1"><p dir="auto" className="break-words font-bold">{item.name}</p><p dir="ltr" className="break-all text-xs text-slate-500">{item.id}</p></div><span className={'text-xs font-semibold '+(item.eligible?'text-emerald-700':'text-amber-800')}>{item.eligible?t('Eligible','مؤهلة','قابل حذف'):t('Protected','محمية','محافظت‌شده')}</span></div>
      <p className="mt-2 text-xs text-slate-600">{t('Branches','الفروع','شعبات')}: {item.branch_count??'—'}</p>
      {item.blockers?.length>0&&<details className="mt-2 text-xs"><summary className="cursor-pointer font-semibold">{t('Blocking categories','الفئات المانعة','دسته‌های مانع حذف')} ({item.blockers.length})</summary><ul className="mt-2 space-y-1 break-all">{item.blockers.map((b,i)=><li key={i}>{b}</li>)}</ul></details>}
      <Button size="sm" variant="outline" className="mt-2 min-h-10 w-full sm:w-auto" disabled={!item.found||scan.isPending} onClick={()=>setTarget(item)}>{item.eligible?t('Review deletion','مراجعة الحذف','بررسی و حذف'):t('Check again','إعادة التحقق','بررسی مجدد')}</Button>
     </div>)}
     {!shown.length&&<p className="text-sm text-slate-500">{t('No matching scanned organization','لا توجد منظمة مطابقة','سازمان مطابق یافت نشد')}</p>}
    </div>
   </>}
  </div>
  <div className="space-y-3 rounded-2xl border bg-white p-4 sm:p-6">
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-black">{t('Recent cleanup history','سجل التنظيف الأخير','تاریخچه اخیر پاک‌سازی')}</h2><Button size="sm" variant="outline" disabled={history.isFetching} onClick={()=>history.refetch()}>{t('Refresh','تحديث','تازه‌سازی')}</Button></div>
   {history.isLoading?<p className="text-sm">{t('Loading…','جارٍ التحميل…','در حال بارگذاری…')}</p>:history.isError?<p role="alert" className="text-sm text-rose-700">{t('History unavailable','السجل غير متاح','تاریخچه در دسترس نیست')}</p>:!(history.data||[]).length?<p className="text-sm text-slate-500">{t('No cleanup history','لا يوجد سجل تنظيف','سابقه پاک‌سازی موجود نیست')}</p>:<div className="max-h-64 space-y-2 overflow-y-auto">{history.data.map(h=><div key={h.id} className="rounded-lg border p-3 text-xs"><p className="font-bold">{h.action==='organization_deleted'?t('Organization deleted','تم حذف المنظمة','سازمان حذف شد'):t('Disposable records deleted','تم حذف السجلات المؤقتة','رکوردهای کم‌خطر حذف شدند')}</p><p dir="auto" className="break-words">{h.organization_name||h.category||'—'} {h.deleted_total!=null?' · '+h.deleted_total:''}</p><p className="text-slate-500">{fmtDate(h.created_at)}</p>{h.reason&&<p dir="auto" className="break-words">{h.reason}</p>}<p dir="ltr" className="break-all text-slate-500">{h.actor_user_id}</p></div>)}</div>}
  </div>
  {target&&<OrganizationDeleteDialog key={target.id} item={target} lang={lang} onClose={()=>setTarget(null)} onDeleted={deleted}/>}
 </div>;
}
