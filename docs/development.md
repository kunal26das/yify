# Development

[Back to README](../README.md)

[CLAUDE.md](../CLAUDE.md) holds the architecture and the standing rules; this guide covers setup, local runs, tests and QA.

## Setup

| Tool | Version |
| --- | --- |
| Node.js | 24 (CI uses Node 24; EAS builds pin 24.19.0) |
| Yarn | 1 (Classic). `yarn.lock` is committed and CI installs with `--frozen-lockfile`. |
| JDK | 17 for Android builds. Android Studio's bundled JBR 25 fails every native build with a misleading CMake "restricted method" error. |
| Android SDK | platform tools, build tools, `bundletool` for release checks, and an emulator image in your host's ABI (`arm64-v8a` on Apple silicon) |

```sh
yarn install --frozen-lockfile
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
```

`postinstall` applies the hash-guarded native patches in `patches/expo-native/` and the tooling compatibility patches. When it fails, a dependency moved and its patch needs review; never bypass the guard.

**Parallel worktrees.** Concurrent Yarn 1 installs that share a cache corrupt it. Give each worktree its own cache outside the worktree: `yarn install --frozen-lockfile --cache-folder "$HOME/.cache/yify-yarn/<branch>"`.

## Environment

Copy `.env.example` to `.env` for your values and put machine-specific overrides in `.env.local`; both are gitignored. `EXPO_PUBLIC_*` values are inlined at build or export time: restart the dev server after a change (`yarn export:web` already passes `--clear`). Without a `.env` the app runs on its built-in Firebase configuration and the production API; Plus needs the RevenueCat keys.

| Client variable | Use |
| --- | --- |
| `EXPO_PUBLIC_FIREBASE_API_KEY`, `_PROJECT_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID`, `_APP_ID`, `_MEASUREMENT_ID` | Firebase web configuration, for a different Firebase project. Android reads `config/android/google-services.json`. |
| `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` | Web sign-in domain on hosts other than `yify.expo.app` and `yify--v2.expo.app`, which sign in through their own `/__/auth` proxy. Local web development signs in with a popup through `yify-2da67.firebaseapp.com`. |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | The OAuth web client that Google Sign-In on Android requests ID tokens for |
| `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`, `EXPO_PUBLIC_REVENUECAT_WEB_KEY` | RevenueCat public SDK keys |
| `EXPO_PUBLIC_WEB_CHECKOUT` | `1` exports the web checkout. Leave it unset: turning it on needs the owner's sign-off ([monetization](monetization.md#web-checkout)). |
| `EXPO_PUBLIC_ADMOB_MODE` | `test` uses Google's test interstitial and the UMP EEA debug geography; `live` is set only by the production build profile. `.env.example` sets `test`, and development builds use test ads in any case. |
| `EXPO_PUBLIC_ADMOB_TEST_DEVICES` | Comma-separated UMP test device IDs, so the EEA consent form shows on those devices in `test` mode |
| `EXPO_PUBLIC_DIAGNOSTICS` | `1` compiles in the Sentry test buttons ([Sentry test crashes](#sentry-test-crashes)); the preview profile sets it |
| `EXPO_PUBLIC_API_ORIGIN` | Android only: the origin that serves `/api/v2`. Unset means `https://yify.expo.app`. The web always calls its own origin. |

| Server variable | Use |
| --- | --- |
| `TMDB_API_KEY` | The TMDB credential, read only by the server. It lives in the EAS `production` and `preview` environments with sensitive visibility; locally, export it in your shell. Never commit it, never prefix it with `EXPO_PUBLIC_`. |
| `YIFY_API_FIXTURES` | `1` answers every `/api/v2` route and server-rendered page from `src/server/fixtures/v2/` without calling TMDB. Development, tests and the CI web checks only; never set in an EAS environment. Only a few titles have detail fixtures (603, 299536, 1399 with season 1, person 6384); other ids answer 404. |
| `TMDB_API_BASE_URL` | Points the server at a TMDB fixture server instead of `https://api.themoviedb.org/3` |
| `FIREBASE_AUTH_HOST` | Target of the `/__/auth` and `/__/firebase` sign-in proxy (default `yify-2da67.firebaseapp.com`) |
| `YIFY_LEGACY_CATALOG` | `gone` turns the legacy `/api/catalog/*` route for Yify 1.8 into `410` |

For a fork on another Firebase project: replace `config/android/google-services.json` (and the iOS plist if iOS returns), set the web values above, enable Google sign-in, register the web domains and the Android signing SHA-1s (the Play App Signing certificate included), and use RevenueCat keys of your own project.

## Running

| Goal | Command |
| --- | --- |
| Web and the `/api/v2` routes on the dev server | `YIFY_API_FIXTURES=1 yarn web`, or `yarn web` with `TMDB_API_KEY` in your shell |
| Server rendering as deployed | `yarn export:web`, then `YIFY_API_FIXTURES=1 yarn serve:web` (port 8790) |
| Android development build | `yarn android` once with a device or emulator attached, then `yarn dev` |
| Android debug build on an emulator | `yarn android:debug` (starts the first AVD, prebuilds and installs; resolves JDK 17) |
| Android development build against your local API | `.env.local` with `EXPO_PUBLIC_API_ORIGIN=http://<LAN IP>:8081` and `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=yify-2da67.firebaseapp.com`, then `YIFY_API_FIXTURES=1 yarn dev`; the dev server serves `/api/v2` to the device |

Native Firebase, Google Sign-In, purchases and ads need a development build; Expo Go cannot run them. Launch the app with `adb shell am start -n io.github.kunal26das.yify/.MainActivity`, never with `adb shell monkey`, which changes device settings such as auto-rotate.

Before loading a web build in a browser for QA, run `node scripts/check-web-preview.mjs <base-url>` and block outbound telemetry (`*.ingest.us.sentry.io`, `*.google-analytics.com`, `*.analytics.google.com`, `www.googletagmanager.com`). Turn off colour-changing extensions such as Dark Reader, and verify colours with `getComputedStyle` rather than by eye. A successful export does not prove a page renders: load it.

## Native project

`android/` is generated from `app.json`, `app.config.js`, `config/` and `plugins/`. Change native behaviour only there, never by hand in `android/` or `ios/`, then run `yarn prebuild` (`expo prebuild --platform android --clean`); while `android/` is tracked, commit the regenerated tree with the change that caused it. `ios/` is not a build target and stays outside every check.

Every prebuild deletes `android/keystore.properties`. Production builds sign with the upload key stored in EAS. For a local signed build, copy your private `keystore.properties` (keys `storeFile`, `storePassword`, `keyAlias`, `keyPassword`; for example from `~/.config/yify/keystore.properties`) into `android/` after the prebuild, then run `cd android && ./gradlew :app:bundleRelease`. Without the file the release build falls back to debug signing. Keep the keystore outside the repository and never commit either file.

The first local native build takes a while; Android Studio users run `yarn prebuild` first.

## Gates and tests

| Gate | Command |
| --- | --- |
| Exact pins, Firebase alignment, applied native patches | `yarn check:pins` |
| Types | `yarn typecheck` |
| Lint: import boundaries, navigation and dialog guards, theme tokens, no comments | `yarn lint` |
| Unit and contract tests | `yarn test` |
| Expo dependency compatibility | `yarn check:expo` |
| Web export, render, metadata, headers, client data boundary and budget | `yarn export:web && yarn check:web` |
| Brand files and the banned-palette scan | `yarn check:release` |

CI runs the first five as `Typecheck and tests` and the web pair as `Web exports render and isolate catalog data`; both are required on `main`.

- Tests run on `node --test`; there is no Jest. Pure logic is tested in `*.test.ts` next to its subject, run by Node's type stripping, with `tests/setup/register.mjs` resolving the `@/` and `@assets/` aliases. Modules that touch React, React Native or Expo are tested from `*.test.cjs` files through `tests/helpers/loadTs.cjs`, which compiles them with Babel 8, with `rnMock.cjs` and `render.cjs`. `tests/` holds the setup, the helpers, contract tests and the plugin, script, Firestore rules and web tests.
- One file: `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./tests/setup/register.mjs --test <path>`; add `--test-name-pattern="<name>"` for one test.
- The Firestore rules suite needs the emulator and JDK 21: `npx --yes firebase-tools@15.36.0 emulators:exec --only firestore --project demo-yify-rules "node --test tests/firestore/rules.integration.cjs"`. `yarn test` does not run it; CI does when `firestore.rules` or its tests change.
- The web budget (`scripts/check-web-budget.mjs`): at most 750,000 bytes of brotli-compressed JavaScript for each of `/`, `/search` and `/title/movie/603-the-matrix`, and at most 120,000 bytes of fonts. It prints a per-file table.
- Never point development work at production Firestore or Firebase Auth data; use the Firebase Local Emulator Suite with a `demo-*` project. The privacy request tool's simulation (`docs/privacy-requests.md`) runs fully offline.

## Ads QA

- Development builds, and builds with `EXPO_PUBLIC_ADMOB_MODE=test` (the preview profile), request Google's test interstitial, so testers never click live ads. Never test with the production unit.
- Pacing on a preview build: no ad on the first three title opens of a session, the load starts after the second tap, the test ad shows on the fourth tap after the 400 ms "Opening…" surface, and back from the ad lands on the title. A deep link (`adb shell am start -a android.intent.action.VIEW -d https://yify.expo.app/title/movie/603`) never shows an ad.
- EEA consent: put your device's UMP test ID in `EXPO_PUBLIC_ADMOB_TEST_DEVICES`. The ID appears in logcat on the first consent request (`ConsentDebugSettings.Builder().addTestDeviceHashedId("…")`). In `test` mode the build simulates the EEA, so the form shows after the first-run privacy prompt is answered or deferred; You › Settings › Privacy then offers "Ad privacy choices".
- Ad inspector: register the device as a test device in AdMob, with an Ad inspector gesture, to inspect ad requests and mediation on a real device.
- A Plus license tester never initialises the ads SDK: no `MobileAds` initialisation in logcat.

## Purchases QA

- Purchases work on sideloaded builds for Google Play license testers (Play Console › Settings › License testing), so no Play-distributed build is needed. Test subscriptions renew on an accelerated schedule.
- License-tester purchases are sandbox purchases in RevenueCat; turn on the dashboard's sandbox data to see them.
- Check: buy monthly signed out (ads stop at once, Plus survives an offline restart); sign in afterwards with a fresh account (the web shows Plus after signing in with it); a second device with the same account restores once after sign-in; signing out keeps Plus on the paying device; Play's "slow test card" shows the pending message, disables the buttons and unlocks without a restart.
- On the web, signed-out visitors and signed-in pages without a Plus surface make no `api.revenuecat.com` request; opening `/plus` loads the SDK once.

## Sentry test crashes

Build with the preview profile (`yarn build:android:preview`, which sets `EXPO_PUBLIC_DIAGNOSTICS=1`), open You › About Yify and tap the version line seven times. Three buttons appear; production builds compile them out.

- **JS crash:** a Sentry event with mechanism `onerror`, and the app process dies (JavaScript fatals also count in Play vitals).
- **Native crash:** a Sentry event with platform `java`. `adb shell am crash io.github.kunal26das.yify` does the same without the buttons.
- **NDK crash:** a Sentry event with a native stack and symbolicated frames.
- **Before JavaScript:** in the generated `MainApplication.kt`, `RNSentrySDK.init(this)` runs before `loadReactNative(this)` and is followed by the block that tags `installer` and `split_count`.

## Dependency updates

- Every version is exact. After any command that edits `package.json` (`expo install`, `yarn add`, a Dependabot pull request), strip a `^` or `~` at once and reinstall so `yarn.lock` matches; `yarn check:pins` fails otherwise. Compatibility aliases pin their npm target exactly. React Native Firebase pins the `firebase` JavaScript SDK exactly, so the two move together.
- Dependabot (`.github/dependabot.yml`) opens grouped npm and GitHub Actions pull requests monthly, after a three-day cooldown, with `versioning-strategy: increase` so pins stay exact. npm groups, first match wins: `expo-sdk`, `firebase-native`, `native-sdks`, `tooling`, then `everything-else` for minor and patch updates; majors outside the named groups arrive one per pull request. Security updates arrive in their own group whenever an alert is raised. `tests/scripts/dependabot-config.test.cjs` checks that every root and `tooling` dependency maps to its intended group.
- Merge policy: JavaScript-only bumps may merge and ship by OTA to the current runtime (`scripts/eas.sh` refuses an update when native inputs changed). Native-affecting bumps, meaning the dependency sections of `package.json` or native packages in `yarn.lock`, merge only while a store release is being prepared, in one batch, with a `version` bump. Expo SDK, React Native and compiler majors are deliberate manual upgrades with `yarn check:expo` and the native checks; deliberate deviations from Expo's recommended versions stay in `expo.install.exclude`. Nothing merges automatically.
- A Dependabot change to `package.json` reruns `postinstall`; a moved native package fails its hash guard until its patch in `patches/expo-native/` is rebased onto the new upstream source.
