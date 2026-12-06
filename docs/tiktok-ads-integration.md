# BizCTRL TikTok Pixel

Account: BizCTRL — `7713127736751505429`.
Pixel: BizCTRL Website — `DC58ITRC77U8S1HK7T1G` (created November 28, 2026).

## Configuration

Set `VITE_TIKTOK_PIXEL_ID` in Vercel production. No Events API token is included in client code.
Automatic Advanced Matching OFF; enhanced data postback OFF; first-party cookies permitted only after explicit website marketing consent.
SDK `historyObserver: false` prevents automatic SPA pageviews. The root landing page alone is eligible. Unknown query parameters, fragments and private referrers block loading; a bounded `ttclid` and public pricing/features anchors are permitted.
Consent uses `bizctrl.marketing-consent.v1`, separately from Google Analytics. GPC and DNT override consent. No script loads before opt-in. On leaving the allowed context, consent is revoked and this document never re-grants, preventing replay of buffered private data. Changing a loaded Pixel's consent reloads the document.

## Scope and verification

Browser measurement covers the public landing page. After an opted-in owner submits the registration form, the database queues CompleteRegistration on insertion of the new email account. A private cron job delivers batches to TikTok every two minutes. Retries reuse the same event ID. Only the canonical registration URL and an optional TikTok first-party browser cookie accompany the event. The server reads the access token from Supabase Vault under tiktok_events_api_bizctrl. Subscription payments are outside this integration.

Official SDK documentation: https://business-api.tiktok.com/portal/docs/work-with-single-page-applications/v1.3
