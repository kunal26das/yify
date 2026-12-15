# Telemetry

[Back to README](../README.md)

## Principles

- Crash and error reports are always on, scrubbed, and stored without IP addresses. Everything that measures how Yify is used waits for the analytics choice, which is off until the person allows it (You › Settings › Privacy, or the first-run prompt).
- Expected failures (offline, timeouts, rate limits, no ad fill, cancelled or pending purchases) are counted as metrics through `reportOperation()`; only unexpected outcomes become Sentry error events.
- Events come only from the typed catalog in `src/core/platform/telemetry/events.ts`. They carry no titles, search text, notes, ratings, list names or other free text; ids look like `movie:603`.
- Never log a client-side `purchase` or `ad_impression`. RevenueCat sends `purchase` server-side through its Firebase integration, and AdMob logs `ad_impression` with revenue because the AdMob app is linked to Firebase.
- Google Analytics is an opt-in sample of real activity. Use it for ratios; take absolute numbers from Play Console, AdMob and RevenueCat.

## Consent matrix

| Signal | Android | Web | Default | Gate |
| --- | --- | --- | --- | --- |
| Sentry errors and crashes (scrubbed, IP not stored) | native init plus JavaScript | lazy SDK | on | legitimate interest, disclosed in the privacy policy |
| Sentry metrics and traces | metrics, traces at 10 % | metrics only | off | analytics consent |
| Sentry logs, Replay, sessions, profiling | off | off | | |
| Google Analytics for Firebase | yes | yes, loaded only after consent | off | analytics consent |
| RevenueCat to Google Analytics instance-ID link | yes | | off | analytics consent |
| AdMob requests | yes | never | | Google's User Messaging Platform (`canRequestAds`) |
| EAS Update check with the per-install `EAS-Client-ID` | every cold start | | on | app functionality (delivering updates), disclosed in the policy and Data safety |

Withdrawing analytics consent stops further collection, and on the web it deletes the `_ga` cookies; it does not erase what was already sent.

## Sentry

Project `yify` in the organization `kudos-labs`; the DSN is public and lives in `sentry.options.json`.

**Android**
- Native initialisation from `sentry.options.json` (the Expo plugin's `useNativeInit`) runs in `MainApplication` before React Native loads, so crashes before JavaScript, such as native library loading failures, are captured. NDK crash handling and tombstones are on; screenshots, view hierarchy, threads, sessions, client reports and logs are off.
- `plugins/withSentryInstallSource.js` tags every event, native ones included, with `installer` (the installing package, or `none` when the system recorded none, as after `adb install`) and `split_count` (the number of split APKs).
- JavaScript: the default global handlers, so a fatal error crashes the app and also counts in Play vitals; `sampleRate: 1`; traces at 10 % only with consent, with app start, frame and stall tracking; 50 breadcrumbs, none from the console; `sendDefaultPii: false`; at most 25 error events per process. `SENTRY_ENVIRONMENT` from the build profile sets the environment.
- The feedback integration (form title "Report a problem") stays registered, but no screen opens it: Report a problem in About opens an email. A form report would reach Sentry, which neither the privacy policy nor the [processing register](privacy-processing-register.md) mentions, so update both before any screen shows the form; `tests/scripts/legal-pages.test.cjs` fails until they do.
- The per-process cap covers JavaScript errors only, so spike protection stays on in Sentry for native events.

**Web**
- An inline listener buffers up to 10 errors from the start. `@sentry/browser` loads after the page is idle (3-second fallback) or on the first error, then replays the buffer.
- Minimal integrations (breadcrumbs without console or DOM, global handlers, linked errors, dedupe, HTTP context); no tracing; metrics only with consent; the same scrubber and 25-event cap; browser-extension errors and extension URLs ignored. The environment is `production` on `yify.expo.app` and `preview` on any other host.
- Debug IDs injected at build time match the source maps, which the deploy workflow uploads and then removes from the deployment.

**Server**
- The edge API reports unexpected failures with the route and the Cloudflare colo only, under the logger `yify-server`. Its request logs carry no IP address, query text or token.

**Scrubbing** (`src/core/platform/telemetry/privacy.ts`): messages and exception values lose emails, tokens and other personal strings; URLs keep only their origin; routes are reduced to their patterns (`/title/movie/[id]`); context fields, attributes and breadcrumbs pass only through allowlists; feedback attachments are dropped.

### Expected failures

`reportOperation(operation, outcome, detail?)` always counts the metric `yify.operation` with the attributes `operation`, `outcome` and `platform` (dropped without consent) and leaves a breadcrumb. Only the unexpected outcomes `invalid_response`, `http_4xx` and `unknown` also capture an exception, at most once per operation and outcome per session.

Operations: `api.home`, `api.title`, `api.search`, `api.person`, `api.providers`, `api.find`; `auth.sign_in`; `sync.push`, `sync.pull`; `purchases.configure`, `purchases.identify`, `purchases.customer`, `purchases.offers`, `purchases.purchase`, `purchases.restore` (each with `sdk_code`, the RevenueCat error code or `none`); `ads.load`, `ads.present`, `ads.consent`; `updates.ota`, `updates.store`; `player.start`.

Ads add the consent-gated metrics `ads.decision` (reason), `ads.load` (`ok`, `no_fill`, `network`, `error`), `ads.present` (`closed`, `failed`, `timeout`, `late_open`) and `ads.consent` (`can_request`, `denied`, `error`). Ads never create Sentry error events.

## Google Analytics events

24 events, snake_case, at most 10 parameters each. `screen_view` is logged manually on route focus; automatic screen reporting stays off in `firebase.json`.

| Event | When | Parameters | Key event |
| --- | --- | --- | --- |
| `screen_view` | route focus | `screen_name`, `screen_class`: `home`, `search`, `title_movie`, `title_tv`, `person`, `library`, `you`, `plus`, `settings` | |
| `select_content` | a title or person opens | `content_type` (`movie`, `tv`, `person`), `content_id`, `surface` | |
| `search` | results shown for a settled query | `query_length`, `result_count`, `scope`, `has_filters` | |
| `trailer_start` | a trailer first plays | `content_type`, `content_id`, `surface` (`title`, `home`) | yes |
| `watchlist_add` | added to the watchlist | `content_type`, `content_id`, `surface` | yes |
| `watchlist_remove` | removed from the watchlist | `content_type`, `content_id` | |
| `watched_add` | a diary entry saved | `content_type`, `has_rating`, `has_note`, `rewatch` | yes |
| `list_create` | a custom list created | `list_count` (after), `plus` | |
| `list_item_add` | a title added to a custom list | `content_type` | |
| `watch_provider_open` | a provider link opened | `content_type`, `content_id`, `provider_id`, `monetization`, `region` | yes |
| `share` | share sheet completed or link copied | `method`, `content_type`, `item_id` | |
| `login` | interactive sign-in only | `method` (`google`) | |
| `sign_up` | sign-in that created the account | `method` (`google`) | yes |
| `paywall_view` | the paywall or `/plus` shown | `placement`, `mode` (`store`, `play_link`, `web_checkout`), `plus` | |
| `purchase_start` | a purchase begins | `package` (`monthly`, `annual`), `placement` | |
| `purchase_result` | a purchase ends | `result` (`granted`, `not_granted`, `cancelled`, `pending`, `already_owned`, `failed`), `package`, `error_code` | |
| `restore_result` | a restore ends | `result` (`restored`, `none`, `failed`), `reason` (`user`, `post_login_reconcile`) | |
| `play_store_open` | the web "Get Yify Plus on Google Play" tap | `placement` | yes (web) |
| `ad_shown` | the interstitial opened | `placement` (`title_open`), `open_ordinal` | |
| `ad_skipped` | a lost ad opportunity: pacing allowed an ad but the status was unknown, a trailer was recent, consent was missing, the device was offline or the ad was missing or stale; or the ad failed to open in time (`show_timeout`) | `reason` | |
| `insights_view` | insights opened | `plus`, `period` (`month`, `year`) | |
| `setting_change` | region, theme, accent, services, analytics consent or trailer captions changed | `setting`, `value` | |
| `store_update` | a Play in-app update event | `type` (`flexible`, `immediate`), `result` (`started`, `declined`, `installed`, `failed`) | |
| `library_migration` | the conversion of a Yify 1.x library | `resolved`, `unresolved`, `result` (`ok`, `partial`, `failed`) | |

- The Play update event is `store_update` because Firebase reserves `app_update`; a test checks every catalog name against Firebase's reserved names.
- User properties: `plus` and `signed_in` (`true` or `false`).
- Server-side events: RevenueCat's `purchase` and `rc_*` events.

## Funnels

| Funnel | Steps | Source |
| --- | --- | --- |
| F1 Activation (new users, first 24 hours) | `first_open` or `first_visit`, then `select_content`, then any of `trailer_start`, `watchlist_add`, `watched_add`, `watch_provider_open` | GA4 funnel exploration |
| F2 Where to watch | `select_content` (movie or TV), then `watch_provider_open` | GA4 |
| F3 Search success | `search`, then `select_content` with surface `search`, same session | GA4 |
| F4 Plus on Android | `paywall_view` (mode `store`), `purchase_start`, `purchase_result` (`granted`) | GA4 for ratios; RevenueCat for revenue and conversions |
| F5 Plus from the web | `paywall_view` (`play_link`), `play_store_open`, then Play installs with `utm_source=yify_web` | GA4 and Play Console acquisition |
| F6 Ads on Android | tap opens (`select_content` with a surface other than `deep_link`), then `ad_shown` against `ad_skipped` by reason | GA4 and AdMob (requests, show rate, eCPM) |
| Retention | day-1 and day-7 cohorts | GA4 sample; installed audience and uninstalls from Play Console |

## KPIs

Reviewed monthly. This repository is public: keep the monthly figures in a private sheet and use this table for the definitions.

| KPI | Source | Target or rule |
| --- | --- | --- |
| Installed audience, monthly active devices, uninstalls | Play Console | |
| Ad requests, show rate, earnings | AdMob | show rate at least 50 %; at most 1.5 ad requests per daily user |
| Active subscriptions, monthly recurring revenue | RevenueCat | |
| User-perceived crash rate and ANR rate | Play vitals | below 1.09 % and 0.47 % |
| Sentry error events per release | Sentry, Play-installed events | no new issue with 3 or more users |
| Activation rate (F1) | GA4 | |
| Cold start TTID p50 | release checklist | at most 1.5 s |

## Owner console settings

**Sentry**
- Turn on "Prevent Storing of IP Addresses" and keep the default data scrubbers.
- Alerts: a new issue in `production` emails the owner (keep the existing high-priority rule); the server events `tmdb_auth` and `internal` email the owner; a metric alert emails when `yify.operation` with `outcome:http_5xx` and an `api.*` operation passes 5 events in 10 minutes.
- Save the release query `installer:com.android.vending !split_count:0` and use it for every halt decision.
- Point the uptime monitor at `https://yify.expo.app/api/v2/health`.
- Keep spike protection on.

**Google Analytics**
- Register the event-scoped custom definitions `content_type`, `surface`, `placement`, `reason`, `result`, `package`, `mode`, `monetization`, `setting` and `type`.
- Mark the key events in the table above and the server-side `purchase`; never mark the automatic `in_app_purchase`, which would count revenue twice.
- Keep Google signals and ad personalization off for the web stream.

## Emulator farms

Automated test farms install Yify outside Play as a base APK without its ABI and density splits, on virtual machines that pretend to be retail phones. Such an install has no native libraries for the process ABI, so it crashes at startup with `SoLoader`, `couldn't find DSO`, `UnsatisfiedLinkError` or `dlopen … is for EM_AARCH64 instead of EM_X86_64`. Play's own vitals never record these, and a Play install always has 3 to 5 APKs with exactly one ABI split. Release halt rules therefore count only `installer:com.android.vending` events with a `split_count` other than `0`.

For manual triage, the farm templates report byte-identical device totals under different model names, totals no retail device of that model has:

| RAM total (bytes) | Storage total (bytes) | Reported as |
| --- | --- | --- |
| 4,382,818,304 | 4,292,870,144 | "HRY-LX1T" and "OnePlus8Pro", an x86_64 process |
| 2,061,844,480 | 6,228,115,456 | "Pixel 8 Pro" and "Nexus 5X" on Android 13 |
| 4,110,245,888 | 6,228,115,456 | "Nexus 5X" on Android 15 |
| 3,098,857,472 | 2,077,073,408 | "Pixel 6 Pro" on Android 12 |
| 33,029,513,216 | 53,665,050,624 | "vivo S1", "Motorola One Vision" and "Huawei Enjoy 9s" on Android 11 |

These totals were read from crash reports as total RAM and total `/data` storage. In Sentry, compare `device.memory_size`, and `device.storage_size` where a native event carries it. Other signs of a farm: an x86_64 process on a phone that only ships ARM chips, many language splits installed at once, and `installer:none`. Treat a native-library crash as real only on a Play install with retail-plausible totals and 3 to 5 split APKs, ideally with a matching Play vitals report for that version code.
