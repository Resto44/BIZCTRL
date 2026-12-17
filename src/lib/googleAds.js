import { measurementBlocked } from './cookiePreferences';
const tag = 'AW-18601213116';
const signup = tag + '/RwATCJ75r8EdELz536VF';
const SIGNUP_HANDOFF_MS = 1000;
export const ADS_CHOICE = 'bizctrl.google-ads-consent.v1';
export const adsAvailable = import.meta.env.PROD && window.location.hostname === 'mybizctrl.site';
let active = false;
let configured = false;
let lastLanding = '';

function command(..._args) {
  /** @type {Window & {dataLayer?: IArguments[]}} */
  const adsWindow = window;
  adsWindow.dataLayer = adsWindow.dataLayer || [];
  adsWindow.dataLayer.push(arguments);
}

export function syncGoogleAds() {
  if (!adsAvailable) return false;
  const location = window.location;
  const query = new URLSearchParams(location.search);
  // Ignore Tag Assistant debug parameters for route eligibility, never forward them.
  query.delete('gtm_debug');
  query.delete('_dbg');
  const landing = location.pathname === '/' && [...query.keys()].every(key =>
    ['gclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].includes(key));
  const owner = location.pathname === '/erp-register' && query.get('owner') === '1' &&
    [...query.keys()].every(key => ['owner', 'plan', 'returnTo'].includes(key));
  let allowed = false;
  try {
    allowed = !measurementBlocked() && (landing || owner) && ['', '#pricing', '#features', '#portal-access', '#industries', '#tutorials'].includes(location.hash) &&
      localStorage.getItem(ADS_CHOICE) === 'granted' &&
      localStorage.getItem('bizctrl.marketing-consent.v1') === 'granted' &&
      !('globalPrivacyControl' in navigator && navigator.globalPrivacyControl) && navigator.doNotTrack !== '1';
  } catch { /* Storage is unavailable. */ }
  if (allowed && !configured && !document.getElementById('bizctrl-google-analytics')) {
    command('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied' });
  }
  if (active !== allowed) {
    active = allowed;
    command('consent', 'update', { ad_storage: allowed ? 'granted' : 'denied',
      ad_user_data: allowed ? 'granted' : 'denied', ad_personalization: 'denied' });
  }
  if (!allowed || !landing) lastLanding = '';
  if (!allowed) return false;
  const page = new URL(location.pathname, location.origin);
  if (landing) {
    for (const key of ['gclid', 'gbraid', 'wbraid']) {
      const value = query.get(key);
      if (value && /^[A-Za-z0-9_-]{1,512}$/.test(value)) page.searchParams.set(key, value);
    }
    for (const key of ['gad_source', 'gad_campaignid']) {
      const value = query.get(key);
      if (value && /^\d{1,20}$/.test(value)) page.searchParams.set(key, value);
    }
  }
  if (!configured) {
    if (!document.getElementById('bizctrl-google-analytics')) {
      command('js', new Date());
      const script = document.createElement('script');
      script.id = 'bizctrl-google-ads';
      script.async = true;
      script.referrerPolicy = 'origin';
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + tag;
      document.head.appendChild(script);
    }
    command('config', tag, { send_page_view: false, allow_ad_personalization_signals: false,
      allow_enhanced_conversions: false, page_location: page.href, page_referrer: '' });
    configured = true;
  }
  // GA4 routes its page_view only to G-*. Send one sanitized Ads visit per
  // landing, never a conversion, and never copy the registration query.
  if (landing && lastLanding !== page.href) {
    command('event', 'page_view', { send_to: tag, page_location: page.href,
      page_title: 'BizCTRL', page_referrer: '', allow_ad_personalization_signals: false });
    lastLanding = page.href;
  }
  return true;
}

export function trackOwnerSignup(user) {
  try {
    if (!user?.id || !user.identities?.length ||
        window.location.pathname !== '/erp-register' || !syncGoogleAds()) return;
    const key = 'bizctrl.ads.owner-signup.' + user.id;
    if (localStorage.getItem(key)) return;
    const transaction = crypto.randomUUID();
    return new Promise(resolve => {
      // Route changes revoke Ads consent outside public marketing pages.
      // Let gtag process the conversion first, without making Auth depend on it.
      const finish = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(finish, SIGNUP_HANDOFF_MS);
      try {
        localStorage.setItem(key, transaction);
        command('event', 'conversion', { send_to: signup, transaction_id: transaction,
          page_location: window.location.origin + '/erp-register', page_referrer: '',
          event_callback: finish, event_timeout: SIGNUP_HANDOFF_MS });
      } catch {
        try { localStorage.removeItem(key); } catch { /* Storage is unavailable. */ }
        finish();
      }
    });
  } catch { /* Optional measurement must never interrupt registration. */ }
}
