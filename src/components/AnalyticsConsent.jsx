import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ANALYTICS_CONSENT_KEY } from '@/lib/googleAnalytics';

import { analytics } from '@/lib/analyticsRuntime';

// No banner. Only a previously saved explicit grant permits analytics cookies.
export default function GoogleAnalytics() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    analytics.update(pathname);
    const sync = event => {
      if (event.key === ANALYTICS_CONSENT_KEY || event.key === null) analytics.update(pathname);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [pathname]);
  return null;
}
