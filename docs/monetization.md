# Monetization

[Back to README](../README.md)

Yify has two sources of income: Yify Plus, an optional supporter subscription on Google Play, and one paced full-screen ad on Android for people without Plus. The website shows no Yify ads and, by default, sells nothing: it explains Plus and links to Google Play.

## Yify Plus

| Benefit | Android | Web | Without Plus |
| --- | --- | --- | --- |
| No Yify ads | the interstitial is off | not applicable: the web shows no Yify ads | a paced interstitial |
| Unlimited custom lists | yes | yes, when signed in | 3 custom lists; Watchlist and Watched are built in and do not count |
| Your year in review (diary insights) | yes | yes, when signed in | a teaser with the number of titles logged this year and locked cards |
| Accent themes | yes | yes, when signed in | the default accent |

- Every account has the storage safeguards of 100 lists and 2,000 listed titles, with or without Plus.
- Lists above the free limit, for example after Plus ends, stay fully usable: view, edit, add and remove titles, delete. Only creating another list is blocked, and sync never deletes or refuses a list over the limit. A chosen accent is kept and returns when Plus does.
- The paywall opens only from the Plus card on You, the `/plus` page, and four moments: creating a fourth list, opening insights, the "Ad-free with Plus" row on Android, and choosing an accent. There are no automatic pop-ups.
- Copy says "No Yify ads" or "Yify ads", never a bare "No ads", because YouTube and the streaming services still show their own; web surfaces make no ads claim at all. `src/features/monetization/plus/copy.test.ts` fails on the bare string anywhere under `src/`.
- Other features ask through `src/features/monetization/public/plus.ts`: `usePlus()` (status, entitlement, `ensureKnown()`, `openPaywall(placement)`), `canCreateCustomList()`, `effectiveAccent()` and `insightsAccess()`. A caller that meets the status `unknown` awaits `ensureKnown()` before deciding.

### RevenueCat catalog

| Object | Identifier | Notes |
| --- | --- | --- |
| Entitlement | `remove_ads` (display name "Supporter") | The only RevenueCat identifier the app reads; every product grants it |
| Apps | Google Play (`io.github.kunal26das.yify`), RC Billing (web), Test Store | |
| Current offering | `default` ("Yify Plus") | |
| Package `$rc_monthly` | Play `remove_ads_monthly:p1m`; web `remove_ads_monthly_web` | Monthly base plan, 7-day grace period, 30-day account hold |
| Package `$rc_annual` | Play `yify_plus_yearly:p1y` | Priced at ten monthly payments |
| Products in no offering | `remove_ads_lifetime`, `remove_ads_web`, `remove_ads_lifetime_web`, `yify_plus_yearly_web` | Stay attached to `remove_ads`, so existing and test grants keep working |
| Inactive offering | `yearly_validation_20261017` | Leave it inactive |

The app reads only the entitlement and the current offering's `monthly` and `annual` packages. Prices and product ids never appear in code, and a price change is a Play Console task. Monthly is listed first and preselected; the yearly offer shows its per-month price and a "Save n%" badge when both offers share a currency and the saving is at least 5 %. With no offers the paywall says "Plans aren't available right now. Try again later."

No code compares RevenueCat project ids. If a server-side entitlement check ever returns, compare `project_id` in the API's `proj…` form (the dashboard shows the id without the prefix), match the entitlement by `lookup_key`, and add a contract test against a recorded payload.

### Modes

| Platform | Mode | Behaviour |
| --- | --- | --- |
| Android | `store` | Monthly and yearly offers from Google Play, Restore and Manage. Sign-in is never required. |
| Web | `play_link` (default) | The benefits and "Get Yify Plus on Google Play", linking to the Play listing with `utm_source=yify_web`. Signed out: "Already a member? Sign in". Signed in: the status, "Refresh status" and, for members, a manage link. No purchase SDK code runs for signed-out visitors. |
| Web | `web_checkout` | Only in an export with `EXPO_PUBLIC_WEB_CHECKOUT=1` ([web checkout](#web-checkout)). Requires sign-in, then sells the web offers. |

### Identity

Android configures RevenueCat without an app user ID (device identifier collection and diagnostics off), so a first purchase belongs to an anonymous ID that the SDK keeps across launches.

| Situation | What happens |
| --- | --- |
| Buy while signed out | The entitlement sits on the anonymous ID; ads stop at once. |
| Sign in with an account RevenueCat does not know, or knows without an anonymous alias | `logIn(uid)` merges the two: Plus follows the account and works on the web when signed in. |
| Sign in with an account already aliased to another device's anonymous ID | `logIn(uid)`, then, if Plus was active before and is not after, one silent `restorePurchases()`; RevenueCat's "Transfer to new App User ID" restore behaviour moves the purchase. |
| Sign out | No RevenueCat call. Plus stays on the device that paid. |
| Sign in as another account | `logIn(B)` shows B's status; identified users never merge. |
| Delete the account | `logOut()` gives the device a new anonymous ID and clears the cached status. Erasing the RevenueCat customer is a manual privacy-request step. |
| Billing unavailable | "Google Play billing isn't available on this device." |

Small print under Restore: signed in, "Restoring moves Plus to the account you're signed in with."; signed out, "Restoring moves Plus to this device."

The web configures `@revenuecat/purchases-js` only with a Firebase uid and loads it lazily, so anonymous web customers are never created. A signed-in page loads it when a Plus surface or a gate needs the status, when "Refresh status" is tapped, or once per page load when the saved status is more than a day old.

### Status, restore and failures

- The status is cached on the device (`plus.entitlement.v1`; on the web only for the same uid). An active, unexpired cache counts as Plus however old it is until RevenueCat answers; no cache means `unknown`, which never shows an ad and makes gates wait. RevenueCat is not on Android's startup path: it starts after the first content render.
- Refreshes: RevenueCat's own foreground refresh and customer updates; opening `/plus` or the paywall (with a refresh when the status is older than 10 minutes); "Refresh status"; sign-in and sign-out; on the web, the daily refresh above.
- Restore is a user action on Android and in `web_checkout` mode. In `play_link` mode the web shows "Refresh status" instead, because it has no Play receipts.
- Pending payments (cash, carrier billing and other slow methods): "Payment pending. Plus unlocks when Google Play confirms it. You don't need to pay again." The buy buttons stay disabled, Restore stays available, and Plus unlocks when Play confirms, without a restart.
- Cancellation always happens in the store, through Manage; once `willRenew` is false the status reads "Plus is active until {date}." Play's in-app messages handle billing problems. On Android, Manage opens only Google Play URLs; a subscription from another store shows its status without a link.
- Purchase errors map to `cancelled`, `pending`, `already_owned`, `not_allowed`, `product_unavailable`, `network`, `store`, `configuration` and `unknown`. Only `unknown` becomes a Sentry error; the rest are `reportOperation()` metrics ([telemetry](telemetry.md)).

## Ads (Android only)

One AdMob interstitial: app `ca-app-pub-2292299294214510~5237171305`, unit `ca-app-pub-2292299294214510/8726265265`. It can show only on the tap that opens a movie or TV title page, before navigation, from a preloaded ad, for a person without Plus whose status is known. It never shows on app start, a deep link or a share link, on a person page, on or around the trailer player, or on the play button.

### Pacing

The constants live only in `src/features/monetization/ads/adPolicy.ts`:

| Constant | Value | Meaning |
| --- | --- | --- |
| `ADS_ENABLED` | `true` | The emergency switch: an OTA update that sets it to `false` turns ads off. There is no remote flag. |
| `SESSION_WARMUP_OPENS` | 3 | No ad in the first three title opens of a session |
| `OPENS_PER_AD` | 4 | At most one ad per four title opens |
| `MIN_AD_INTERVAL_MS` | 180,000 | At least three minutes between ads, across sessions (`ads.lastShownAt`) |
| `TRAILER_GUARD_MS` | 30,000 | No ad while a trailer plays or within 30 seconds of a trailer request |
| `SESSION_IDLE_RESET_MS` | 1,800,000 | A new session after 30 minutes in the background, matching GA4 |
| `AD_MAX_AGE_MS` | 3,300,000 | A preloaded ad older than 55 minutes is discarded |
| `AD_PRESHOW_DELAY_MS` | 400 | The "Opening {title}…" surface before the ad, so a second tap cannot land on it |
| `AD_OPEN_TIMEOUT_MS` | 2,000 | Navigate anyway if the ad has not opened |
| `AD_LOAD_BACKOFF_MS` | 30 s, 60 s, 120 s | Retries after a failed load |

`decideAd` checks, in order, and returns the first match: disabled, platform, entitlement unknown, Plus, not a tap, trailer, session warm-up, frequency, cooldown, consent, offline, not loaded, stale ad; otherwise the ad shows. The required cases are in `adPolicy.test.ts`.

### Lifecycle

- Nothing ad-related happens at app start; the Google Mobile Ads SDK stays uninitialised.
- At least 2 seconds after the first content render, once the status is `free` and the first-run privacy prompt has been answered or deferred, Google's User Messaging Platform gathers consent once per cold start. Ads are requested only when UMP says ads can be requested; the SDK reads the TCF and GPP strings itself. Plus members never reach UMP. When UMP requires it, You › Settings › Privacy shows "Ad privacy choices".
- The SDK initialises, and an ad preloads, only when the next eligible open is at most two opens away (evaluated after each title open and when an ad closes), with the maximum ad content rating T.
- On the eligible tap the app shows the transition surface, then the ad, and navigates exactly once: when the ad closes or fails, or after the 2-second timeout. Back during the ad closes it and continues to the title.
- When the status becomes Plus, the ad is discarded and nothing loads again in that process.
- Test mode (`EXPO_PUBLIC_ADMOB_MODE=test`, and every development build) uses Google's test unit and the UMP EEA debug geography ([development](development.md#ads-qa)).

### Why it complies

- YouTube API Services Developer Policies: the ad runs on the tap that opens a title, never on the play button or between the play tap and playback (III.F.3(b)); it is a separate full-screen activity shown before the title page and its player mount, with nothing over the player (III.G.1(c)); the ad screen holds no YouTube data (III.G.1(d)); there are no rewarded ads (III.F.3(c)). Trailers are tap-to-play only.
- AdMob interstitial guidance: the ad comes after several actions, before the next page, after a short delay and from a preloaded ad; never on app load or exit, never after every action, never after a page has loaded, and closing it always continues to the page that was asked for.

## Web checkout

`EXPO_PUBLIC_WEB_CHECKOUT` stays unset. Turning it on needs the owner's sign-off, an RC Billing setup that can charge, and the web products attached to the current offering again. The checkout module loads only through `if (WEB_CHECKOUT) await import(...)`, so it is not in a normal export. The Android app never links to an external payment page, and there is no tip jar.

## Owner console procedures

These are console tasks for the owner; code never performs them.

**Google Play Console**
- Subscription benefit text: "No Yify ads · Unlimited lists · Year in review · Accent themes".
- Prices live only here; a price change needs no app release.
- License testers (Settings › License testing) for purchase QA.
- App content: the app-level trader status with `https://yify.expo.app/terms.html` as the terms URL.
- Deactivating the one-time `remove_ads_lifetime` purchase option is optional and only on the owner's explicit decision.

**RevenueCat**
- Restore behaviour stays "Transfer to new App User ID"; the identity model depends on it.
- Keep `remove_ads` attached to every product, including those in no offering.
- Set the RC Billing support email.
- The Firebase integration sends `purchase` events to Google Analytics; keep sandbox forwarding off.
- Detaching `remove_ads_monthly_web` from `$rc_monthly` is optional and only on the owner's explicit decision; `play_link` mode never reads offerings.

**AdMob**
- `app-ads.txt` (`google.com, pub-2292299294214510, DIRECT, f08c47fec0942fa0`) must be verified for the developer website on the Play listing; `https://yify.expo.app/app-ads.txt` serves a copy for a later change of that website. There is no `ads.txt`, because the website sells no ad space.
- Keep the EEA and UK and the US-state UMP messages published.
- Maximum ad content rating T.
- The AdMob app stays linked to the Firebase project, so Google Analytics records `ad_impression` with revenue automatically; the app never logs it.

**Google Analytics** (see [telemetry](telemetry.md#owner-console-settings)): mark `purchase` as a key event and never the automatic `in_app_purchase`, which would count revenue twice.

## KPIs

- Ads: the AdMob show rate (impressions divided by matched requests) of at least 50 %, and at most 1.5 ad requests per daily user.
- Plus: conversions and active subscriptions come from RevenueCat; the in-app funnel ratios come from Google Analytics ([funnels](telemetry.md#funnels)).
