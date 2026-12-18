import {test} from 'node:test';
import assert from 'node:assert/strict';
import {needsPurchasePreview, previewPurchasePdf} from '../src/lib/purchasePdfPreview.js';

test('purchase preview keeps Back available after cancellation and restores the invoice', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const nodes = [];
  let focused, removed = false;
  class Element extends EventTarget {
    style = {};
    dataset = {};
    append() {}
    setAttribute() {}
    showModal() { this.open = true; }
    close() { this.dispatchEvent(new Event('close')); }
    remove() { removed = true; }
    focus() { focused = this; }
  }
  const trigger = new Element();
  trigger.isConnected = true;
  const nav = {userAgent:'Desktop', canShare:()=>true, share:async()=>{
    throw new DOMException('Cancelled','AbortError');
  }};
  try {
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:nav});
    globalThis.window = new EventTarget();
    globalThis.document = {
      activeElement:trigger, body:new Element(), querySelector:()=>null,
      createElement(tag){const el = new Element();el.tag=tag;nodes.push(el);return el;},
    };
    assert.equal(needsPurchasePreview(),false);
    nav.userAgent='iPhone';
    assert.equal(needsPurchasePreview(),true);
    nav.userAgent='Safari';
    nav.platform='MacIntel';
    nav.maxTouchPoints=5;
    assert.equal(needsPurchasePreview(),true);
    previewPurchasePdf(new Blob(['%PDF-1.4']), 'invoice.pdf', 'fa', 2);
    const [back,share]=nodes.filter(el=>el.tag==='button');
    assert.equal(nodes[0].open,true);
    assert.equal(focused,back);
    assert.match(back.textContent,/برگشت/);
    await share.onclick();
    assert.equal(removed,false);
    nav.canShare=()=>false;
    await share.onclick();
    assert.equal(removed,false);
    back.onclick();
    assert.equal(removed,true);
    assert.equal(focused,trigger);
    await assert.rejects(fetch(nodes.find(el=>el.tag==='iframe').src));
  } finally {
    delete globalThis.window;
    delete globalThis.document;
    if (original) Object.defineProperty(globalThis,'navigator',original);
    else delete globalThis.navigator;
  }
});
