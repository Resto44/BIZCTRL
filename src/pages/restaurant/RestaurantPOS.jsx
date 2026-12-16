import { completeClosingAmount } from '@/lib/closing/sessionChecks';
import RestaurantCategoryImage from '@/components/restaurant-pos/RestaurantCategoryImage';
import RestaurantPOSProducts,{posProductsCopy} from '@/components/restaurant-pos/RestaurantPOSProducts';
import TouchWorkspace from '@/components/pos-touch/TouchWorkspace';
import {useTouchMode,TouchForm,touchCopy as fixedCopy} from '@/components/pos-touch/TouchPrimitives';
import RestaurantDevices from '@/components/restaurant-pos/RestaurantDevices';
import {customizationCopy} from '@/lib/restaurantCustomization';
import RestaurantCategorySelect from '@/components/restaurant-pos/RestaurantCategorySelect';
import RestaurantFoodPicker from '@/components/restaurant-pos/RestaurantFoodPicker';
import {SERVING_KEYS,servingCopy} from '@/lib/restaurantServingOptions';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChefHat, Monitor, Plus, Printer, RefreshCw, Search, Settings2, ShoppingBag, X } from 'lucide-react';
import { useTenant } from '@/lib/TenantContext';
import { useAuth } from '@/lib/AuthContext';
import { useRole } from '@/lib/RoleContext';
import { useWorkspaceTabActive } from '@/lib/WorkspaceTabVisibilityContext';
import { useLanguage } from '@/lib/LanguageContext';
import { supabase } from '@/api/supabaseClient';
import { useRetailCashier } from '@/hooks/useRetailCashier';
import { subscribeCashierBroadcast } from '@/lib/cashierBroadcast';
import { money, paymentBreakdown, printCashierReceipt } from '@/lib/retailCashier';
import POSCreditCustomerPicker from '@/components/restaurant-pos/POSCreditCustomerPicker';
import { isRestaurantPOSPortal, restaurantRpc, restaurantProductName as nameOf, restaurantBusinessDate, kitchenNextState, parseRecipeRows } from '@/lib/restaurantPOS';
import { restaurantProductCopy } from '@/lib/restaurantProducts';
import { restaurantCopy } from '@/components/restaurant-pos/copy';
import RestaurantDisplayFocus from './RestaurantDisplayFocus';
import {CUSTOMER_DISPLAY_DURATIONS,customerDisplayDurationLabel,displayDurationCopyKey} from '@/lib/restaurantDisplayLinkDuration';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export const panel = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950 sm:p-5';
export const input = 'h-12 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white';
export const button = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold hover:bg-blue-50 disabled:opacity-40 dark:border-slate-700';
export const primary = `${button} border-blue-600 bg-blue-600 text-white hover:bg-blue-700`;
const Field = ({label,children}) => <label className="grid min-w-0 gap-2 text-sm font-semibold">{label}{children}</label>;
const Status = ({fresh,c}) => <span role="status" className={`rounded-full px-3 py-2 text-xs font-bold ${fresh?'bg-emerald-50 text-emerald-700':'bg-amber-50 text-amber-800'}`}>{fresh?c.live:c.offline}</span>;

export function useRestaurantWorkspace(tenant,branch,date,active=true) {
 const q=useQuery({queryKey:['restaurant-pos',tenant,branch,date],enabled:active&&Boolean(tenant),queryFn:()=>restaurantRpc('pos_workspace',{p_restaurant_id:tenant,p_branch_id:branch||null,p_date:date}),refetchInterval:active?5000:false,retry:1});
 useEffect(()=>{if(!tenant||!active)return;let timer;const off=subscribeCashierBroadcast(supabase,`restaurant-pos:${tenant}`,s=>{if(['changed','SUBSCRIBED'].includes(s)){clearTimeout(timer);timer=setTimeout(()=>void q.refetch(),200);}});return()=>{off();clearTimeout(timer);};},[tenant,active,q.refetch]);
 return q;
}

export function Setup({tenant,branch,c,close,refresh,initial=null,menuOnly=false}) {
 const {lang}=useLanguage();const labels=restaurantProductCopy(lang);const serving=servingCopy(lang);
 const workspaceTabActive=useWorkspaceTabActive();
 const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const [form,setForm]=useState(()=>({id:crypto.randomUUID(),product_id:'',name:'',name_ar:'',name_fa:'',image_url:'',price:'',tax_rate:'0',category_id:'',category:'Food',station:'Kitchen',stock_mode:'recipe',active:true,option_group:'',option_key:'',...initial,confirm_untracked:false}));
 const [recipe,setRecipe]=useState(()=>initial?.recipe?.length?initial.recipe:[{inventory_id:'',quantity:''}]);
 const data=useQuery({queryKey:['restaurant-pos-setup',tenant,branch],queryFn:()=>restaurantRpc('pos_catalog',{p_restaurant_id:tenant,p_branch_id:branch,p_search:''}),enabled:Boolean(tenant&&branch)});
 const set=(key,value)=>setForm(s=>({...s,[key]:value}));
 const submit=async(command,payload)=>{setBusy(true);setError('');try{await restaurantRpc('pos_setup',{p_restaurant_id:tenant,p_branch_id:branch,p_command:command,p_payload:payload});await refresh();if(command==='menu')close();}catch(e){setError(e.message);}finally{setBusy(false);}};
 // Cached Owner tabs keep the Setup component's draft state. This Radix
 // portal must be invisible and non-modal when a different tab is active.
 return <Dialog open={workspaceTabActive} onOpenChange={v=>{if(!v&&!busy&&workspaceTabActive)close();}}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{menuOnly?labels.setup:c.setup}</DialogTitle><DialogDescription>{labels.recipeHint}</DialogDescription></DialogHeader>

  <form className="grid gap-4 border-t pt-4" onSubmit={e=>{e.preventDefault();try{void submit('menu',{...form,price:Number(form.price),tax_rate:Number(form.tax_rate),recipe:parseRecipeRows(recipe)});}catch(e){setError(e.message);}}}>
   <div className="grid gap-3 sm:grid-cols-2">{[['name',c.name],['name_ar',c.arabic],['name_fa',labels.persian],['price',c.price],['tax_rate',c.taxRate],['station',c.station]].map(([k,label])=><Field key={k} label={label}><input className={input} required={!['name_ar','name_fa'].includes(k)} type={['price','tax_rate'].includes(k)?'number':'text'} step="0.01" min={k==='price'?'0.01':'0'} max={k==='tax_rate'?'100':undefined} value={form[k]??''} onChange={e=>set(k,e.target.value)}/></Field>)}</div>
   <RestaurantCategorySelect tenant={tenant} branch={branch} categories={data.data?.categories} value={form.category_id} onChange={v=>set('category_id',v)} lang={lang} refresh={data.refetch} disabled={busy}/>
   <div className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/40 p-3 sm:grid-cols-2">
    <Field label={serving.group}><input className={input} maxLength={80} value={form.option_group||''} onChange={e=>{set('option_group',e.target.value);if(!e.target.value.trim())set('option_key','');}}/></Field>
    <Field label={serving.kind}><select className={input} required={Boolean(form.option_group?.trim())} disabled={!form.option_group?.trim()} value={form.option_key||''} onChange={e=>set('option_key',e.target.value)}><option value="">{serving.standalone}</option>{SERVING_KEYS.map(k=><option key={k} value={k}>{serving[k]}</option>)}</select></Field>
    <p className="text-xs leading-5 text-slate-500 sm:col-span-2">{serving.groupHint}</p>
   </div>
   <Field label={labels.image}><input className={input} type="url" pattern="https://.*" value={form.image_url||''} onChange={e=>set('image_url',e.target.value)}/></Field>
   <label className="flex items-center gap-3"><input type="checkbox" checked={form.active} onChange={e=>set('active',e.target.checked)}/>{labels.active}</label>
   <Field label={c.stockMode}><select className={input} value={form.stock_mode} onChange={e=>set('stock_mode',e.target.value)}><option value="recipe">{c.recipe}</option><option value="untracked">{c.untracked}</option></select></Field>
   {form.stock_mode==='recipe'?<div className="space-y-3">{recipe.map((r,i)=><div key={i} className="grid grid-cols-[minmax(0,1fr)_100px_48px] items-end gap-2"><Field label={c.ingredient}><select className={input} required value={r.inventory_id} onChange={e=>setRecipe(rows=>rows.map((v,j)=>j===i?{...v,inventory_id:e.target.value}:v))}><option value="">—</option>{data.data?.inventory.map(s=><option key={s.id} value={s.id}>{s.product_name} · {s.quantity} {s.unit}</option>)}</select></Field><Field label={c.quantity}><input className={input} required type="number" min="0.000001" step="any" value={r.quantity} onChange={e=>setRecipe(rows=>rows.map((v,j)=>j===i?{...v,quantity:e.target.value}:v))}/></Field><button type="button" className={button} aria-label={c.remove} onClick={()=>setRecipe(rows=>rows.filter((_,j)=>j!==i))}><X size={18}/></button></div>)}<button type="button" className={button} onClick={()=>setRecipe(rows=>[...rows,{inventory_id:'',quantity:''}])}><Plus size={18}/>{c.addIngredient}</button></div>:<label className="flex gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950"><input type="checkbox" required checked={form.confirm_untracked} onChange={e=>set('confirm_untracked',e.target.checked)}/>{c.untrackedConfirm}</label>}
   {(error||data.error)&&<p role="alert" className="text-red-600">{error||data.error.message}</p>}<button className={primary} disabled={busy||data.isLoading||data.isError}>{labels.save}</button>
  </form>
 </DialogContent></Dialog>;
}

export function ActionDialog({kind,api,c,close,currency,onResult,touch=false,lang='en',restaurantId=null,branchId=null}) {
 const submitting=useRef(false);
 const wizard=touch&&kind!=='payment';const Form=wizard?TouchForm:'form';
 const cart=api.snapshot?.cart;
 const [v,setV]=useState({cashier_name:'',opening_cash:'0',counted_cash:'',reason:'',notes:cart?.notes||'',order_type:cart?.order_type||'takeaway',table_label:cart?.table_label||'',mode:'cash',cash:String(cart?.net_total||0),card:'0',confirmed:false,credit_customer_id:'',credit_confirmed:false});
 const [error,setError]=useState('');const [creditCustomer,setCreditCustomer]=useState(null);
 const set=(k,value)=>setV(s=>({...s,[k]:value}));
 const p=paymentBreakdown(cart?.net_total,v.mode==='credit'?'cash':v.mode,v.cash,v.card);
 const creditMode=v.mode==='credit';
 const creditReady=Boolean(v.credit_customer_id&&creditCustomer?.id===v.credit_customer_id&&
   v.credit_confirmed&&Number(cart?.net_total)>0&&
   Number(creditCustomer.available_credit)>=Number(cart?.net_total));
 const labels=({en:{credit:'Customer credit',choose:'Select credit customer',search:'Search customer name / phone',balance:'Available credit',confirm:'Confirm this is a credit sale. No cash/card has been received.',noCustomer:'Select an active customer with enough available credit.',noResults:'No matching customer. Check Customer Management.',currency:'Credit amount'},ar:{credit:'بيع آجل للعميل',choose:'اختر العميل',search:'ابحث باسم العميل أو الهاتف',balance:'الرصيد الائتماني المتاح',confirm:'أؤكد أن هذه عملية بيع آجل ولم يُستلم نقد أو بطاقة.',noCustomer:'اختر عميلاً نشطاً برصيد ائتماني كافٍ.',noResults:'لا يوجد عميل مطابق. راجع إدارة العملاء.',currency:'قيمة الآجل'},fa:{credit:'فروش نسیهٔ مشتری',choose:'مشتری نسیه را انتخاب کنید',search:'جستجوی نام یا نمبر مشتری',balance:'اعتبار قابل استفاده',confirm:'تأیید می‌کنم این فروش نسیه است و هیچ پول نقد یا کارت دریافت نشده.',noCustomer:'مشتری فعال با اعتبار کافی انتخاب کنید.',noResults:'مشتری پیدا نشد؛ مدیریت مشتریان را بررسی کنید.',currency:'مبلغ نسیه'}})[lang]||{credit:'Customer credit',choose:'Select customer',search:'Search customer',balance:'Available credit',confirm:'Confirm no payment received',noCustomer:'Choose customer',noResults:'No customer',currency:'Credit amount'};
 const text=(key,label,type='text')=><Field label={label}><input className={input} type={type} min="0" step="0.01" value={v[key]} required={!['table_label','notes'].includes(key)} onChange={e=>set(key,e.target.value)}/></Field>;
 const titles={payment:c.pay,open:c.openShift,close:c.closeShift,cancel:c.cancel,details:c.details};
 const submit=async e=>{e.preventDefault();if(submitting.current||api.busy||api.pending||(kind==='payment'&&(creditMode?!creditReady:(!touch&&!v.confirmed)||!p.valid)))return;if(kind==='close'&&!completeClosingAmount(v.counted_cash)){setError(lang==='fa'?'مبلغ شمارش‌شده را وارد کنید.':lang==='ar'?'أدخل المبلغ المعدود.':'Enter the counted cash amount.');return;}submitting.current=true;setError('');try{const payload=kind==='payment'?(creditMode?{payment_method:'credit',customer_id:v.credit_customer_id,credit_confirmed:v.credit_confirmed}:{payment_confirmed:touch||v.confirmed,payments:p.payments}):kind==='open'?{cashier_name:v.cashier_name,opening_cash:Number(v.opening_cash)}:kind==='close'?{counted_cash:Number(v.counted_cash),notes:v.notes}:kind==='cancel'?{reason:v.reason}:{order_type:v.order_type,table_label:v.table_label,notes:v.notes};const r=await api.command({payment:'checkout',open:'open_shift',close:'close_shift',cancel:'cancel',details:'details'}[kind],payload);onResult(r);close();}catch(e){setError(e.message);}finally{submitting.current=false;}};
 return <Dialog open onOpenChange={v=>{if(!v&&!api.busy)close();}}><DialogContent className={touch?"touch-dialog sm:max-w-xl":"max-h-[90dvh] overflow-y-auto"}><DialogHeader><DialogTitle>{titles[kind]}</DialogTitle><DialogDescription>{kind==='close'?c.closeHint:kind==='cancel'?c.cancelHint:c.stockHint}</DialogDescription></DialogHeader><Form {...(wizard?{lang}:{})} onSubmit={submit} className={touch&&kind==='payment'?"touch-quick-payment":"grid gap-4"}>
  {kind==='open'&&<>{text('cashier_name',c.cashier)}{text('opening_cash',c.opening,'number')}</>}
  {kind==='close'&&<><strong>{c.expected}: {money(api.snapshot?.expected_cash,currency)}</strong>{text('counted_cash',c.counted,'number')}{text('notes',c.notes)}</>}
  {kind==='cancel'&&text('reason',c.reason)}
  {kind==='details'&&<><Field label={c.details}><select className={input} value={v.order_type} onChange={e=>set('order_type',e.target.value)}>{['dine_in','takeaway','delivery'].map(t=><option key={t} value={t}>{c[t]}</option>)}</select></Field>{text('table_label',c.table)}{text('notes',c.notes)}</>}
  {kind==='payment'&&<>
    <strong className="text-3xl" dir="ltr">{money(cart?.net_total,currency)}</strong>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
     {['cash','card','mixed','credit'].map(m=><button className={v.mode===m?primary:button} type="button" key={m}
      aria-pressed={v.mode===m} onClick={()=>{setV(s=>({...s,mode:m,credit_confirmed:false,credit_customer_id:''}));setCreditCustomer(null);}}>{m==='credit'?labels.credit:c[m]}</button>)}
    </div>
    {creditMode ? <POSCreditCustomerPicker
      restaurantId={restaurantId} branchId={branchId} currency={currency}
      total={cart?.net_total} labels={labels} selectedId={v.credit_customer_id} confirmed={v.credit_confirmed}
      onSelect={customer=>{setCreditCustomer(customer);setV(s=>({...s,credit_customer_id:customer?.id||'',credit_confirmed:false}));}}
      onConfirmed={checked=>set('credit_confirmed',checked)}
    />:
     <>{v.mode!=='card'&&text('cash',c.tendered,'number')}{v.mode==='mixed'&&text('card',c.cardAmount,'number')}
      <p>{c.change}: {money(p.change,currency)}</p>
      <label className="flex items-start gap-3 text-sm">{!touch&&<input type="checkbox" required checked={v.confirmed} onChange={e=>set('confirmed',e.target.checked)}/>}
       {c.confirmed}</label></>}
   </>}
  {error&&<p className="text-red-600" role="alert">{error}</p>}<button className={primary} disabled={Boolean(api.busy)||(kind==='payment'&&(creditMode?!creditReady:!p.valid))}>{titles[kind]}</button>
 </Form></DialogContent></Dialog>;
}

function Station({device,scope,active,c,lang,menu,page,canSell,canPairWithoutShift=false,onProducts,restaurantId}) {
 const touch=useTouchMode();
 const api=useRetailCashier(device.id,scope,active,restaurantRpc,touch.enabled&&page==='sell');const s=api.snapshot;const cart=s?.cart;const currency=s?.business?.currency||'SAR';
 const [modal,setModal]=useState(null);const [error,setError]=useState('');const [search,setSearch]=useState('');const [category,setCategory]=useState('');const [link,setLink]=useState('');const [copied,setCopied]=useState(false);const [receipt,setReceipt]=useState(null);
  const [displayDuration,setDisplayDuration]=useState('24h');
  const durationCopy=customerDisplayDurationLabel(lang);
 const fresh=api.connected;const editable=Boolean(canSell&&s?.shift&&(cart||touch.enabled)&&!cart?.submitted_at&&!s.device.locked&&!api.pending&&!api.busy);
 const perform=async fn=>{try{setError('');const r=await fn();if(r?.receipt)setReceipt(r.receipt);return r;}catch(e){setError(e.message);return null;}};
 const qty=(m,delta)=>perform(()=>api.command('quantity',current=>({menu_id:m.id||m.menu_id,quantity:Number(current?.lines?.find(l=>l.menu_id===(m.id||m.menu_id))?.quantity||0)+delta})));
 if(touch.enabled&&active&&page==='sell')return <><TouchWorkspace kind="restaurant" api={api} lang={lang} c={c} menu={menu} search={search} setSearch={setSearch} editable={editable&&fresh} canPay={Boolean(canSell&&fresh&&cart?.lines?.length&&s?.shift&&!s.device.locked&&!api.busy&&!api.pending)} canStart={Boolean(canSell&&s&&!s.device.locked)} catalogError={error} onAdd={(m,n)=>qty(m,n)} onQuantity={qty} onExit={touch.exit}
  catalogActions={onProducts?<button type="button" onClick={onProducts}><Plus size={18}/>{posProductsCopy(lang).title}</button>:null}
  actions={[{id:'open',label:c.openShift,disabled:!canSell||!s||Boolean(s.shift)||s?.device.locked},{id:'close',label:c.closeShift,disabled:!canSell||!s?.shift||Boolean(api.busy)||Boolean(api.pending)},{id:'details',label:c.details,disabled:!editable},{id:'send_kitchen',label:c.send,disabled:!editable||!cart?.lines?.length},{id:'hold',label:c.hold,disabled:!canSell||!cart||Boolean(api.busy)||Boolean(api.pending)},{id:'cancel',label:c.cancel,disabled:!canSell||!cart||Boolean(api.busy)||Boolean(api.pending)}]}
  onAction={key=>{if(['open','close','details','cancel','payment'].includes(key))setModal(key);else void perform(key==='retry'?api.retry:()=>api.command(key));}}
  held={s?.held||[]} receipts={receipt?[receipt,...(s?.receipts||[]).filter(r=>r.id!==receipt.id)]:s?.receipts||[]} onResume={o=>perform(()=>api.command('resume',{cart_id:o.id,revision:o.revision}))} onReceipt={r=>perform(()=>printCashierReceipt(r,lang,'80mm'))}/>
  {modal&&<ActionDialog touch lang={lang} key={modal} kind={modal} api={api} c={c} currency={currency} restaurantId={restaurantId} branchId={device.branch_id} close={()=>setModal(null)} onResult={r=>{if(r.receipt)setReceipt(r.receipt);}}/>}</>;
 return <div className="space-y-4">
  {page==='display'&&<RestaurantDisplayFocus deviceId={device.id} allowed={canSell} lang={lang} linked={Boolean(link)}/>}
  {touch.supported&&page==='sell'&&<button className={primary} onClick={touch.enable}>{fixedCopy(lang).title}</button>}
  <div className={`${panel} flex flex-wrap items-center justify-between gap-3`}><div><strong>{s?.business?.branch_name} · {device.code}</strong><p className="text-sm text-slate-500">{s?.shift?.cashier_name}</p></div><div className="flex flex-wrap gap-2"><Status fresh={fresh} c={c}/><button className={button} aria-label={c.refresh} onClick={()=>void api.refresh()}><RefreshCw size={18}/></button>{canSell&&s&&!s.shift&&<button className={primary} disabled={Boolean(api.pending)||s.device.locked} onClick={()=>setModal('open')}>{c.openShift}</button>}{canSell&&s?.shift&&<><button className={button} disabled={Boolean(api.busy)||Boolean(api.pending)} onClick={()=>setModal('close')}>{c.closeShift}</button>{!cart&&<button className={primary} disabled={Boolean(api.busy)||Boolean(api.pending)||s.device.locked} onClick={()=>void perform(()=>api.command('new_sale'))}><Plus size={18}/>{c.newSale}</button>}</>}</div></div>
  {api.pending&&<div className="rounded-xl bg-amber-50 p-4 text-amber-950" role="alert">{c.pending}<button className={button} onClick={()=>void perform(api.retry)}>{c.retry}</button></div>}
  {(error||api.error)&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{error||api.error}</p>}
  {page==='display'?<section className={`${panel} grid gap-4`}><Monitor className="text-blue-600" size={40}/><h2 className="text-xl font-black">{c.display}</h2><p>{c.displayHint}</p><label data-testid="restaurant-display-duration-picker" className="grid min-w-0 gap-2 text-sm font-semibold"><span>{durationCopy.title}</span>
  <select className={input} value={displayDuration} onChange={e=>setDisplayDuration(e.target.value)} aria-label={durationCopy.title}>
    {CUSTOMER_DISPLAY_DURATIONS.map(value=><option key={value} value={value}>{durationCopy[displayDurationCopyKey[value]]}</option>)}
  </select><span className="text-xs font-normal leading-5 text-slate-600 dark:text-slate-300">{durationCopy.description}</span>
  <span className="text-xs font-normal leading-5 text-amber-700 dark:text-amber-300">{durationCopy.security}</span>
 </label><div className="flex flex-wrap gap-3"><button className={primary} disabled={(!s?.shift&&!canPairWithoutShift)||Boolean(api.busy)||Boolean(api.pending)||!canSell} onClick={()=>void perform(async()=>{const r=await api.command('pair_display',{display_duration:displayDuration});if(r.token){setLink(`${window.location.origin}/restaurant/customer-display#${r.token}`);setCopied(false);}})}>{c.pairing}</button><button className={button} data-testid="restaurant-display-revoke" disabled={!s||Boolean(api.busy)||Boolean(api.pending)||!canSell} onClick={()=>void perform(async()=>{await api.command('unpair_display');setLink('');setCopied(false);})}>{c.disconnect}</button></div>{link&&<><input className={input} aria-label={c.display} value={link} readOnly/><div className="flex flex-wrap gap-3"><a className={primary} href={link} target="_blank" rel="noopener noreferrer">{c.openDisplay}</a><button className={button} onClick={()=>void perform(async()=>{await navigator.clipboard.writeText(link);setCopied(true);})}>{copied?c.copied:c.copy}</button></div></>}</section>:<>
   <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
    <section className={panel}><div className="relative"><Search className="absolute start-3 top-3.5 text-slate-400" size={20}/><input className={`${input} ps-10`} placeholder={c.search} aria-label={c.search} value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="my-4 flex flex-wrap gap-2"><button className={category?button:primary} onClick={()=>setCategory('')}>{c.food}</button>{[...new Map(menu.filter(m=>m.active).map(m=>[m.category_id||m.category,m])).entries()].map(([id,m])=><button key={id} className={category===id?primary:button} onClick={()=>setCategory(id)}><RestaurantCategoryImage src={m.category_image_url}/>{m['category_'+lang]||m.category}</button>)}</div>
     <RestaurantFoodPicker menu={menu} search={search} category={category} lang={lang} currency={currency} editable={editable} onChoose={(m,quantity)=>qty(m,quantity)} emptyLabel={c.empty}/>
    </section>
    <aside className={`${panel} space-y-4 xl:sticky xl:top-4`}><div className="flex justify-between gap-2"><h2 className="text-xl font-black">{c.current} {cart?`#${cart.number}`:''}</h2>{cart&&<button className={button} disabled={!editable||Boolean(api.busy)} onClick={()=>setModal('details')}>{c.details}</button>}</div>
     {cart?<><p className="text-sm text-slate-500">{c[cart.order_type]} · {cart.table_label} · {c[cart.kitchen_status]}</p>{cart.notes&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{cart.notes}</p>}<div className="max-h-[45dvh] space-y-3 overflow-y-auto">{cart.lines.map(l=><div key={l.menu_id} className="rounded-xl border border-slate-100 p-3"><strong className="block text-sm">{nameOf(l,lang)}</strong><div className="mt-3 flex items-center justify-between gap-2"><div className="flex items-center gap-3"><button className={button} aria-label={`${c.remove} ${nameOf(l,lang)}`} disabled={!editable} onClick={()=>qty(l,-1)}>−</button><span>{l.quantity}</span><button className={button} aria-label={`${c.quantity} ${nameOf(l,lang)}`} disabled={!editable} onClick={()=>qty(l,1)}>+</button></div><strong dir="ltr">{money(l.line_total,currency)}</strong></div></div>)}</div>
      <div className="flex justify-between text-sm text-slate-500"><span>{c.tax}</span><span>{money(cart.tax_total,currency)}</span></div><div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-blue-50 p-4 text-blue-700 dark:bg-blue-950"><strong>{c.total}</strong><strong className="text-3xl" dir="ltr">{money(cart.net_total,currency)}</strong></div>
      {canSell&&<><button className={`${primary} w-full`} disabled={!cart.lines.length||Boolean(api.busy)||Boolean(api.pending)||s?.device.locked} onClick={()=>setModal('payment')}>{c.pay}</button><div className="grid grid-cols-2 gap-2"><button className={button} disabled={!editable||!cart.lines.length||Boolean(api.busy)} onClick={()=>void perform(()=>api.command('send_kitchen'))}>{c.send}</button><button className={button} disabled={Boolean(api.busy)||Boolean(api.pending)} onClick={()=>void perform(()=>api.command('hold'))}>{c.hold}</button><button className={`${button} text-red-600`} disabled={Boolean(api.busy)||Boolean(api.pending)} onClick={()=>setModal('cancel')}>{c.cancel}</button></div></>}
      <p className="text-xs leading-relaxed text-slate-500">{cart.submitted_at?c.sentHint:c.stockHint}</p></>:<p className="py-10 text-center text-slate-500">{c.selectDevice}</p>}
    </aside>
   </div>
   <section className={`${panel} space-y-3`}><h2 className="font-black">{c.hold}</h2>{s?.held?.map(o=><div key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"><span>#{o.number} · {c[o.order_type]} · {money(o.net_total,currency)}</span><button className={button} disabled={!canSell||Boolean(cart)||Boolean(api.busy)||Boolean(api.pending)} onClick={()=>void perform(()=>api.command('resume',{cart_id:o.id,revision:o.revision}))}>{c.resume}</button></div>)}</section>
   <section className={`${panel} space-y-3`}><h2 className="font-black">{c.receipts}</h2>{(receipt?[receipt,...(s?.receipts||[]).filter(r=>r.id!==receipt.id)]:s?.receipts||[]).map(r=><div key={r.id} className="flex items-center justify-between gap-3 rounded-xl border p-3"><span>{r.receipt_number} · {money(r.net_total,currency)}</span><button className={button} onClick={()=>void perform(()=>printCashierReceipt(r,lang,'80mm'))}><Printer size={18}/>{c.print}</button></div>)}<p className="text-xs text-slate-500">{c.noHardware}</p></section>
  </>}
  {modal&&<ActionDialog key={modal} kind={modal} api={api} c={c} currency={currency} restaurantId={restaurantId} branchId={device.branch_id} close={()=>setModal(null)} onResult={r=>{if(r.receipt)setReceipt(r.receipt);}}/>}
 </div>;
}

function Kitchen({orders,c,lang,refresh,canKitchen}) {
 const [station,setStation]=useState('');const [busy,setBusy]=useState('');const [error,setError]=useState('');
 const advance=async o=>{setBusy(o.id);setError('');try{await restaurantRpc('pos_kitchen',{p_order_id:o.id,p_revision:o.revision,p_status:kitchenNextState(o.kitchen_status)});await refresh();}catch(e){setError(e.message);}finally{setBusy('');}};
 const filtered=orders.filter(o=>!station||o.lines.some(l=>l.station===station));
 return <section className="space-y-4"><div className="flex flex-wrap gap-2"><button className={station?button:primary} onClick={()=>setStation('')}>{c.all}</button>{[...new Set(orders.flatMap(o=>o.lines.map(l=>l.station)))].map(s=><button className={station===s?primary:button} key={s} onClick={()=>setStation(s)}>{s}</button>)}</div>{error&&<p role="alert" className="text-red-600">{error}</p>}<div className="grid gap-4 lg:grid-cols-3">{['queued','preparing','ready'].map(stage=><div className={panel} key={stage}><h2 className={`mb-4 rounded-xl p-3 text-lg font-black ${stage==='ready'?'bg-emerald-50 text-emerald-800':'bg-amber-50 text-amber-900'}`}>{c[stage]} · {filtered.filter(o=>o.kitchen_status===stage).length}</h2>{filtered.filter(o=>o.kitchen_status===stage).map(o=><article key={o.id} className="mb-3 space-y-3 rounded-xl border border-slate-200 p-4"><div className="flex justify-between gap-2"><strong className="text-xl">#{o.number}</strong><span className="text-sm">{c[o.order_type]} {o.table_label}</span></div><p className="text-xs text-slate-500">{c.started}: {new Date(o.submitted_at).toLocaleTimeString()}</p>{o.lines.map(l=><p key={l.menu_id} className="text-sm"><strong>{l.quantity} × </strong>{nameOf(l,lang)}</p>)}{o.notes&&<p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{o.notes}</p>}<span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${o.status==='paid'?'bg-emerald-50 text-emerald-700':'bg-red-50 text-red-600'}`}>{o.status==='paid'?c.paid:c.unpaid}</span><button className={`${primary} w-full`} disabled={!canKitchen||Boolean(busy)||(stage==='ready'&&o.status!=='paid')} onClick={()=>void advance(o)}>{c[kitchenNextState(stage)]}</button></article>)}</div>)}</div>{!orders.length&&<p className={`${panel} text-center`}>{c.noOrders}</p>}</section>;
}

export default function RestaurantPOS() {
 const {activeRestaurant,branches=[]}=useTenant();const {user}=useAuth();const {lang}=useLanguage();const {can,role}=useRole();const c=restaurantCopy(lang);const [params,setParams]=useSearchParams();const location=useLocation();
 const page=['sell','kitchen','display','control'].includes(params.get('page'))?params.get('page'):'sell';const [branchChoice,setBranchChoice]=useState(()=>params.get('branch')||'');const [date,setDate]=useState(restaurantBusinessDate);const [productsOpen,setProductsOpen]=useState(false);const [setup,setSetup]=useState(false);const [deviceSetup,setDeviceSetup]=useState(/** @type {false|'add'|'manage'} */ (false));const [error,setError]=useState('');
 const active=location.pathname==='/restaurant/pos';const tenant=activeRestaurant?.id;const portal=isRestaurantPOSPortal(activeRestaurant);const branch=branches.some(b=>b.id===branchChoice)?branchChoice:branches[0]?.id||null;
 const requestedBranch=params.get('branch')||'';
 useEffect(()=>{setBranchChoice(requestedBranch);},[requestedBranch,tenant]);
 const queryBranch=page==='control'&&branchChoice==='all'&&role==='owner'?null:branch;const q=useRestaurantWorkspace(portal?tenant:null,queryBranch,date,active);const [now,setNow]=useState(Date.now());
 useEffect(()=>{if(!active)return;const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[active]);
 const fresh=Boolean(q.dataUpdatedAt&&now-q.dataUpdatedAt<12000&&!q.isError&&navigator.onLine!==false);const data=q.data;const devices=(data?.devices||[]).filter(d=>d.active!==false);const device=devices.find(d=>d.id===params.get('device')&&d.branch_id===branch)||devices.find(d=>d.branch_id===branch);const changePage=value=>setParams(prev=>{const p=new URLSearchParams(prev);p.set('page',value);return p;});
 if(!portal)return <p role="alert" className={panel}>{c.unavailable}</p>;
 return <main dir={lang==='en'?'ltr':'rtl'} className="mx-auto max-w-[1720px] space-y-4 pb-28 text-slate-950 dark:text-white">
  <header className={`${panel} !p-3 space-y-2.5 sm:!p-4`}>
   <div className="flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><span className="rounded-xl bg-blue-600 p-2 text-white"><ChefHat size={22}/></span><div className="min-w-0"><h1 className="text-lg font-black sm:text-2xl">{c.title}</h1><p className="hidden text-xs text-slate-500 sm:block">{c.subtitle}</p></div></div><Status fresh={fresh} c={c}/></div>
   <div className="flex flex-wrap justify-end gap-2"><Link data-testid="restaurant-printer-management" to="/printer-management" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-blue-300 bg-white px-3 text-xs font-bold text-blue-800"><Printer size={16}/>{lang==='ar'?'إدارة الطابعات':lang==='fa'?'مدیریت چاپگر':'Printer Management'}</Link></div>
   <nav aria-label={c.title} className="grid grid-cols-4 gap-1.5">{(/** @type {Array<[string,import('lucide-react').LucideIcon]>} */ ([['sell',ShoppingBag],['kitchen',ChefHat],['display',Monitor],['control',RefreshCw]])).map(([p,Icon])=><button key={p} className={`${page===p?primary:button} !min-h-11 !gap-1 !px-1.5 !py-2 !text-[11px] sm:!px-3 sm:!text-sm flex-col sm:flex-row`} aria-pressed={page===p} onClick={()=>changePage(p)}><Icon size={18}/>{c[p]}</button>)}</nav>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><Field label={c.branch}><select className={`${input} !h-11 !text-sm`} value={queryBranch||'all'} onChange={e=>{setBranchChoice(e.target.value);setParams(prev=>{const p=new URLSearchParams(prev);p.set('branch',e.target.value);p.delete('device');return p;});}}>{page==='control'&&role==='owner'&&<option value="all">{c.all}</option>}{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>{['sell','display'].includes(page)&&<Field label={c.device}><select className={`${input} !h-11 !text-sm`} value={device?.id||''} onChange={e=>setParams(prev=>{const p=new URLSearchParams(prev);p.set('device',e.target.value);return p;})}><option value="" disabled>—</option>{devices.filter(d=>d.branch_id===branch).map(d=><option key={d.id} value={d.id}>{d.code}</option>)}</select></Field>}{page==='control'&&<Field label={c.date}><input className={`${input} !h-11 !text-sm`} type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field>}</div>
   {data?.can_manage&&branch&&<details className="border-t pt-1"><summary className="cursor-pointer py-2 text-sm font-semibold text-blue-700">{lang==='fa'?'تنظیم محصولات و دستگاه POS':lang==='ar'?'إعداد المنتجات وأجهزة نقاط البيع':'Products & POS setup'}</summary><div className="grid grid-cols-2 gap-2 pt-1 [&>button]:!min-h-11 [&>button]:!px-2 [&>button]:!py-2 [&>button]:!text-xs [&>a]:!min-h-11 [&>a]:!px-2 [&>a]:!py-2 [&>a]:!text-xs">{data?.can_manage&&branch&&<button className={primary} onClick={()=>setProductsOpen(true)}><Plus size={18}/>{posProductsCopy(lang).title}</button>}{data?.can_manage&&branch&&<><button className={button} onClick={()=>setSetup(true)}><Settings2 size={18}/>{restaurantProductCopy(lang).add}</button><Link className={button} to="/product-management?product_view=menu">{customizationCopy(lang).title}</Link></>}{data?.can_manage&&branch&&<button className={primary} onClick={()=>setDeviceSetup('add')}><Plus size={18}/>{customizationCopy(lang).addPOS}</button>}</div></details>}
  </header>
  {page==='display'&&(role==='owner'||role==='manager')&&can.viewOrders&&<section data-testid="restaurant-customer-tracking-link" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-slate-950">
    <div className="min-w-0">
      <h2 className="font-black">{lang==='fa'?'تلویزیون تعقیب سفارش مشتری':lang==='ar'?'شاشة متابعة طلبات العملاء':'Customer Order Tracking TV'}</h2>
      <p className="mt-1 text-xs text-slate-600">{lang==='fa'?'از مطبخ لینک مستقل بسازید؛ به شیفت کاشیر نیاز نیست.':lang==='ar'?'أنشئ الرابط من المطبخ بدون الحاجة إلى وردية كاشير.':'Pair the customer TV from Kitchen Display; no cashier shift is needed.'}</p>
    </div>
    <Link className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-black text-white" to={'/restaurant/kitchen?branch='+encodeURIComponent(branch||'')}>
      {lang==='fa'?'تنظیم تلویزیون مشتری':lang==='ar'?'إعداد شاشة العملاء':'Set up customer TV'}
    </Link>
  </section>}
  {(error||q.error)&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">{error||q.error.message}</p>}
  {q.isLoading&&<p className={panel}>…</p>}
  {!q.isLoading&&!q.isError&&['sell','display'].includes(page)&&(device?<Station key={`${tenant}:${user?.id}:${device.id}`} device={device} restaurantId={tenant} scope={`${tenant}:${user?.id}`} active={active} c={c} lang={lang} menu={data?.menu||[]} page={page} canSell={can.uploadSales} canPairWithoutShift={(role==='owner'||role==='manager')&&can.viewOrders} onProducts={data?.can_manage?()=>setProductsOpen(true):undefined}/>:<section className={panel+' space-y-3 text-center'}><Monitor className="mx-auto text-blue-500" size={40}/><h2 className="text-xl font-bold">{customizationCopy(lang).emptyPOS}</h2><p className="text-slate-500">{customizationCopy(lang).emptyHint}</p>{data?.can_manage&&<button className={primary} onClick={()=>setDeviceSetup('add')}><Plus size={18}/>{customizationCopy(lang).addPOS}</button>}</section>)}
  {page==='kitchen'&&<><div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-semibold text-blue-900"><span>{lang==='fa'?'نمایشگر مخصوص مطبخ و تلویزیون':lang==='ar'?'شاشة مستقلة للمطبخ والتلفزيون':'Dedicated Kitchen Display & TV'}</span><Link to={'/restaurant/kitchen?branch='+encodeURIComponent(branch||'')} className="rounded-lg bg-blue-600 px-4 py-2 font-black text-white">{lang==='fa'?'بازکردن نمایشگر مطبخ':lang==='ar'?'فتح شاشة المطبخ':'Open Kitchen Display'}</Link></div><Kitchen orders={data?.orders||[]} c={c} lang={lang} refresh={q.refetch} canKitchen={can.viewOrders&&fresh}/></>}
  {page==='control'&&data?.can_manage&&<><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[['paid_sales',c.paidSales],['unpaid_orders',c.unpaidOrders],['purchases',c.purchases],['expenses',c.expenses]].map(([key,label])=><section key={key} className={panel}><p className="text-sm text-slate-500">{label}</p><p className="mt-3 break-words text-2xl font-black text-blue-700" dir="ltr">{data[key]===null?'—':money(data[key],activeRestaurant.currency||'SAR')}</p></section>)}</div><div className="flex flex-wrap gap-3">{can.viewExpenses&&<Link className={primary} to="/expenses">{c.expense}</Link>}<Link className={button} to="/owner-command-center">{c.reports}</Link></div><section className={`${panel} space-y-3`}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-black">{c.device}</h2><button className={button} onClick={()=>setDeviceSetup('manage')}>{customizationCopy(lang).managePOS}</button></div>{devices.map(d=><div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3" key={d.id}><span>{branches.find(b=>b.id===d.branch_id)?.name} · {d.code} · {d.locked?c.lock:new Date(d.last_seen_at||0).getTime()>now-90000?c.live:c.offline}</span><button className={button} onClick={async()=>{try{setError('');await restaurantRpc('pos_setup',{p_restaurant_id:tenant,p_branch_id:d.branch_id,p_command:'lock',p_payload:{device_id:d.id,locked:!d.locked}});void q.refetch();}catch(e){setError(e.message);}}}>{d.locked?c.unlock:c.lock}</button></div>)}</section><section className={`${panel} space-y-3`}><h2 className="font-black">{c.audit}</h2>{data.events?.map((e,i)=><div className="flex flex-wrap justify-between gap-2 border-b py-3 text-sm" key={`${e.occurred_at}:${i}`}><span>{e.code} · {e.action}</span><time>{new Date(e.occurred_at).toLocaleString()}</time></div>)}</section></>}
  {deviceSetup&&data?.can_manage&&<RestaurantDevices startNew={deviceSetup==='add'} tenant={tenant} branch={branch} branches={queryBranch?branches.filter(b=>b.id===branch):branches} devices={data?.devices||[]} lang={lang} close={()=>setDeviceSetup(false)} refresh={q.refetch} onSelect={(id,b)=>{setBranchChoice(b);setParams(prev=>{const p=new URLSearchParams(prev);p.set('device',id);return p;});}}/>}
  {productsOpen&&branch&&data?.can_manage&&<RestaurantPOSProducts key={`${tenant}:${branch}`} tenant={tenant} branch={branch} lang={lang} c={c} close={()=>setProductsOpen(false)}/>}
  {setup&&branch&&<Setup key={`${tenant}:${branch}`} tenant={tenant} branch={branch} c={c} close={()=>setSetup(false)} refresh={q.refetch}/>}
 </main>;
}
