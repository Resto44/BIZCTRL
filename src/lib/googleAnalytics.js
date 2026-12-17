import { measurementBlocked } from './cookiePreferences';
// Only fixed page names are sent. Never pass URLs, user records or ERP data to GA.
export const ANALYTICS_CONSENT_KEY = 'bizctrl.analytics-consent.v1';
const ORIGIN = 'https://mybizctrl.site';
const PAGES = new Map(Object.entries({
  '/': 'Home', '/erp-login': 'Login', '/erp-register': 'Registration',
  '/terms': 'Terms', '/privacy': 'Privacy', '/refund': 'Refund', '/contact': 'Contact', '/help': 'Help',
  '/owner-command-center': 'Owner dashboard', '/dashboard': 'Dashboard',
  '/executive-command-center': 'Executive dashboard', '/sales': 'Sales',
  '/sales/invoices': 'Sales invoices', '/purchases': 'Purchases', '/expenses': 'Expenses',
  '/product-management': 'Products', '/inventory': 'Inventory', '/inventory/stock': 'Stock',
  '/inventory/operations': 'Inventory operations', '/inventory/control': 'Inventory control',
  '/reports': 'Reports', '/sales-dashboard': 'Sales dashboard', '/pos': 'POS',
  '/restaurant/pos': 'Restaurant POS', '/retail/cashier': 'Retail POS',
}));
export function analyticsPage(pathname) {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  const title = PAGES.get(path);
  return title ? { page_location: ORIGIN + path, page_title: `BizCTRL | ${title}`, page_referrer: '' } : null;
}
export function readAnalyticsConsent(storage) {
  try { const value = (storage || window.localStorage).getItem(ANALYTICS_CONSENT_KEY); return ['granted', 'denied'].includes(value) ? value : null; }
  catch { return null; }
}

const SOCIAL_DOMAINS = {
  instagram: ['instagram.com'],
  facebook: ['facebook.com', 'fb.com', 'fb.me', 'messenger.com'],
  tiktok: ['tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
  snapchat: ['snapchat.com', 'snap.com'],
  twitter: ['x.com', 'twitter.com', 't.co'],
  linkedin: ['linkedin.com', 'lnkd.in'],
  whatsapp: ['whatsapp.com', 'wa.me'],
  telegram: ['t.me', 'telegram.org'],
  pinterest: ['pinterest.com', 'pin.it'],
  reddit: ['reddit.com', 'redd.it'],
  threads: ['threads.net', 'threads.com'],
  discord: ['discord.com', 'discord.gg'],
  bluesky: ['bsky.app'],
};
const ALIASES = new Map(Object.entries({
  ig: 'instagram', fb: 'facebook', yt: 'youtube', tt: 'tiktok', snap: 'snapchat',
  x: 'twitter', wa: 'whatsapp', tg: 'telegram', meta: 'meta',
}));
const MEDIA = new Set(['social', 'organic_social', 'paid_social', 'social_paid', 'social_media', 'social-media', 'paid-social', 'cpc', 'referral', 'organic', 'video', 'paid', 'bio']);

function networkForHost(host) {
  return Object.keys(SOCIAL_DOMAINS).find(network =>
    SOCIAL_DOMAINS[network].some(domain => host === domain || host.endsWith('.' + domain)));
}

// Only send known platform and medium labels. Never forward user-provided URLs or IDs.
function socialEntry(location, referrer) {
  const params = new URLSearchParams(location.search);
  const source = (params.get('utm_source') || '').trim().toLowerCase();
  let network = ALIASES.get(source) || (Object.hasOwn(SOCIAL_DOMAINS, source) ? source : networkForHost(source));
  if (!network && (source || params.has('gclid') || params.has('gbraid') || params.has('wbraid'))) return {};
  if (!network && params.has('ttclid')) network = 'tiktok';
  if (!network && referrer) {
    try {
      const url = new URL(referrer);
      if (['https:', 'http:'].includes(url.protocol)) network = networkForHost(url.hostname);
    } catch { return {}; }
  }
  if (!network) return {};
  const medium = (params.get('utm_medium') || '').toLowerCase();
  return {
    campaign_source: network,
    campaign_medium: MEDIA.has(medium) ? medium : 'social',
    social_network: network,
  };
}

export function createAnalytics({ window: win, document: doc, measurementId, production }) {
  const enabled = production && win.location.hostname === 'mybizctrl.site' && /^G-[A-Z0-9]+$/.test(measurementId || '');
  const entry = socialEntry(win.location, doc.referrer);
  let loaded = false;
  let previous = null;
  let activeConsent = null;
  const disableKey = `ga-disable-${measurementId}`;
  function command() { win.dataLayer.push(arguments); }
  function update(pathname) {
    if (!enabled) return;
    const page = analyticsPage(pathname);
    if (page && !loaded) Object.assign(page, entry);
    // Honor previous opt-outs and browser privacy signals without displaying UI.
    const savedConsent = readAnalyticsConsent({ getItem: key => win.localStorage.getItem(key) });
    const optedOut = measurementBlocked() || savedConsent === 'denied' || win.navigator?.globalPrivacyControl === true || win.navigator?.doNotTrack === '1';
    const storageConsent = !optedOut && savedConsent === 'granted' ? 'granted' : 'denied';
    win[disableKey] = optedOut || !page;
    if (storageConsent !== 'granted' && activeConsent !== 'denied') clearLegacyCookies();
    if (loaded && activeConsent !== storageConsent) {
      command('consent', 'update', { analytics_storage: storageConsent });
      activeConsent = storageConsent;
    }
    if (win[disableKey]) { previous = null; return; }
    if (!loaded) {
      win.dataLayer = win.dataLayer || [];
      const adsLoaded = doc.getElementById?.('bizctrl-google-ads');
      if (adsLoaded) command('consent', 'update', { analytics_storage: storageConsent });
      else command('consent', 'default', { analytics_storage: storageConsent, ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
      activeConsent = storageConsent;
      command('set', { ads_data_redaction: true, url_passthrough: false });
      if (!adsLoaded) command('js', new Date());
      command('config', measurementId, { ...page, send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, cookie_flags: 'SameSite=Lax;Secure' });
      if (!adsLoaded) {
        const script = doc.createElement('script');
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
        script.id = 'bizctrl-google-analytics';
        doc.head.appendChild(script);
      }
      loaded = true;
    }
    // Set safe defaults for automatic session/engagement events too.
    command('config', measurementId, { ...page, send_page_view: false });
    if (previous !== page.page_location) {
      command('event', 'page_view', { ...page, send_to: measurementId });
      if (previous === null && page.social_network) {
        command('event', 'social_visit', { ...page, send_to: measurementId });
      }
      previous = page.page_location;
    }
  }
  function clearLegacyCookies() {
    // Remove analytics cookies when consent is absent or withdrawn.
    let cookies;
    try { cookies = doc.cookie || ''; } catch { return; }
    for (const item of cookies.split(';')) {
      const name = item.split('=')[0].trim();
      if (!/^_ga(?:_|$)/.test(name)) continue;
      for (const domain of ['', ';domain=mybizctrl.site', ';domain=.mybizctrl.site']) {
        try { doc.cookie = `${name}=;Max-Age=0;path=/${domain};SameSite=Lax;Secure`; } catch { return; }
      }
    }
  }
  function ownerSignup(user) {
    try {
      if (!enabled || !user?.id || !user.identities?.length || win.location.pathname !== '/erp-register') return;
      const params = new URLSearchParams(win.location.search);
      if (params.get('owner') !== '1' || params.has('token')) return;
      update('/erp-register');
      if (!loaded || win[disableKey]) return;
      const key = 'bizctrl.analytics.owner-signup.' + user.id;
      if (win.localStorage.getItem(key)) return;
      win.localStorage.setItem(key, '1');
      command('event', 'sign_up', { ...analyticsPage('/erp-register'), method: 'email', send_to: measurementId });
    } catch { /* Measurement must never interrupt registration. */ }
  }
  return { enabled, update, ownerSignup };
}
