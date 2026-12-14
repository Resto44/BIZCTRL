// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const key = 'bizctrl.google-ads-consent.v1';
const legacy = 'bizctrl.marketing-consent.v1';
let ads;
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('PROD', true);
  const storage = globalThis.localStorage;
  vi.stubGlobal('window', { localStorage: storage, location: new URL('https://mybizctrl.site/erp-register?owner=1'), dataLayer: [] });
  localStorage.clear();
  ads = await import('../src/lib/googleAds');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); document.getElementById('bizctrl-google-ads')?.remove(); });

it('requires explicit Google Ads consent and respects withdrawal', () => {
  localStorage.setItem(legacy, 'granted');
  expect(ads.syncGoogleAds()).toBe(false);
  localStorage.setItem(key, 'granted');
  expect(ads.syncGoogleAds()).toBe(true);
  localStorage.setItem(key, 'denied');
  expect(ads.syncGoogleAds()).toBe(false);
});
it('sends a single conversion for a new owner identity and excludes form views and repeat responses', async () => {
  localStorage.setItem(legacy, 'granted');
  localStorage.setItem(key, 'granted');
  const conversions = () => window.dataLayer.filter(args => args[1] === 'conversion');
  ads.syncGoogleAds();
  ads.trackOwnerSignup({ id: 'repeat', identities: [] });
  expect(conversions()).toHaveLength(0);
  const user = { id: 'new-owner', identities: [{}] };
  const handoff = ads.trackOwnerSignup(user);
  expect(ads.trackOwnerSignup(user)).toBeUndefined();
  expect(conversions()).toHaveLength(1);
  const payload = conversions()[0][2];
  expect(payload.send_to).toBe('AW-18601213116/RwATCJ75r8EdELz536VF');
  expect(payload.transaction_id).toBeTruthy();
  expect(payload.page_location).toBe('https://mybizctrl.site/erp-register');
  let finished = false;
  handoff.then(() => { finished = true; });
  await Promise.resolve();
  expect(finished).toBe(false);
  payload.event_callback();
  await handoff;
  expect(finished).toBe(true);
});
it('excludes invitation pages', () => {
  localStorage.setItem(legacy, 'granted');
  localStorage.setItem(key, 'granted');
  window.location.search = '?token=invite';
  expect(ads.syncGoogleAds()).toBe(false);
});

it('accepts aggregate identifiers only on consented ad landings and forwards numeric values', () => {
  window.location = new URL('https://mybizctrl.site/?gad_source=1&gad_campaignid=123&gclid=abc');
  expect(ads.syncGoogleAds()).toBe(false);
  localStorage.setItem(legacy, 'granted');
  localStorage.setItem(key, 'granted');
  expect(ads.syncGoogleAds()).toBe(true);
  const config = window.dataLayer.find(args => args[0] === 'config');
  const page = new URL(config[2].page_location);
  expect(page.searchParams.get('gad_campaignid')).toBe('123');
  expect(page.searchParams.get('gad_source')).toBe('1');
  expect(page.searchParams.get('gclid')).toBe('abc');
});


it('does not delay signup if Ads consent is denied or on non-owner paths', () => {
  const user = { id: 'synthetic-owner', identities: [{}] };
  localStorage.setItem(legacy, 'granted');
  localStorage.setItem(key, 'denied');
  expect(ads.trackOwnerSignup(user)).toBeUndefined();
  localStorage.setItem(key, 'granted');
  window.location = new URL('https://mybizctrl.site/');
  expect(ads.trackOwnerSignup(user)).toBeUndefined();
  expect(window.dataLayer.some(args => args[1] === 'conversion')).toBe(false);
});

it('releases navigation after one second when the Google tag does not respond', async () => {
  vi.useFakeTimers();
  localStorage.setItem(legacy, 'granted');
  localStorage.setItem(key, 'granted');
  let completed = false;
  const handoff = ads.trackOwnerSignup({ id: 'synthetic-owner', identities: [{}] });
  handoff.then(() => { completed = true; });
  await vi.advanceTimersByTimeAsync(999);
  expect(completed).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await handoff;
  expect(completed).toBe(true);
});


it('keeps Ads available on consented Tag Assistant URLs without sending debug parameters', async () => {
  localStorage.setItem(legacy, 'granted');
  localStorage.setItem(key, 'granted');
  window.location = new URL('https://mybizctrl.site/?_dbg=1&gtm_debug=x&gad_source=1');
  expect(ads.syncGoogleAds()).toBe(true);
  const page = new URL(window.dataLayer.find(args => args[0] === 'config')[2].page_location);
  expect([...page.searchParams.keys()]).toEqual(['gad_source']);
  window.location = new URL('https://mybizctrl.site/erp-register?owner=1&_dbg=1');
  const handoff = ads.trackOwnerSignup({ id: 'debug-synthetic-owner', identities: [{}] });
  const conversions = window.dataLayer.filter(args => args[1] === 'conversion');
  expect(conversions).toHaveLength(1);
  expect(conversions[0][2].page_location).toBe('https://mybizctrl.site/erp-register');
  conversions[0][2].event_callback();
  await handoff;
  window.location = new URL('https://mybizctrl.site/erp-register?owner=1&_dbg=1&token=invite');
  expect(ads.syncGoogleAds()).toBe(false);
  localStorage.setItem(key, 'denied');
  window.location = new URL('https://mybizctrl.site/erp-register?owner=1&_dbg=1');
  expect(ads.syncGoogleAds()).toBe(false);
});

it('routes one consented landing to Ads with a shared GA loader, excluding private paths and registration', () => {
  const loader = document.createElement('script');
  loader.id = 'bizctrl-google-analytics';
  document.head.appendChild(loader);
  const events = () => window.dataLayer.filter(args => args[0] === 'event');
  try {
    window.location = new URL('https://mybizctrl.site/?gclid=abc&utm_term=private#industries');
    localStorage.setItem(legacy, 'granted');
    ads.syncGoogleAds();
    expect(events()).toHaveLength(0);
    localStorage.setItem(key, 'granted');
    ads.syncGoogleAds();
    ads.syncGoogleAds();
    expect(document.getElementById('bizctrl-google-ads')).toBeNull();
    expect(events()).toHaveLength(1);
    expect(events()[0][1]).toBe('page_view');
    expect(events()[0][2]).toMatchObject({send_to:'AW-18601213116', page_location:'https://mybizctrl.site/?gclid=abc', page_referrer:''});
    window.location = new URL('https://mybizctrl.site/erp-register?owner=1');
    ads.syncGoogleAds();
    window.location = new URL('https://mybizctrl.site/reports');
    expect(ads.syncGoogleAds()).toBe(false);
    window.location = new URL('https://mybizctrl.site/?token=secret');
    expect(ads.syncGoogleAds()).toBe(false);
    expect(events()).toHaveLength(1);
  } finally { loader.remove(); }
});
