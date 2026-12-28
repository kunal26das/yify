# Telemetry

[Back to README](../README.md)

## Principles

- Crash and error reports are always on, scrubbed, and sent without asking Sentry to store IP addresses. Everything that measures how Yify is used waits for the analytics choice, which is off until the person allows it (You › Settings › Privacy, or the welcome sheet).
- Expected failures (offline, timeouts, rate limits, no ad fill, cancelled or pending purchases) are counted as metrics through `reportOperation()`; only unexpected outcomes become Sentry error events.
- Events come only from the typed catalog in `src/core/platform/telemetry/events.ts`. They carry no titles, search text, notes, ratings, list names or other free text; IDs look like `movie:603`.
- Never log a client-side `purchase` or `ad_impression`. Purchase figures come from RevenueCat, and AdMob logs `ad_impression` with revenue because the AdMob app is linked to Firebase.
- Google Analytics is an opt-in sample of real activity. Use it for ratios; take absolute numbers from AdMob and RevenueCat.

## Consent matrix

| Signal | Android | Website and desktop app | Default | Gate |
| --- | --- | --- | --- | --- |
| Sentry errors and crashes (scrubbed, no IP requested) | native init plus JavaScript | lazy browser SDK | on | always on, disclosed in the privacy policy |
| Sentry metrics and traces | metrics, traces at 10 % | metrics only | off | analytics consent |
| Sentry logs, Replay, sessions, profiling | off | off | | |
| Google Analytics for Firebase | yes | yes, loaded only after consent | off | analytics consent |
| AdMob requests | yes | never | | Google's User Messaging Platform (`canRequestAds`) |
| EAS Update check with the per-install `EAS-Client-ID` | every cold start | | on | app functionality (delivering updates), disclosed in the privacy policy |

Withdrawing analytics consent stops further collection, and on the website it deletes the `_ga` cookies; it does not erase what was already sent. The desktop app runs the web build, so it follows the website column; its analytics events carry `app_platform: desktop` and a `page_location` on `https://yify.expo.app`.

## Sentry

Project `yify` in the organization `kudos-labs`; the DSN is public and lives in `sentry.options.json`.

**Android**
- Native initialisation from `sentry.options.json` (the Expo plugin's `useNativeInit`) runs in `MainApplication` before React Native loads, so crashes before JavaScript, such as native library loading failures, are captured. NDK crash handling and tombstones are on; screenshots, view hierarchy, threads, sessions, client reports and logs are off.
- `plugins/withSentryInstallSource.mts` tags every event, native ones included, with `installer` (the installing package, or `none` when the system recorded none, as after `adb install`) and `split_count` (the number of split APKs).
- JavaScript (`src/core/platform/telemetry/sentry.ts`, release builds only): the default global handlers; `sampleRate: 1`; traces at 10 % only with consent; 50 breadcrumbs, none from the console; `sendDefaultPii: false`; at most 25 error events per session.
- The feedback integration stays registered, but no screen opens it: Report a problem in About opens an email. A form report would reach Sentry, which neither the privacy policy nor the [processing register](privacy-processing-register.md) mentions, so update both before any screen shows the form; `tests/scripts/legal-pages.test.mts` fails until they do.
- The per-session cap covers JavaScript errors only, so spike protection stays on in Sentry for native events.
- WebView tracing is off. From 8.41.0, Sentry's Metro configuration resolves `react-native-webview` on Android to a wrapper that can join a WebView to the app's trace. `metro.config.cts` passes `includeWebViewTracing: false`, so the YouTube player keeps the library's own WebView, and `tests/plugins/metro-server-bundles.test.mts` fails if the wrapper comes back.

**Website and desktop app**
- A listener buffers up to 10 errors from the start. `@sentry/browser` loads after the page is idle (3-second fallback) or on the first error, then replays the buffer.
- Minimal integrations, no tracing, metrics only with consent, the same scrubber and 25-event cap. The environment is `production` on `yify.expo.app` and `preview` on any other host; the desktop app reports the host of the API it uses.
- Events carry the release `yify@<package version>` (`SENTRY_RELEASE` in `src/core/config/telemetry.ts`), as the server's do. The SDK cannot take it from the `SENTRY_RELEASE` global that Sentry's Metro plugin injects, because that global holds `{name, version}` and the SDK reads only its `id`. Source maps are matched by debug ID, so the release changes nothing about the upload.

**Server**
- The API reports unexpected failures (`internal`) and a rejected TMDB key (`tmdb_auth`) with the route and the Cloudflare colo only, under the logger `yify-server`, at most once a minute per kind. Its request logs carry no IP address, query text or token.

**Scrubbing** (`src/core/platform/telemetry/privacy.ts`): messages and exception values lose emails, tokens and other personal strings; URLs keep only their origin; routes are reduced to their patterns (`/title/movie/[id]`); context fields, attributes and breadcrumbs pass only through allowlists; feedback attachments are dropped.

### Expected failures

`reportOperation(operation, outcome, detail?)` (`src/core/platform/telemetry/operations.ts`) counts the metric `yify.operation` with the attributes `operation`, `outcome` and `platform` (dropped without consent) and leaves a breadcrumb. Only the unexpected outcomes `invalid_response`, `http_4xx` and `unknown` also capture an exception, at most once per operation and outcome per session.

Operations: `api.<route>` for every call to our API; `auth.initialize`, `auth.sign_in`, `auth.sign_out`, `auth.token`, `auth.reauthenticate`, `auth.delete`, `auth.delete_cleanup`; `purchases.identify`, `purchases.customer`, `purchases.offers`, `purchases.purchase`, `purchases.restore` (each with `sdk_code`); `ads.decision`, `ads.load`, `ads.present`, `ads.consent`; `alerts.check`, `alerts.refresh`; `player.start`. Ads never create Sentry error events.

## Google Analytics events

27 events, snake_case, at most 10 parameters each. `screen_view` is logged manually on route focus, once per screen and path, so a title page that replaces its URL with the canonical slug logs one view; automatic screen reporting stays off in `firebase.json`.

| Event | When | Parameters |
| --- | --- | --- |
| `screen_view` | route focus | `screen_name`, `screen_class`: `home`, `search`, `title_movie`, `title_tv`, `library`, `you`, `plus`, `settings` |
| `select_content` | a title opens | `content_type` (`movie`, `tv`), `content_id`, `surface` |
| `search` | results shown for a settled query | `query_length`, `result_count`, `scope`, `has_filters` |
| `trailer_start` | a trailer first plays | `content_type`, `content_id`, `surface` (`title`, `home`) |
| `watchlist_add` | added to the watchlist | `content_type`, `content_id`, `surface` |
| `watchlist_remove` | removed from the watchlist | `content_type`, `content_id` |
| `watched_add` | a diary entry saved | `content_type`, `has_rating`, `has_note`, `rewatch` |
| `list_create` | a custom list created | `list_count` (after), `plus` |
| `list_item_add` | a title added to a custom list | `content_type` |
| `watch_provider_open` | a where-to-watch link opened | `content_type`, `content_id`, `provider_id`, `monetization`, `region` |
| `share` | share sheet completed or link copied | `method`, `content_type`, `item_id` |
| `login` | interactive sign-in only | `method` (`google`) |
| `sign_up` | sign-in that created the account | `method` (`google`) |
| `paywall_view` | the Plus page shown | `placement`, `mode` (`web_checkout` on the website, `web_link` in the Android and desktop apps), `plus` |
| `purchase_start` | a website checkout begins | `package` (`monthly`, `annual`), `placement` |
| `purchase_result` | a website checkout ends | `result` (`granted`, `not_granted`, `cancelled`, `pending`, `already_owned`, `failed`), `package`, `error_code` |
| `restore_result` | a restore ends | `result` (`restored`, `none`, `failed`), `reason` (`user`) |
| `web_checkout_open` | the Android or desktop app opens the website's Plus page | `placement` |
| `ad_shown` | the interstitial opened | `placement` (`title_open`), `open_ordinal` |
| `ad_skipped` | a lost ad opportunity, or the ad failed to open in time (`show_timeout`) | `reason` |
| `insights_view` | insights opened | `plus`, `period` (`month`, `year`) |
| `setting_change` | region, theme, accent, services, analytics consent or trailer captions changed, the Notifications switch turned on or off, or an alert preference changed | `setting` (v1's names for the alert settings: `notifications`, `notifications_daily_picks`, `notifications_daily_hour`, `notifications_quality`, `notifications_minimum_rating`, `notifications_genre`, `notifications_quiet_hours`, `notifications_quiet_start`, `notifications_quiet_end`, `notifications_per_title`), `value` (`on`, `off`, a number, a quality or genre ID, or `any`) |
| `alert_open` | a notification tapped (GA4 reserves `notification_open`) | `alert_kind` (`daily_pick`, `new_release`, `availability`), `content_id` for a single-title alert |
| `release_tap` | a movie's release card or the Download pill opens the downloads notice | `content_id`, `quality`, `release_type`, `size` |
| `release_notice_dismiss` | the downloads notice closes | `content_id` |
| `shows_impression` | the Shows page first shows series on a visit | `show_count` |
| `shows_unavailable` | a Shows page load fails with no series on screen | none |

- A test checks every catalog name against the names Firebase reserves.
- User properties: `plus` and `signed_in` (`true` or `false`).

## Funnels

| Funnel | Steps | Source |
| --- | --- | --- |
| F1 Activation (new users, first 24 hours) | `first_open` or `first_visit`, then `select_content`, then any of `trailer_start`, `watchlist_add`, `watched_add`, `watch_provider_open` | GA4 funnel exploration |
| F2 Where to watch | `select_content`, then `watch_provider_open` | GA4 |
| F3 Search success | `search`, then `select_content` with surface `search`, same session | GA4 |
| F4 Plus on the website | `paywall_view` (mode `web_checkout`), `purchase_start`, `purchase_result` (`granted`) | GA4 for ratios; RevenueCat for revenue and conversions |
| F5 Plus from the apps | `paywall_view` (mode `web_link`), `web_checkout_open` | GA4; the checkout itself is F4 |
| F6 Ads on Android | tap opens (`select_content` with a surface other than `deep_link`), then `ad_shown` against `ad_skipped` by reason | GA4 and AdMob (requests, show rate, eCPM) |
| Retention | day-1 and day-7 cohorts | GA4 sample |

## KPIs

Reviewed monthly. This repository is public: keep the monthly figures in a private sheet and use this table for the definitions.

| KPI | Source | Target or rule |
| --- | --- | --- |
| Ad requests, show rate, earnings | AdMob | show rate at least 50 %; at most 1.5 ad requests per daily user |
| Active subscriptions, monthly recurring revenue | RevenueCat | |
| Sentry error events per release | Sentry | no new issue with 3 or more users |
| Activation rate (F1) | GA4 | |
| Cold start TTID p50 | release checklist | at most 1.5 s |

## Owner console settings

**Sentry**
- Turn on "Prevent Storing of IP Addresses" and keep the default data scrubbers.
- Alerts: a new issue in `production` emails the owner (keep the existing high-priority rule); the server events `tmdb_auth` and `internal` email the owner; a metric alert emails when `yify.operation` with `outcome:http_5xx` and an `api.*` operation passes 5 events in 10 minutes.
- Point the uptime monitor at `https://yify.expo.app/api/v2/health`.
- Keep spike protection on.

**Google Analytics**
- Register the event-scoped custom definitions `content_type`, `surface`, `placement`, `reason`, `result`, `package`, `mode`, `monetization` and `setting`.
- Mark `trailer_start`, `watchlist_add`, `watched_add`, `watch_provider_open` and `sign_up` as key events; never mark the automatic `in_app_purchase`.
- Keep Google signals and ad personalization off for the web stream.

## Emulator farms

Automated test farms install Android apps outside any store as a base APK without its ABI and density splits, on virtual machines that pretend to be retail phones. Such an install has no native libraries for the process ABI, so it crashes at startup with `SoLoader`, `couldn't find DSO`, `UnsatisfiedLinkError` or `dlopen … is for EM_AARCH64 instead of EM_X86_64`.

For triage, the farm templates report byte-identical device totals under different model names, totals no retail device of that model has:

| RAM total (bytes) | Storage total (bytes) | Reported as |
| --- | --- | --- |
| 4,382,818,304 | 4,292,870,144 | "HRY-LX1T" and "OnePlus8Pro", an x86_64 process |
| 2,061,844,480 | 6,228,115,456 | "Pixel 8 Pro" and "Nexus 5X" on Android 13 |
| 4,110,245,888 | 6,228,115,456 | "Nexus 5X" on Android 15 |
| 3,098,857,472 | 2,077,073,408 | "Pixel 6 Pro" on Android 12 |
| 33,029,513,216 | 53,665,050,624 | "vivo S1", "Motorola One Vision" and "Huawei Enjoy 9s" on Android 11 |

These totals were read from crash reports as total RAM and total `/data` storage. In Sentry, compare `device.memory_size`, and `device.storage_size` where a native event carries it. Other signs of a farm: an x86_64 process on a phone that only ships ARM chips, many language splits installed at once, and a `split_count` that does not match the build that was handed out. Treat a native-library crash as real only with retail-plausible totals, and reproduce it on the tester build before acting on it.
