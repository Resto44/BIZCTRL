const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { basename } = require('node:path');
const { chromium, webkit } = require('playwright');

async function check() {
  const fixture = mkdtempSync('./owner-layout-test-');
  try {
    writeFileSync(fixture + '/index.html', '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./cards.jsx"></script>');
    writeFileSync(fixture + '/cards.jsx', `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { Wallet } from 'lucide-react';
      import { StatCard } from '/src/components/dashboard/ExecutiveSnapshotV2.jsx';
      import KPICard from '/src/components/shared/KPICard.jsx';
      import '/src/index.css';
      const rtl = new URLSearchParams(location.search).has('rtl');
      document.documentElement.dir = rtl ? 'rtl' : 'ltr';
      const labels = rtl ? ['إجمالي المبيعات', 'مصاريف التشغيل', 'الرصيد المتبقي', 'صافي الربح'] :
        ['Total sales', 'Operating expenses', 'Outstanding balance', 'Net profit'];
      createRoot(document.querySelector('#root')).render(<main style={{padding:16}}>
        <div className="owner-kpi-grid">{labels.map(label => <KPICard key={label} label={label}
          value="SAR 12,345,678.90" sublabel="12%" icon={Wallet} />)}</div>
        <div className="executive-kpi-container"><div className="executive-kpi-grid">
          {labels.map((title,i)=><StatCard key={title} primary title={title} icon={Wallet}
            testId={'metric-'+i} tone={['blue','amber','violet','rose'][i]} lang={rtl?'ar':'en'}
            value={i===2?'SAR -150':'SAR 12,345,678.90'} current={i===2?-150:12345678.9}
            previous={[10000000,0,50,12345678.9][i]} change={[23.46,null,-400,0][i]}
            comparisonLabel="vs previous period" hint="Selected period"/>)}
        </div></div>
      </main>);
    `);
    for (const [name, engine, options] of [['Chrome', chromium, {channel:'chrome'}], ['WebKit', webkit, {}]]) {
      const browser = await engine.launch(options);
      try {
        await checkZoom(browser, fixture, name);
        await checkPortalModules(browser, name);
        for (const width of [320, 390, 768, 1440]) {
          for (const rtl of [false, true]) {
            const page = await browser.newPage({viewport:{width, height:850}});
            await page.goto('http://127.0.0.1:4173/' + basename(fixture) + '/index.html' + (rtl ? '?rtl' : ''));
            await page.waitForSelector('.owner-kpi-grid > :nth-child(4)');
            const metrics = await page.evaluate(() => {
              const grid = document.querySelector('.owner-kpi-grid');
              const cards = [...grid.children];
              const rects = cards.map(card => card.getBoundingClientRect());
              return {
                columns: rects.filter(rect => rect.top === rects[0].top).length,
                overflow: document.documentElement.scrollWidth > innerWidth ||
                  cards.some(card => [card, ...card.querySelectorAll('p')].some(el => el.scrollWidth > el.clientWidth + 1)),
                first: rects[0].x, second: rects[1].x
              };
            });
            assert.equal(metrics.columns, width === 320 ? 1 : width === 390 ? 2 : 4, name + ' columns at ' + width);
            assert.equal(metrics.overflow, false, name + ' overflow at ' + width);
            if (metrics.columns > 1) assert.equal(metrics.first > metrics.second, rtl);
            const panel = await page.evaluate(() => {
              const cards = Array.from(document.querySelectorAll('.executive-kpi-card'));
              return {
                rails: document.querySelectorAll('.kpi-rails').length,
                overflow: cards.some(card => card.scrollWidth > card.clientWidth + 1),
                amountRows: cards.map(card => card.querySelector('p').getBoundingClientRect().top),
                unchanged: cards[3].querySelector('.kpi-difference')?.textContent,
                axis: cards[2].querySelector('.kpi-rails i').style.left
              };
            });
            assert.equal(panel.rails, 4);
            assert.equal(panel.overflow, false);
            assert.equal(panel.unchanged, '0.0%');
            assert.equal(panel.axis, '75%');
            assert.equal(panel.amountRows[0],panel.amountRows[1]);
            assert.equal(panel.amountRows[2],panel.amountRows[3]);
            if(width>=768) assert.equal(panel.amountRows[0],panel.amountRows[3]);
            await page.close();
          }
        }
        console.log(name + ' passed at four viewport widths in LTR and RTL');
      } finally { await browser.close(); }
    }
  } finally { rmSync(fixture, {recursive:true,force:true}); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });

// No account, API, or real records. Exercise the shipped controls and sticky bar
// with a long editable workspace in mobile WebKit, including repeated taps.
async function checkZoom(browser, fixture, name) {
  writeFileSync(fixture + '/zoom.html', '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><div id="root"></div><script type="module" src="./zoom.jsx"></script>');
  writeFileSync(fixture + '/zoom.jsx', `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import WorkspaceZoom, {useWorkspaceZoom} from '/src/components/layout/WorkspaceZoom.jsx';
    import StickyClosingTotal from '/src/components/sales/ClosingLiveTotal.jsx';
    import {useErpDocumentScrollLock} from '/src/components/layout/useErpDocumentScrollLock.js';
    import '/src/index.css';
    import '/src/components/layout/erp-document.css';
    const lang = location.search.slice(1);
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    function Fixture(){
      useErpDocumentScrollLock();
      const zoom = useWorkspaceZoom();
      return <div style={{height:'100dvh',display:'flex',flexDirection:'column'}}>
        <header style={{height:60,flexShrink:0}}><WorkspaceZoom lang={lang} {...zoom}/></header>
        <main data-erp-page-viewport="true" data-enlarged={zoom.percent>100?'true':undefined}
          style={{flex:1,minHeight:0,overflowY:'auto'}}>
          <div className="erp-page-scale" style={{'--erp-page-scale':zoom.percent/100}}>
            <nav aria-label="Open workspace pages" style={{position:'sticky',top:0,height:42}}>Dashboard</nav>
            <StickyClosingTotal totalSales={997} currency="SAR" lang={lang}/>
            <input aria-label="draft" defaultValue="unchanged"/>
            <div style={{height:2400}}></div>
            <button id="end" style={{height:48}} onClick={e=>e.currentTarget.textContent='OK'}>End</button>
          </div>
        </main>
      </div>;
    }
    createRoot(document.querySelector('#root')).render(<Fixture/>);
  `);
  for (const [width,height,lang] of [[320,568,'en'],[390,844,'ar'],[430,932,'fa'],[844,390,'en']]) {
    const page = await browser.newPage({viewport:{width,height}, isMobile:true, hasTouch:true});
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:4173/'+basename(fixture)+'/zoom.html?'+lang);
    const open=page.locator('header button');
    const contentHeight = () => page.locator('main').evaluate(el=>el.scrollHeight);
    const baseline = await contentHeight();
    await open.tap();
    const buttons=page.locator('[role=dialog] button');
    for(const [index,expected] of [[1,110],[1,125],[1,150],[2,100],[0,90],[0,80],[2,100],[1,110],[1,125],[1,150]]){
      await buttons.nth(index).tap();
      await page.waitForFunction(p=>document.querySelector('header button').getAttribute('aria-label').endsWith(p+'%'),expected);
      const size=await page.evaluate(()=>parseFloat(getComputedStyle(document.querySelector('input')).fontSize));
      assert(size*expected/100>=15.99, 'input focus size '+size+' at '+expected);
    }
    await open.tap();
    await page.locator('[role=dialog]').waitFor({state:'hidden'});
    await page.evaluate(()=>{document.querySelector('main').scrollTop=600;});
    await page.waitForFunction(()=>document.querySelector('main').scrollTop>400);
    const metrics=await page.evaluate(()=>{
      const bar=document.querySelector('[data-testid=closing-persistent-total]');
      const nav=document.querySelector('nav');
      return [getComputedStyle(bar).position,bar.getBoundingClientRect().top-nav.getBoundingClientRect().bottom,nav.getBoundingClientRect().height];
    });
    console.log(name, 'zoom',width,height,lang,metrics);
    // Some WebKit builds return box geometry in local CSS pixels even under
    // zoom. Verify physical scaling from the unscaled parent scroll extent.
    const scaled = await contentHeight();
    const factor = await page.locator('.erp-page-scale').evaluate(el=>getComputedStyle(el).zoom);
    console.log('scale evidence', baseline, scaled, factor);
    assert(scaled > baseline*1.4 && scaled < baseline*1.7, '150% content extent '+scaled+'/'+baseline);
    if(height>500) assert(Math.abs(metrics[1])<3,'sticky offset '+metrics[1]);
    else assert.equal(metrics[0],'static');
    const padding = await page.evaluate(()=>{
      const bar=document.querySelector('[data-testid=closing-persistent-total]');
      return [parseFloat(getComputedStyle(document.querySelector('main')).scrollPaddingTop),
        Math.ceil((42+(getComputedStyle(bar).position==='static'?0:bar.offsetHeight))*1.5)+8];
    });
    assert.equal(padding[0],padding[1], 'scroll padding '+padding);
    await page.locator('#end').tap();
    assert.equal(await page.locator('#end').textContent(),'OK');
    assert.equal(await page.locator('input').inputValue(),'unchanged');
    await page.reload();
    await page.locator('header button[aria-label$="150%"]').tap();
    await buttons.nth(2).tap();
    await page.locator('header button[aria-label$="100%"]').waitFor();
    await page.waitForFunction(h=>Math.abs(document.querySelector('main').scrollHeight-h)<3,baseline);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS zoom',width,height,lang);
  }
}

async function checkPortalModules(browser, engine) {
  const context = await browser.newContext({ viewport:{width:390,height:844}, serviceWorkers:'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort());
  const page = await context.newPage();
  const fixture = mkdtempSync('./portal-modules-');
  try {
    writeFileSync(fixture+'/index.html','<meta charset="UTF-8"><main>Module checks</main>');
    await page.goto('http://127.0.0.1:4173/'+basename(fixture)+'/index.html');
    const modules = ['OwnerDashboard','ManagerDashboardERP','EmployeeDashboardERP','DriverDashboardERP',
      'CustomerPortal','PartnerPortal','SupplierPortalERP','PlatformOwnerPortal','SalesDashboard',
      'CEODashboard','BranchAnalytics','DebtManagement','Reports','retail/pos/RetailCashier',
      'restaurant/RestaurantPOS','EnterprisePurchaseCommandCenter','InventoryCommandCenter','Payroll','Treasury'];
    for (const path of modules) {
      const kind=await page.evaluate(async key => typeof (await import('/src/pages/'+key+'.jsx')).default,path);
      assert(['function','object'].includes(kind), path+' component missing');
      console.log('PASS portal module',engine,path,kind);
    }
  } finally { await context.close(); rmSync(fixture,{recursive:true,force:true}); }
}
