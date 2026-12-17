import { useLanguage } from '@/lib/LanguageContext';
import { clearOptionalCookies, measurementBlocked, saveBrowserChoices } from '@/lib/cookiePreferences';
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

const labels = {
  en: {
    title: 'Cookie preferences', essential: 'Essential storage keeps sign-in and workspace settings working. Before you choose, Google Analytics may measure visits without cookies.',
    stats: 'Google Analytics · visits and traffic sources', ads: 'Google Ads and TikTok · ad visits and registrations',
    reject: 'Essential only', accept: 'Allow all', save: 'Save choices', policy: 'Privacy policy',
    error: 'Could not save. Check your browser storage permissions.', locked: 'Your browser privacy signal blocks optional tracking.',
  },
  ar: {
    title: 'إعدادات ملفات تعريف الارتباط', essential: 'التخزين الضروري يحافظ على تسجيل الدخول وإعدادات العمل. قبل اختيارك قد يقيس Google Analytics الزيارات دون ملفات تعريف الارتباط.',
    stats: 'Google Analytics · الزيارات ومصادرها', ads: 'Google Ads وTikTok · زيارات الإعلانات والتسجيلات',
    reject: 'الضرورية فقط', accept: 'السماح بالكل', save: 'حفظ الخيارات', policy: 'سياسة الخصوصية',
    error: 'تعذر الحفظ. تحقق من أذونات التخزين في المتصفح.', locked: 'يمنع المتصفح التتبع الاختياري.',
  },
  fa: {
    title: 'تنظیمات کوکی‌ها', essential: 'ذخیره‌سازی ضروری برای ورود و تنظیمات محیط کار است. پیش از انتخاب شما، گوگل آنالیتیکس ممکن است بازدیدها را بدون کوکی اندازه‌گیری کند.',
    stats: 'گوگل آنالیتیکس · بازدیدها و منبع آن‌ها', ads: 'گوگل ادز و تیک‌تاک · بازدیدهای تبلیغاتی و ثبت‌نام',
    reject: 'فقط ضروری', accept: 'پذیرش همه', save: 'ذخیرهٔ انتخاب‌ها', policy: 'حریم خصوصی',
    error: 'ذخیره نشد. اجازهٔ ذخیره‌سازی مرورگر را بررسی کنید.', locked: 'مرورگر شما ردیابی اختیاری را مسدود کرده است.',
  },
};

export default function TikTokPixel() {
  const { pathname, search, hash } = useLocation();
  const { lang, dir } = useLanguage();
  const copy = labels[lang] || labels.en;
  const marketing = pixel.enabled || adsAvailable;
  const locked = privacyOptOut();
  const [choice, setChoice] = useState(savedChoice);
  const [stats, setStats] = useState(false);
  const [ads, setAds] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showChoices, setShowChoices] = useState(false);

  useEffect(() => {
    const refresh = () => {
      const saved = measurementBlocked() ? 'denied' : savedChoice();
      const ga = measurementBlocked() ? 'denied' : readAnalyticsConsent();
      setChoice(marketing ? saved : ga);
      setStats(!locked && ga === 'granted');
      setAds(!locked && saved === 'granted');
      setShowChoices(false);
      setFailed(false);
      pixel.update(pathname);
      syncGoogleAds();
      if (pixel.enabled || adsAvailable || analytics.enabled) {
        clearOptionalCookies(document, window.location.hostname, !locked && ga === 'granted', !locked && saved === 'granted');
      }
    };
    const sync = event => {
      if ([TIKTOK_MARKETING_CONSENT_KEY, ADS_CHOICE, ANALYTICS_CONSENT_KEY, null].includes(event.key)) refresh();
    };
    const openPreferences = () => {
      refresh();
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
  }, [pathname, search, hash, locked, marketing]);

  if (!marketing && !analytics.enabled) return null;
  if ((locked || dismissed) && !showChoices) return null;
  if (!showChoices && (pathname !== '/' || choice !== null)) return null;

  function choose(value) {
    const entries = [];
    if (analytics.enabled) entries.push([ANALYTICS_CONSENT_KEY, value ?? (stats ? 'granted' : 'denied')]);
    if (marketing) {
      const next = value ?? (ads ? 'granted' : 'denied');
      entries.push([ADS_CHOICE, next], [TIKTOK_MARKETING_CONSENT_KEY, next]);
    }
    const ok = saveBrowserChoices(entries);
    analytics.update(pathname);
    window.dispatchEvent(new Event('bizctrl:marketing-consent-changed'));
    if (!ok) {
      setFailed(true);
      setShowChoices(true);
    }
  }

  const style = 'min-h-11 rounded-lg border border-slate-400 px-3 py-2 font-medium hover:bg-blue-50 focus-visible:ring-2';
  return (
    <section role="region" aria-label={copy.title} dir={dir} lang={lang}
      className="fixed max-h-[80dvh] overflow-y-auto bottom-[max(1rem,env(safe-area-inset-bottom))] left-3 right-3 z-[100] mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-4 text-start text-sm text-slate-900 shadow-xl">
      <h2 className="font-bold">{copy.title}</h2>
      <p className="my-2">{locked ? copy.locked : copy.essential} <a className="underline" href="/privacy">{copy.policy}</a></p>
      {analytics.enabled && <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="size-5 shrink-0" checked={stats} disabled={locked} onChange={e => setStats(e.target.checked)} />
        {copy.stats}
      </label>}
      {marketing && <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="size-5 shrink-0" checked={ads} disabled={locked} onChange={e => setAds(e.target.checked)} />
        {copy.ads}
      </label>}
      {failed && <p role="alert" className="text-red-800">{copy.error}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" className={style} onClick={() => choose('denied')}>{copy.reject}</button>
        {!locked && <button type="button" className={style} onClick={() => choose('granted')}>{copy.accept}</button>}
        {!locked && <button type="button" className="col-span-2 min-h-11 rounded-lg bg-blue-700 text-white" onClick={() => choose(null)}>{copy.save}</button>}
        {(showChoices || failed) && <button type="button" className={style} onClick={() => { setDismissed(true); setShowChoices(false); setFailed(false); }}>
          {lang === 'ar' ? 'إغلاق' : lang === 'fa' ? 'بستن' : 'Close'}
        </button>}
      </div>
    </section>
  );
}

export function MarketingPrivacyButton() {
  const { lang } = useLanguage();
  if (!pixel.enabled && !adsAvailable && !analytics.enabled) return null;
  return (
    <button type="button" className="w-fit text-start hover:text-white"
      onClick={() => window.dispatchEvent(new Event('bizctrl:open-marketing-preferences'))}>
      {(labels[lang] || labels.en).title}
    </button>
  );
}
