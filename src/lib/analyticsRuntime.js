import { createAnalytics } from './googleAnalytics';

export const analytics = createAnalytics({ window, document, measurementId: import.meta.env.VITE_GA_MEASUREMENT_ID, production: import.meta.env.PROD });
