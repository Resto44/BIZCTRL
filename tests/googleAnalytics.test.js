import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyticsPage, createAnalytics, readAnalyticsConsent } from '../src/lib/googleAnalytics';
function setup(options = {}, stored = null) {
  const win = { location: { hostname: 'mybizctrl.site' }, navigator: {}, localStorage: { getItem: () => stored, setItem: vi.fn() } };
  const writes = [];
  const doc = { createElement: () => ({}), head: { appendChild: vi.fn() }, get cookie() { return '_ga=legacy; session=keep'; }, set cookie(value) { writes.push(value); } };
  const analytics = createAnalytics({ window: win, document: doc, production: true, measurementId: 'G-TEST123', ...options });
  return { win, doc, writes, analytics, commands: () => (win.dataLayer || []).map(args => Array.from(args)) };
}
describe('background cookieless analytics', () => {
  it('sets all consent to denied before initialization and never grants it', () => {
    const { analytics, commands, doc } = setup(); analytics.update('/'); analytics.update('/reports');
    expect(commands()[0]).toEqual(['consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }]);
    expect(JSON.stringify(commands())).not.toContain('granted');
    expect(doc.head.appendChild).toHaveBeenCalledTimes(1);
  });
  it('honors a previously declined choice without loading Google', () => {
    const { analytics, doc } = setup({}, 'denied'); analytics.update('/'); expect(doc.head.appendChild).not.toHaveBeenCalled();
  });
  it('honors GPC and Do Not Track', () => {
    for (const signal of [{globalPrivacyControl: true}, {doNotTrack: '1'}]) {
      const { analytics, win, doc } = setup(); win.navigator = signal; analytics.update('/'); expect(doc.head.appendChild).not.toHaveBeenCalled();
    }
  });
  it('removes legacy analytics cookies without creating cookies or saving consent', () => {
    const { analytics, writes, win, commands } = setup(); analytics.update('/');
    expect(writes).toHaveLength(3); expect(writes.every(w => w.startsWith('_ga=;Max-Age=0;'))).toBe(true);
    expect(win.localStorage.setItem).not.toHaveBeenCalled(); expect(commands()[0][2].analytics_storage).toBe('denied');
  });
  it('uses only an existing explicit grant and preserves its cookies', () => {
    const { analytics, commands, writes, win } = setup({}, 'granted'); analytics.update('/');
    expect(commands()[0][2]).toEqual({ analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    expect(writes).toHaveLength(0); expect(win.localStorage.setItem).not.toHaveBeenCalled();
  });
  it('revokes a saved grant immediately and clears cookies when another tab opts out', () => {
    const { analytics, win, commands, writes } = setup({}, 'granted'); analytics.update('/');
    win.localStorage.getItem = () => 'denied'; analytics.update('/reports');
    expect(win['ga-disable-G-TEST123']).toBe(true);
    expect(commands().filter(c => c[0] === 'event')).toHaveLength(1);
    expect(commands().at(-1)).toEqual(['consent','update',{analytics_storage:'denied'}]);
    expect(writes).toHaveLength(3);
  });
  it('browser privacy signals override existing grants', () => {
    const {analytics,win,doc}=setup({},'granted'); win.navigator.globalPrivacyControl=true; analytics.update('/');
    expect(doc.head.appendChild).not.toHaveBeenCalled();
  });
  it('deduplicates SPA views and updates safe defaults', () => {
    const { analytics, commands } = setup(); analytics.update('/'); analytics.update('/'); analytics.update('/reports');
    expect(commands().filter(c => c[0] === 'event')).toHaveLength(2);
    expect(commands().filter(c => c[0] === 'config').at(-1)[2]).toMatchObject({page_location:'https://mybizctrl.site/reports',send_page_view:false});
  });
  it('excludes private routes and strips query strings/fragments', () => {
    expect(analyticsPage('/reports?email=private@example.com#token')).toEqual({page_location:'https://mybizctrl.site/reports',page_title:'BizCTRL | Reports',page_referrer:''});
    const { analytics, win, commands } = setup(); analytics.update('/reports'); analytics.update('/platform-owner/users');
    expect(win['ga-disable-G-TEST123']).toBe(true); expect(commands().filter(c => c[0] === 'event')).toHaveLength(1);
    for (const path of ['/customer-portal','/auth/invite','/reset-password','/reports/private-id','/unknown']) expect(analyticsPage(path)).toBeNull();
  });
  it('does not load in development, previews or without a valid measurement ID', () => {
    for (const options of [{production:false},{measurementId:''},{measurementId:'invalid'},{window:{location:{hostname:'preview.vercel.app'}}}]) {
      const {analytics,doc}=setup(options); analytics.update('/'); expect(doc.head.appendChild).not.toHaveBeenCalled();
    }
  });
  it('tolerates unavailable storage and renders no user interface', () => {
    expect(readAnalyticsConsent({getItem:()=>{throw Error('blocked');}})).toBeNull();
    const component = readFileSync(new URL('../src/components/AnalyticsConsent.jsx', import.meta.url),'utf8');
    expect(component).toContain('return null;'); expect(component).not.toContain('<button'); expect(component).not.toContain('<section');
  });
});

it('routes one completed owner signup to GA4 when Ads loaded first', () => {
  const { analytics, doc, win, commands } = setup();
  win.location = new URL('https://mybizctrl.site/erp-register?owner=1');
  const storage = new Map();
  win.localStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  doc.getElementById = id => id === 'bizctrl-google-ads' ? {} : null;
  analytics.update(win.location.pathname);
  const user = { id: 'local-only-id', identities: [{}] };
  analytics.ownerSignup({ ...user, identities: [] });
  expect(commands().filter(c => c[1] === 'sign_up')).toHaveLength(0);
  analytics.ownerSignup(user);
  analytics.ownerSignup(user);
  const sent = commands().filter(c => c[1] === 'sign_up');
  expect(sent).toHaveLength(1);
  expect(sent[0][2]).toMatchObject({ send_to: 'G-TEST123', method: 'email' });
  expect(JSON.stringify(sent)).not.toContain(user.id);
  expect(doc.head.appendChild).not.toHaveBeenCalled();
  expect(commands()[0]).toEqual(['consent', 'update', { analytics_storage: 'denied' }]);
});

describe('social traffic attribution', () => {
  it.each([
    ['?utm_source=ig&utm_medium=paid_social&email=secret', '', 'instagram', 'paid_social'],
    ['', 'https://l.facebook.com/secret', 'facebook', 'social'],
    ['?ttclid=secret', '', 'tiktok', 'social'],
    ['', 'https://youtu.be/secret', 'youtube', 'social'],
    ['?utm_source=snapchat', '', 'snapchat', 'social'],
  ])('attributes %s %s once', (search, referrer, source, medium) => {
    const { win, doc } = setup();
    win.location.search = search;
    doc.referrer = referrer;
    const tracker = createAnalytics({ window: win, document: doc, production: true, measurementId: 'G-TEST' });
    tracker.update('/');
    tracker.update('/');
    tracker.update('/erp-register');
    const events = win.dataLayer.filter(c => c[0] === 'event');
    expect(events.filter(c => c[1] === 'page_view')).toHaveLength(2);
    expect(events.filter(c => c[1] === 'social_visit')).toHaveLength(1);
    expect(events[0][2]).toMatchObject({ campaign_source: source, campaign_medium: medium });
    expect(JSON.stringify(win.dataLayer)).not.toContain('secret');
  });
  it('rejects spoofed referrers and preserves blocked-cookie page views', () => {
    const { win, doc } = setup();
    doc.referrer = 'https://notinstagram.com/';
    Object.defineProperty(doc, 'cookie', { get() { throw Error('blocked'); } });
    const tracker = createAnalytics({ window: win, document: doc, production: true, measurementId: 'G-TEST' });
    tracker.update('/');
    expect(win.dataLayer.filter(c => c[0] === 'event')).toHaveLength(1);
    expect(JSON.stringify(win.dataLayer)).not.toContain('instagram');
  });
});
