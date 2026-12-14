import BrandLogo from '@/components/BrandLogo';
import RestaurantCategoryImage from '@/components/restaurant-pos/RestaurantCategoryImage';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Package,Maximize,ArrowLeft,RefreshCw,ChefHat,Printer,Pause,ScanLine} from 'lucide-react';
import {money} from '@/lib/retailCashier';
import {groupRestaurantFoods,canSellServing} from '@/lib/restaurantServingOptions';
import {Pager,touchCopy,usePage} from './TouchPrimitives';

function Variant({group,lang,currency,onAdd,close,editable,canPay,onPay,payLabel,total}){
 const t=touchCopy(lang);
 const [quantity,setQuantity]=useState(1),[busy,setBusy]=useState(false),[error,setError]=useState('');const inFlight=useRef(false);
 const options=usePage(group.items,8,group.id);
 const add=async item=>{if(!editable||!canSellServing(item)||inFlight.current)return;inFlight.current=true;setBusy(true);setError('');try{await onAdd(item,quantity);}catch(e){setError(e.message);}finally{inFlight.current=false;setBusy(false);}};
 return <section className="touch-layer touch-variant" role="dialog" aria-modal="true" aria-label={group.title}>
  <header><h2>{group.title}</h2><button disabled={busy} onClick={close}>{t.cancel}</button></header>
  <div className="touch-variant-heading"><strong>{t.choose} · {t.add}</strong><div className="touch-line-controls"><button aria-label="−" disabled={quantity<=1||busy} onClick={()=>setQuantity(q=>q-1)}>−</button><output>{quantity}</output><button aria-label="+" disabled={quantity>=99||busy} onClick={()=>setQuantity(q=>q+1)}>+</button></div></div>
  <div className="touch-variant-grid">{options.items.map(item=><button key={item.id} disabled={!editable||!canSellServing(item)||busy} onClick={()=>void add(item)}><strong>{item['name_'+lang]||item.name}</strong><span dir="ltr">{money(Number(item.price)*quantity,currency)}</span></button>)}</div>
  <button className="touch-primary" disabled={busy||!canPay} onClick={onPay}>{payLabel} · {money(total,currency)}</button>
  {error&&<p role="alert">{error}</p>}{options.pages>1&&<Pager page={options.page} pages={options.pages} onChange={options.setPage} lang={lang}/>}
 </section>;
}

export default function TouchWorkspace({kind,api,lang='en',c,menu=[],search,setSearch,catalogPage=1,setCatalogPage=undefined,hasMore=false,catalogLoading=false,catalogError,editable,canPay,canStart,onAdd,onQuantity,onScan=undefined,scanEnabled=editable,onCamera=undefined,cameraLabel=undefined,onAction,onExit,actions=[],held=[],receipts=[],onResume,onReceipt,selection=undefined,catalogActions=undefined}){
 const t=touchCopy(lang),restaurant=kind==='restaurant';const s=api.snapshot,cart=s?.cart,currency=s?.business?.currency||'SAR';
 const [size,setSize]=useState(()=>({w:window.innerWidth,h:window.innerHeight}));
 const [mobileView,setMobileView]=useState('products');
 const [category,setCategory]=useState(''),[overlay,setOverlay]=useState(null),[scan,setScan]=useState(''),[dismissed,setDismissed]=useState('');const scanner=useRef(null),root=useRef(null);
 useEffect(()=>{const update=()=>setSize({w:window.innerWidth,h:window.innerHeight});window.addEventListener('resize',update);return()=>window.removeEventListener('resize',update);},[]);
 const compact=size.w<1000;const pageSize=!compact&&size.h>=850?12:8;
 const invoiceLines=useRef(null),[lineSize,setLineSize]=useState(3);
 useEffect(()=>{
  const element=invoiceLines.current;
  if(!element||typeof ResizeObserver==='undefined')return;
  // Match the 60px CSS row. Hidden mobile tabs report zero: retain capacity
  // until the invoice is visible, then adapt to its actual available height.
  const observer=new ResizeObserver(entries=>{
   const height=entries[0]?.contentRect.height;
   if(height>0)setLineSize(Math.max(1,Math.floor(height/60)));
  });
  observer.observe(element);
  return()=>observer.disconnect();
 },[]);
 useEffect(()=>{const body=document.body.style.overflow,html=document.documentElement.style.overflow;document.body.classList.add('touch-cashier-open');document.body.style.overflow='hidden';document.documentElement.style.overflow='hidden';return()=>{document.body.classList.remove('touch-cashier-open');document.body.style.overflow=body;document.documentElement.style.overflow=html;};},[]);
 const groups=restaurant?groupRestaurantFoods(menu,{search,category}):menu.map(m=>({id:m.id,items:[m],grouped:false}));
 const products=usePage(groups,pageSize,search+category+catalogPage);const lines=usePage(cart?.lines||[],lineSize,cart?.id||'');
 const categories=[...new Map(menu.filter(m=>m.active&&(m.category_id||m.category)).map(m=>[m.category_id||m.category,m])).entries()];
 const categoryActions=[{id:'',label:c.food},...categories.map(([id,m])=>({id,label:m['category_'+lang]||m.category,image:m.category_image_url}))];
 const rail=usePage(categoryActions,size.h<650?4:6);
 const records=usePage(overlay==='held'?held:overlay==='receipts'?receipts:overlay==='categories'?categoryActions:actions,['actions','categories'].includes(overlay)?6:4,overlay);
 const name=m=>m?.['name_'+lang]||m?.name||m?.name_en||m?.name_ar||'';
 const error=catalogError||api.error;const showError=error&&error!==dismissed;
 const add=async(item,quantity=1)=>{const result=await onAdd(item,quantity);if(!restaurant)scanner.current?.focus();return result;};
 const layer=overlay&&typeof overlay==='object';
 return createPortal(<div className="touch-pos" ref={root} dir={lang==='en'?'ltr':'rtl'} data-touch-pos={kind} data-mobile-view={mobileView}>
  <header className="touch-top"><button onClick={onExit} aria-label={t.exit}><ArrowLeft size={20}/></button><span className="touch-brand"><BrandLogo tone="light" className="h-10 w-auto" /></span><strong>{s?.business?.branch_name} · {s?.device?.code}<small><i className={api.connected?'touch-online':'touch-offline'}/>{s?.shift?.cashier_name} · {api.connected?c.live:c.offline}</small></strong>{selection}<button aria-label={c.refresh} onClick={()=>void api.refresh()}><RefreshCw size={20}/></button><button aria-label={t.full} onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen?.().catch(()=>{});else void document.documentElement.requestFullscreen?.().catch(()=>{});}}><Maximize size={20}/></button><button onClick={()=>setOverlay('actions')}>{t.more}</button></header>
  {compact&&<nav className="touch-mobile-tabs"><button aria-pressed={mobileView==='products'} onClick={()=>setMobileView('products')}>{t.products}</button><button aria-pressed={mobileView==='invoice'} onClick={()=>setMobileView('invoice')}>{t.invoice} ({cart?.lines?.length||0}) · {money(cart?.net_total,currency)}</button><button className="touch-primary" disabled={!canPay} onClick={()=>onAction('payment')}>{c.pay}</button></nav>}
  <div className="touch-columns" aria-hidden={overlay?true:undefined} ref={node=>{if(node)node.inert=Boolean(overlay);}}>
   <section className="touch-catalog"><div className="touch-search"><input aria-label={c.search} placeholder={c.search} value={search} onChange={e=>setSearch(e.target.value)}/>{restaurant&&<button className="touch-category-trigger" onClick={()=>setOverlay('categories')}>{categoryActions.find(a=>a.id===category)?.label||c.food}</button>}</div>
    {catalogActions&&<div className="touch-catalog-actions">{catalogActions}</div>}
    {!restaurant&&<form className="touch-search" onSubmit={e=>{e.preventDefault();if(scanEnabled&&scan){onScan(scan);setScan('');}}}><input ref={scanner} aria-label={c.scan} placeholder={c.scan} value={scan} disabled={!scanEnabled} onChange={e=>setScan(e.target.value)} autoComplete="off"/><button type="submit" disabled={!scanEnabled||!scan}>{c.add}</button>{onCamera&&<button type="button" aria-label={cameraLabel||c.scan} title={cameraLabel||c.scan} disabled={!scanEnabled} onClick={onCamera}><ScanLine size={20}/></button>}</form>}
    <div className="touch-grid">{products.items.map(group=>{const m=group.items.find(v=>v.active)||group.items[0];const title=group.grouped?group.title:name(m);return <button type="button" className={"touch-product"+(m.image_url?" touch-product-photo":"")} key={group.id} disabled={!group.grouped&&(!editable||(restaurant?!canSellServing(m):Number(m.available)<=0||m.serial_tracked))} onClick={()=>group.grouped?setOverlay(group):void add(m)}>{m.image_url?<img src={m.image_url} alt=""/>:<Package size={35}/>}<strong>{title}</strong><span>{group.grouped?t.choose:money(m.price,currency)}</span></button>;})}{!groups.length&&<p>{catalogLoading?'…':t.empty}</p>}</div>
    <nav className="touch-pager"><button disabled={catalogLoading||(products.page===0&&(!setCatalogPage||catalogPage<=1))} onClick={()=>products.page>0?products.setPage(products.page-1):setCatalogPage(catalogPage-1)}>{t.previous}</button><output>{!restaurant&&`${catalogPage} · `}{products.page+1} / {products.pages}</output><button disabled={catalogLoading||(products.page===products.pages-1&&!hasMore)} onClick={()=>products.page<products.pages-1?products.setPage(products.page+1):setCatalogPage?.(catalogPage+1)}>{t.next}</button></nav>
    {restaurant&&<div className="touch-quick-actions">{['hold','send_kitchen'].map(id=>{const a=actions.find(a=>a.id===id);const Icon=id==='hold'?Pause:ChefHat;return a&&<button key={id} disabled={a.disabled} onClick={()=>onAction(id)}><Icon size={18}/>{a.label}</button>;})}<button disabled={!receipts.length} title={receipts[0]?.receipt_number} onClick={()=>void onReceipt(receipts[0])}><Printer size={18}/>{c.print}</button></div>}
   </section>
   {restaurant&&!compact&&<nav className="touch-category-rail" aria-label={t.categories}><h2>{t.categories}</h2><div className="touch-category-list">{rail.items.map(a=><button key={a.id} aria-pressed={category===a.id} onClick={()=>setCategory(a.id)}><RestaurantCategoryImage src={a.image}/><span>{a.label}</span></button>)}</div><Pager page={rail.page} pages={rail.pages} onChange={rail.setPage} lang={lang}/></nav>}
   <aside className="touch-invoice"><header><strong>{t.invoice} {cart?.number?`#${cart.number}`:''}</strong><span>{cart?.lines?.length||0}</span></header><div className="touch-lines" ref={invoiceLines}>{lines.items.map(line=><div className="touch-line" key={line.menu_id||line.product_id}><div><strong>{name(line)}</strong><small dir="ltr">{money(line.line_total,currency)}</small></div><div className="touch-line-controls"><button disabled={!editable} aria-label={c.remove+' '+name(line)} onClick={()=>onQuantity(line,-1)}>−</button><output>{line.quantity}</output><button disabled={!editable} aria-label={c.quantity+' '+name(line)} onClick={()=>onQuantity(line,1)}>+</button></div></div>)}{!cart?.lines?.length&&<p>{c.empty||t.empty}</p>}</div><Pager page={lines.page} pages={lines.pages} onChange={lines.setPage} lang={lang}/><div className="touch-total"><div><small>{c.tax}</small><small dir="ltr">{money(cart?.tax_total,currency)}</small></div><div><strong>{c.total}</strong><strong dir="ltr">{money(cart?.net_total,currency)}</strong></div></div><button className="touch-primary" disabled={cart||restaurant&&s?.shift?!canPay:!canStart||api.busy||!api.connected||Boolean(api.pending)} onClick={()=>onAction(cart||restaurant&&s?.shift?'payment':s?.shift?'new_sale':'open')}>{cart||restaurant&&s?.shift?c.pay:s?.shift?c.newSale:c.openShift}</button><div className="touch-footer"><button onClick={()=>setOverlay('held')}>{t.hold} ({held.length})</button><button onClick={()=>setOverlay('receipts')}>{t.receipts}</button></div></aside>
  </div>
  {layer&&<Variant key={overlay.id} group={overlay} lang={lang} currency={currency} onAdd={add} editable={editable} canPay={canPay} payLabel={c.pay} total={cart?.net_total} onPay={()=>{setOverlay(null);onAction('payment');}} close={()=>setOverlay(null)}/>}
  {typeof overlay==='string'&&<section className="touch-layer" role="dialog" aria-modal="true" aria-label={t[overlay]||t.more}><header><h2>{t[overlay]||t.more}</h2><button onClick={()=>setOverlay(null)}>{t.cancel}</button></header><div className="touch-layer-body">{['actions','categories'].includes(overlay)?<div className="touch-options">{records.items.map(action=><button key={action.id} disabled={action.disabled} onClick={()=>{setOverlay(null);if(overlay==='categories')setCategory(action.id);else onAction(action.id);}}>{overlay==='categories'&&<RestaurantCategoryImage src={action.image}/>}<span>{action.label}</span></button>)}</div>:records.items.map((r,i)=><div className="touch-record" key={r.id||i}><strong>{r.receipt_number||'#'+(r.number||r.id?.slice(0,8))} · {money(r.cart?.net_total??r.net_total,currency)}</strong><button disabled={overlay==='held'&&(Boolean(cart)||api.busy||Boolean(api.pending))} onClick={()=>{if(overlay==='held'){void onResume(r);setOverlay(null);}else void onReceipt(r);}}>{overlay==='held'?c.resume:c.print}</button></div>)}</div><Pager page={records.page} pages={records.pages} onChange={records.setPage} lang={lang}/></section>}
  {(showError||api.pending)&&<div className="touch-alert" role="alert"><p>{api.pending?c.pending:error}</p>{api.pending?<button disabled={Boolean(api.busy)} onClick={()=>onAction('retry')}>{c.retry}</button>:<button onClick={()=>setDismissed(error)}>{t.cancel}</button>}</div>}
 </div>,document.body);
}
