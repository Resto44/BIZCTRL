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
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); document.getElementById('bizctrl-google-ads')?.remove(); });

it('requires explicit Google Ads consent and respects withdrawal', () => {
  localStorage.setItem(legacy, 'granted');
  expect(ads.syncGoogleAds()).toBe(false);
  localStorage.setItem(key, 'granted');
  expect(ads.syncGoogleAds()).toBe(true);
  localStorage.setItem(key, 'denied');
  expect(ads.syncGoogleAds()).toBe(false);
});
it('sends a single conversion for a new owner identity and excludes form views and repeat responses', () => {
  localStorage.setItem(legacy, 'granted');
  localStorage.setItem(key, 'granted');
  const conversions = () => window.dataLayer.filter(args => args[1] === 'conversion');
  ads.syncGoogleAds();
  ads.trackOwnerSignup({ id: 'repeat', identities: [] });
  expect(conversions()).toHaveLength(0);
  const user = { id: 'new-owner', identities: [{}] };
  ads.trackOwnerSignup(user);
  ads.trackOwnerSignup(user);
  expect(conversions()).toHaveLength(1);
  expect(conversions()[0][2].send_to).toBe('AW-18601213116/RwATCJ75r8EdELz536VF');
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
