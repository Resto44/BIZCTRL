import { ADS_CHOICE, adsAvailable, syncGoogleAds } from '@/lib/googleAds';
import { ANALYTICS_CONSENT_KEY, readAnalyticsConsent } from '@/lib/googleAnalytics';
import { analytics } from '@/lib/analyticsRuntime';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { createTikTokPixel, TIKTOK_MARKETING_CONSENT_KEY } from '@/lib/tiktokPixel';

const pixel = createTikTokPixel({
  window,
  document,
  pixelId: import.meta.env.VITE_TIKTOK_PIXEL_ID,
  production: import.meta.env.PROD,
});

function savedChoice() {
  try {
    const value = window.localStorage.getItem(TIKTOK_MARKETING_CONSENT_KEY);
    // A previous TikTok-only grant cannot stand in for a Google Ads choice.
    // Keep refusals in force and offer a choice only if one is missing.
    if (adsAvailable && value === 'granted') {
      const adsChoice = window.localStorage.getItem(ADS_CHOICE);
      return ['granted', 'denied'].includes(adsChoice) ? adsChoice : null;
    }
    return ['granted', 'denied'].includes(value) ? value : null;
  } catch {
    return null;
  }
}

function privacyOptOut() {
  return ('globalPrivacyControl' in window.navigator && window.navigator.globalPrivacyControl === true) ||
    window.navigator?.doNotTrack === '1';
}

/**
 * Public-site advertising measurement only. No marketing scripts run before
 * explicit opt-in; the banner offers equally accessible allow / decline.
 * Consent can be withdrawn at any time using the privacy preferences link in the public footer.
 */
export default function TikTokPixel() {
  const { pathname, search, hash } = useLocation();
  const [analyticsChoice, setAnalyticsChoice] = useState(() => readAnalyticsConsent());
  const [choice, setChoice] = useState(savedChoice);
  const [showChoices, setShowChoices] = useState(false);

  useEffect(() => {
    const refresh = () => {
      pixel.update(pathname);
      syncGoogleAds();
      setChoice(savedChoice());
      setAnalyticsChoice(readAnalyticsConsent());
      setShowChoices(false);
    };
    const sync = event => {
      if (event.key === TIKTOK_MARKETING_CONSENT_KEY || event.key === ADS_CHOICE || event.key === null) refresh();
    };
    const openPreferences = () => {
      setAnalyticsChoice(readAnalyticsConsent());
      setShowChoices(true);
    };
    refresh();
    window.addEventListener('bizctrl:open-marketing-preferences', openPreferences);
    window.addEventListener('storage', sync);
    window.addEventListener('bizctrl:marketing-consent-changed', refresh);
    return () => {
      window.removeEventListener('bizctrl:open-marketing-preferences', openPreferences);
      window.removeEventListener('storage', sync);
      window.removeEventListener('bizctrl:marketing-consent-changed', refresh);
    };
  }, [pathname, search, hash]);

  // No marketing banners or scripts without a real Pixel ID and production origin.
  if ((!pixel.enabled && !adsAvailable) || privacyOptOut()) return null;
  if (!showChoices && (pathname !== '/' || choice !== null)) return null;

  function chooseAnalytics(value) {
    try {
      window.localStorage.setItem(ANALYTICS_CONSENT_KEY, value);
      setAnalyticsChoice(value);
      analytics.update(pathname);
    } catch {
      setAnalyticsChoice(readAnalyticsConsent());
    }
  }

  function choose(value) {
    try {
      window.localStorage.setItem(ADS_CHOICE, value);
      window.localStorage.setItem(TIKTOK_MARKETING_CONSENT_KEY, value);
    } catch {
      // If the browser blocks persistence, do not turn tracking on.
      setChoice(null);
      setShowChoices(true);
      return;
    }
    const pixelWasLoaded = Boolean(document.getElementById('bizctrl-tiktok-pixel'));
    setChoice(value);
    setShowChoices(false);
    window.dispatchEvent(new Event('bizctrl:marketing-consent-changed'));
    // Refresh synchronously loads the pixel on first opt-in. Reload only on withdrawal.
    if (pixelWasLoaded && value === 'denied') window.location.reload();
  }

  return (
    <section
      role="region"
      aria-label="Marketing tracking preferences"
      className="fixed max-h-[85dvh] overflow-y-auto bottom-4 left-4 right-4 z-[100] mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 shadow-xl"
    >
      {analytics.enabled && (
        <fieldset className="mb-3 border-b border-slate-200 pb-3">
          <legend className="font-semibold">Google Analytics cookies</legend>
          <p className="mt-1">Allow cookies to measure visits and traffic sources? You can change this in Marketing privacy.</p>
          <div className="mt-2 flex gap-2">
            {['denied', 'granted'].map(value => (
              <button key={value} type="button" aria-pressed={analyticsChoice === value}
                className="rounded-lg border px-4 py-2 aria-pressed:bg-blue-700 aria-pressed:text-white"
                onClick={() => chooseAnalytics(value)}>
                {value === 'granted' ? 'Allow analytics' : 'Decline analytics'}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <p className="font-semibold">Marketing measurement choices</p>
      <p className="mt-1 text-slate-700">
        If you allow it, BizCTRL uses TikTok Pixel and Google Ads to measure advertising visits and new owner registrations.
        We do not share restaurant data or payment details with these services. Tracking is off unless you agree.
        You can change your choice any time.
        {' '}<a className="underline" href="/privacy">Privacy policy</a>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="rounded-lg border border-slate-300 px-4 py-2 font-medium"
          onClick={() => choose('denied')}>No, thanks</button>
        <button type="button" className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white"
          onClick={() => choose('granted')}>Allow marketing measurement</button>
      </div>
    </section>
  );
}

/** An ordinary footer control; never a floating status badge. */
export function MarketingPrivacyButton() {
  if ((!pixel.enabled && !adsAvailable) || privacyOptOut()) return null;
  return (
    <button type="button" aria-label="Change marketing tracking preferences" className="w-fit text-start hover:text-white"
      onClick={() => window.dispatchEvent(new Event('bizctrl:open-marketing-preferences'))}>
      Marketing privacy
    </button>
  );
}
