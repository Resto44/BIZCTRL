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
      import KPICard from '/src/components/shared/KPICard.jsx';
      import '/src/index.css';
      const rtl = new URLSearchParams(location.search).has('rtl');
      document.documentElement.dir = rtl ? 'rtl' : 'ltr';
      const labels = rtl ? ['إجمالي المبيعات', 'مصاريف التشغيل', 'الرصيد المتبقي', 'صافي الربح'] :
        ['Total sales', 'Operating expenses', 'Outstanding balance', 'Net profit'];
      createRoot(document.querySelector('#root')).render(<main style={{padding:16}}>
        <div className="owner-kpi-grid">{labels.map(label => <KPICard key={label} label={label}
          value="SAR 12,345,678.90" sublabel="12%" icon={Wallet} />)}</div>
      </main>);
    `);
    for (const [name, engine, options] of [['Chrome', chromium, {channel:'chrome'}], ['WebKit', webkit, {}]]) {
      const browser = await engine.launch(options);
      try {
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
            await page.close();
          }
        }
        console.log(name + ' passed at four viewport widths in LTR and RTL');
      } finally { await browser.close(); }
    }
  } finally { rmSync(fixture, {recursive:true,force:true}); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
