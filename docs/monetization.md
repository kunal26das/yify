# Monetization

Yify earns from two things: Yify Plus, a subscription, and one paced full-screen ad in the
Android app. The website and the desktop app show no ads.

## Yify Plus

Plus has four benefits and one extra:

- no Yify ads in the Android app (YouTube and streaming services may still show their own);
- unlimited custom lists, with a fair-use limit of 100 lists and 2,000 listed titles per account
  (free accounts keep 3 custom lists; Watchlist and Watched do not count);
- the diary's year in review (free accounts see a teaser);
- accent themes (free accounts keep the default accent);
- Anime under You, for signed-in subscribers.

Plus belongs to the signed-in account: the Firebase UID is the RevenueCat customer ID, and every
platform needs sign-in to use it. The copy lives in `src/features/monetization/plus/copy.ts` and
the benefits in `src/features/monetization/plus/benefits.ts`.

## Where Plus is sold

Owner decision: Plus is sold through web checkout everywhere. `plusMode()` in
`src/features/monetization/plus/mode.ts` picks one of two modes:

- **`web_checkout`, the website.** Visitors sign in with Google, pick a plan from the current
  offering and subscribe through RevenueCat Web Billing; Stripe processes the payment. The Plus
  page offers Restore purchases to signed-in visitors, and members see their plan and Manage
  subscription, which opens the management URL RevenueCat returns for the account.
- **`web_link`, the Android and desktop apps.** They never sell in the app. "Get Plus on the
  website" opens `/plus?source=<placement>` on the API origin (`EXPO_PUBLIC_API_ORIGIN`, by
  default `https://yify.expo.app`) in the browser, and the app re-reads the entitlement when the
  person comes back. Members see their plan, Manage subscription when a URL is available, and
  Refresh status.

The Android adapter (`src/features/monetization/platform/purchasesAdapter.ts`) only reads the
account's subscriber record from RevenueCat's REST API with the public Android key and a 10-second
timeout; it offers no plans and rejects purchases. The website and the desktop app read the
entitlement through RevenueCat's web SDK (`purchasesAdapter.web.ts`), which loads only when a
signed-in person opens a Plus surface or a gate needs the status.

The entitlement is cached on the device (`plus.entitlement.v1`) and cleared on sign-out and on
account deletion. A pending payment unlocks Plus once it is confirmed, without paying again.

The server checks the entitlement itself before serving Anime (`/api/v2/anime/access`), using
the `YIFY_SUBSCRIBER_*` server variables listed in `.env.example`.

## What the code relies on in RevenueCat

- the entitlement `remove_ads`, the only RevenueCat identifier the client reads;
- the current offering and its `$rc_monthly` and `$rc_annual` packages; the website offers the
  packages that carry a Web Billing product, monthly first and preselected.

Prices and products are never hard-coded. Every product stays attached to `remove_ads`, including
the products sold through Google Play in Yify 1.8 and earlier, so existing subscriptions keep
working.

## Keys and the sandbox rule

The RevenueCat keys come from `.env` (see `.env.example`) and are never committed:
`EXPO_PUBLIC_REVENUECAT_WEB_KEY`, `EXPO_PUBLIC_REVENUECAT_WEB_SANDBOX_KEY` and
`EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`.

`webBilling()` in `src/features/monetization/platform/webBilling.ts` uses the production Web
Billing key only on `yify.expo.app`. Everywhere else (previews, local runs, the desktop app and
test builds) checkout runs only with a sandbox key (`rcb_sb_…`); without one the Plus page offers no
checkout and can only read the entitlement with the production key. No real payment happens
outside production.

## Owner tasks

Prices, products, offerings, the Web Billing support email and the Stripe account are console
tasks for the owner; code and agents never change them. Stripe must be able to take payments
before the production website is expected to sell Plus.

## Plus bought in Yify 1.8 and earlier

Google Play publishing has ended. Plus bought through Google Play in Yify 1.8 or earlier keeps
working on the same account. Google Play bills it, so it is cancelled in Google Play › Payments &
subscriptions › Subscriptions, and refunds go through Google Play's refund process. The support
page, the terms and the privacy policy say the same.

## Ads in the Android app

One AdMob interstitial may show on the tap that opens a title. It never shows on or around a
YouTube player, for Plus members, while the entitlement is unknown, without consent from Google's
User Messaging Platform, or offline. There is no remote ad flag. The pacing constants live in
`src/features/monetization/ads/adPolicy.ts`:

| Constant | Value | Meaning |
| --- | --- | --- |
| `SESSION_WARMUP_OPENS` | 3 | title opens in a session before the first ad |
| `OPENS_PER_AD` | 4 | title opens between two ads |
| `MIN_AD_INTERVAL_MS` | 180,000 | at least 3 minutes between two ads |
| `TRAILER_GUARD_MS` | 30,000 | no ad within 30 seconds of a trailer request |
| `SESSION_IDLE_RESET_MS` | 1,800,000 | 30 minutes in the background start a new session |
| `AD_MAX_AGE_MS` | 3,300,000 | a loaded ad older than 55 minutes is discarded |
| `AD_PRESHOW_DELAY_MS` | 400 | the transition surface shows for 400 ms before the ad |
| `AD_OPEN_TIMEOUT_MS` | 2,000 | the title opens without the ad if it has not opened within 2 seconds |
| `AD_LOAD_BACKOFF_MS` | 30, 60 and 120 seconds | retry delays after a failed load |
| `PRELOAD_LEAD_OPENS` | 2 | the next ad starts loading when it is at most 2 opens away |

Debug builds and builds with `EXPO_PUBLIC_ADMOB_MODE=test` (the development and preview profiles
in `eas.json`) use Google's test ad unit; only the production profile sets `live`.

## Analytics

The paywall and purchase events, including `web_checkout_open` for the apps' website link, are
listed in [`telemetry.md`](telemetry.md). Revenue is read in RevenueCat; the client never logs a
`purchase` or `ad_impression` event itself.
