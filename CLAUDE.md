# CLAUDE.md

Guidance for agents working in this repository.

**Status.** Auto-memory notes about the v1 layers, barrels, the release console, GitHub Pages, Crashlytics or sign-in-gated purchases are historical; `docs/v2/SPEC.md` governs until v2 ships, then this file does.

Yify is a movie and TV discovery and watch-diary app for Android and the web: what to watch, where to stream it in your country, official trailers, and a library of watchlist, diary and lists that syncs when you sign in. It is built with Expo SDK 58, React Native 0.88, React 19.3, expo-router with server rendering, TanStack Query and TypeScript 7. TMDB is the only catalog, always reached through the app's own edge API under `/api/v2` on EAS Hosting at `https://yify.expo.app`. Version 1 is the git tag `v1-baseline`; read a v1 file with `git show v1-baseline:<path>`. [README.md](README.md) describes the product; `docs/` holds the guides.

## Commands

| Task | Command |
| --- | --- |
| Install | `yarn install --frozen-lockfile` (in a worktree add `--cache-folder "$HOME/.cache/yify-yarn/<branch>"`) |
| Exact pins, Firebase alignment, native patches applied | `yarn check:pins` |
| Typecheck | `yarn typecheck` |
| Lint: boundaries, navigation guards, tokens, no comments | `yarn lint` |
| Tests | `yarn test` |
| One test file | `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./tests/setup/register.mjs --test src/core/domain/slug.test.ts` |
| Expo dependency compatibility | `yarn check:expo` |
| Web export, then render, metadata, data boundary and budget checks | `yarn export:web && yarn check:web` |
| Serve the web export (server output) | `yarn serve:web` |
| Dev server; development client | `yarn start`, `yarn web`, `yarn dev` |
| Local API without a TMDB key | `YIFY_API_FIXTURES=1 yarn web` |
| Android | `yarn android`, `yarn android:debug` (JDK 17) |
| Regenerate `android/` | `yarn prebuild` |
| Brand files; release gate | `yarn brand:stamp`; `yarn check:release` |
| Icon font and web fonts | `yarn build:icons`, `yarn build:fonts` |
| EAS (always through `scripts/eas.sh`) | `yarn eas <args>`, `yarn build:android:preview`, `yarn build:android:production`, `yarn submit:android:production --id <buildId>`, `yarn update:android`, `yarn deploy:web:preview` |
| Play listing and staged rollout | `yarn release:play` |

CI (`.github/workflows/ci.yml`) runs the install, `check:pins`, `typecheck`, `lint`, `test` and `check:expo` as `Typecheck and tests`, and the web export and checks as `Web exports render and isolate catalog data`; branch protection requires exactly those two names. `Native crash guards` and `Firestore rules` run when their inputs change. `deploy-web.yml` deploys `main` to EAS Hosting. [docs/development.md](docs/development.md) covers setup, environment variables, test conventions and QA.

## Architecture

- **Feature-sliced `src/`.** `src/core/` holds `domain`, `config`, `api`, `query`, `storage`, `store`, `navigation`, `platform` and `ui` (the component kit and theme). `src/features/<name>/` holds `shell`, `home`, `search`, `title`, `person`, `player`, `library`, `sync`, `account`, `settings`, `you`, `monetization` and `legacy`, each with `screens/`, `components/`, `hooks/`, `stores/`, `platform/` and `public/` as needed. `src/server/` is the edge API. Routes stay in the root `app/` as thin adapters of at most 30 lines. `src/app/` must never exist.
- **Aliases.** `@/*` maps to `src/*` and `@assets/*` to `assets/*`.
- **Direct imports, no barrels.** There is no `index.ts` or `index.tsx` under `src/`; import the module file itself.
- **Import boundaries** (enforced by `yarn lint` and `src/core/architecture.test.ts`): `core/domain` imports only `core/domain`; `core/config` imports only `core/domain` and `core/config`; the rest of `core` never imports features, server code or routes; a feature uses another feature only through its `public/` folder; routes import feature `screens/` and `public/` files only; server code, API routes and `app/+middleware.ts` import only `src/server`, `core/domain`, `core/config` and types from `expo-router/server`.
- **Platform splits only through `.web.ts(x)` twins inside platform adapters:** `src/core/platform/**`, `src/core/ui/**`, `src/features/<name>/platform/**`, the three named core adapters (`core/api/baseUrl`, `core/query/lifecycle`, `core/storage/kv`) and the three SSR route twins. No `Platform.OS`, `typeof window`, `typeof document` or `typeof navigator` anywhere else.
- **SDK containment** (architecture test 7). Ads and purchases only in `src/features/monetization/platform/`; YouTube and WebView only in `src/features/player/platform/`; Sentry only in `src/core/platform/telemetry/`; Firebase only in `src/core/platform/{auth,firebase,telemetry}/` and Google Sign-In only in `src/core/platform/auth/`; `expo-in-app-updates` and `expo-updates` in `src/core/platform/updates/` (and telemetry); `expo-sqlite` only in `src/core/storage/`. Clients call TMDB only through `/api/v2`; images come from `imageUrl()`.
- **Platform-free core.** `core/domain` and `core/config` import no React, React Native, Expo, Firebase, Sentry or TanStack package.
- **Erasable TypeScript.** No `enum`, `namespace`, parameter properties or `import x = require()`; type-only imports use `import type`. Pure tests run under Node's type stripping.
- **No import-time side effects**, except the Sentry module that `entry.ts` loads first. Everything else starts from `src/features/shell/start.ts` after mount. Server state lives only in `getServerState()` on `globalThis`, because every route, loader and the renderer are separate bundles.
- **Server state on the client** goes through TanStack Query (`src/core/query/`); local state lives in the stores of `src/core/store/` over the synchronous key-value store of `src/core/storage/`, whose keys are all declared in `keys.ts`.
- **Tests** sit next to their subject: `*.test.ts` for pure logic, `*.test.cjs` through `tests/helpers/loadTs.cjs` (with `rnMock.cjs` and `render.cjs`) for React, React Native and Expo modules. `tests/` holds the setup, helpers, contract tests, and the plugin, script, Firestore rules and web tests. There is no Jest.
- **Brand.** `config/brand.json` is the only source of the app name, colours, accents and fonts (the Lights Down identity: Night Ink and Cool Paper canvases, Signal Lime, Archivo, accent slots `default` and the Plus accents `accent1` to `accent3`). Code uses `APP_NAME` from `src/core/config/app.ts`, never the literal name; colours, type and radii come only from `src/core/ui/theme`. After changing the JSON run `yarn brand:stamp`, which also rewrites the `<span class="app-name">` text of the legal pages in `public/`.

## Standing rules

- **Exact pins.** Every dependency, dev dependency, resolution and alias is an exact version; never `^` or `~`. `expo install`, `yarn add` and Dependabot can write a range: strip it at once and reinstall so the lockfile matches. Aliases pin their npm target exactly (`"babel7": "npm:@babel/core@7.29.13"`).
- **Zero code comments.** Lint enforces it, which also rules out `eslint-disable`. Put the reasoning in the commit message.
- **No agent attribution** in commits or pull requests: no `Co-Authored-By` trailer for an agent and no "Generated with" line, whatever a tool's default says. The author is the person who asked for the change.
- **Display name from `APP_NAME`.** A rename is one edit to `config/brand.json` plus `yarn brand:stamp`; `tests/scripts/brand.test.cjs` fails on a stray literal in `src/` or `app/`.
- **No catch-and-show crash guards.** Find and fix the cause, or accept the issue; never wrap a crash in a screen that hides it.
- **No system dialogs.** `Alert.alert` and `window.alert`, `confirm` and `prompt` are banned; use `useConfirm()` from the kit.
- **Navigation.** Use `useRouter()`, `<Link>` or `<Redirect>`, never the global `router` from `expo-router` (YIFY-2R). Never call `router.setParams` or navigate inside `useEffect`, `useLayoutEffect` or `useInsertionEffect` (YIFY-36): URL writes happen in event handlers through `useUrlState().commit()`, whose result is named `url` or `<thing>Url`.

## Native

- `android/` is generated from `app.json`, `app.config.js`, `config/` and `plugins/`. Change native code only there, never by hand in `android/` or `ios/`, then run `yarn prebuild`; while `android/` is tracked, commit the regenerated tree with the change that caused it. Native patches to dependencies live in `patches/expo-native/`, hash-guarded by `postinstall`. iOS is not a target: the iOS keys in `app.json` stay so it can be regenerated later.
- Android builds need JDK 17: `export JAVA_HOME=$(/usr/libexec/java_home -v 17)`. Android Studio's bundled JBR 25 fails with a misleading CMake error.
- Every prebuild deletes `android/keystore.properties`. Production builds sign with EAS remote credentials; for a local signed build copy your private `keystore.properties` back after prebuild and never commit it or the keystore.
- Launch the app with `adb shell am start -n io.github.kunal26das.yify/.MainActivity`, never with `adb shell monkey`.
- `plugins/withCoreLibraryDesugaring.js` stays while `minSdkVersion` is 24: Expo Modules v2 loads `java.nio.file.Path`, and Android 7.x crashes at launch without NIO desugaring (YIFY-2Z).

## Monetization rules

- Yify Plus is the `remove_ads` entitlement on the existing Play subscriptions; the app reads only that entitlement and the current offering's monthly and annual packages, never prices or product ids. Benefits: no Yify ads on Android, unlimited lists (free keeps 3), the year in review, accent themes. Android purchases need no sign-in. Other features gate through `src/features/monetization/public/plus.ts`. [docs/monetization.md](docs/monetization.md) has the catalog, identity model and console procedures.
- The paywall opens only from the You card, `/plus` and the four contextual moments (fourth list, insights, the "Ad-free with Plus" row, an accent swatch). No automatic pop-ups.
- Ad pacing constants live only in `src/features/monetization/ads/adPolicy.ts`. One interstitial, Android only, on the tap that opens a title, before navigation.
- Never show an ad on or around a YouTube player, never on or after the Play trailer button, never on app start or a deep link.
- No remote ad flag; the emergency switch is `ADS_ENABLED` in an OTA update.
- No Yify ads on the web, no AdSense.
- No web checkout without the owner's sign-off: `EXPO_PUBLIC_WEB_CHECKOUT` stays unset.
- No external payment links on Android, and "Manage subscription" opens only Google Play.
- Copy says "{APP_NAME} ads" or "No {APP_NAME} ads", never a bare "No ads", and web surfaces make no ads claim at all; `tests/scripts/legal-pages.test.cjs` rejects a bare "no ads" anywhere in `public/`.

## Telemetry rules

- Expected failures go through `reportOperation()` (`src/core/platform/telemetry/operations.ts`) as metrics; only unexpected outcomes become Sentry error events.
- Never log a client-side `purchase` or `ad_impression`: RevenueCat and AdMob send those.
- Google Analytics, Sentry metrics and traces, and the RevenueCat instance-ID link run only with analytics consent, which is off until the user allows it. Crash and error reports stay on, scrubbed, without stored IPs.
- Events come only from the typed catalog in `src/core/platform/telemetry/events.ts`: no titles, search text, notes or other free text. Firebase reserves some names (the Play update event is `store_update`, not `app_update`). [docs/telemetry.md](docs/telemetry.md) has the catalog, funnels, alerts and the emulator-farm signatures.

## Web

- `web.output` is `server`: EAS Hosting server-renders the pages and serves the `/api/v2` routes from the same deployment. Title and person pages carry metadata and JSON-LD from their `.web.tsx` route twins, which load server code only with `await import('@/server/seo/…')`.
- `yarn check:web` serves the export with `YIFY_API_FIXTURES=1` (no TMDB call) and checks routes, metadata, headers, the client data boundary and the budget: at most 750,000 bytes of brotli JavaScript per route and 120,000 bytes of fonts.
- A successful `expo export` does not prove the page renders: load the build in a browser before calling web work done. `EXPO_PUBLIC_*` values are inlined at export time.
- The legal pages are static files in `public/` that load `/brand.css` and `/legal.css` only; `tests/scripts/legal-pages.test.cjs` guards them.

## Releases

- [docs/releases.md](docs/releases.md) is the procedure: store releases, OTA updates, web deploys, halt criteria and rollbacks.
- The runtime is the `package.json` `version` string, so bump `version` (and `versionCode`, and `APP_VERSION`, which a test keeps equal) whenever native code changes: dependencies, `app.json`, `app.config.js`, `plugins/`, `patches/` or tracked `android/`. A `versionCode` is never reused.
- OTA updates go only through `scripts/eas.sh`, which refuses to publish when native inputs changed since the `android-v<version>` tag.
- Deploy the Firestore rules, and verify the live ruleset, before any release that changes sync.

## Delivery

- Work on branches and open pull requests. No merge, deploy, store submission, OTA update or console change (Firebase, Google Cloud, RevenueCat, AdMob, Play, Sentry, EAS, GitHub settings) without the owner.
- Run EAS only through `scripts/eas.sh` or the `yarn` scripts that call it, never `eas` directly.
- Never write to production Firestore or Firebase Auth from development work; use the Firebase Local Emulator Suite. Use Google's test ad unit IDs outside production builds. Never print, log or commit a key or token.

## Until 2.0.0 ships

Work happens on `redesign/v2`, cut from `v1-baseline`; it merges into `main` only at release step (c) with the owner's approval. Branches merge into `redesign/v2` through pull requests. Only the integrator changes `package.json` and `yarn.lock`, and requests for changes to `src/core/**`, frozen contracts or other frozen files go under "Requests for frozen files" in the pull request. `docs/v2/SPEC.md` is the contract; the release pull request removes it and this section.

## Task completion

Cleanup is part of finishing every task:

- Reuse a suitable existing checkout. After a pull request merges or is intentionally closed, stop the helpers you started (dev servers, emulators) by their process id and remove the temporary worktree.
- Inspect tracked, untracked and needed ignored files before removal; preserve unfinished work, credentials and release evidence. Never force-remove a dirty worktree or discard unrelated changes to clean up.
- Delete merged local and remote branches, then prune stale remote references. Keep `main`, open pull request branches, branches still owned by an active task, and `release/*` branches that hold the source of a published OTA update.
- Report anything deliberately kept and why.
