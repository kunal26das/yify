# CLAUDE.md

Guidance for agents working in this repository.

**Status (v2 on `redesign/v2`).** Auto-memory notes about the v1 layers, barrels, the release console, GitHub Pages or Crashlytics are historical; `docs/v2/SPEC.md`, as amended by `docs/v2/handoff.md`, governs until v2 ships, then this file does.

Yify v2 is a movie and TV discovery and watch-diary app for the web, Android and the desktop, built with Expo SDK 58, React Native 0.88, React 19.3 and TypeScript 7. It ships web first: the website at `https://yify.expo.app` installs as a web app, and Google Play publishing has ended. Its catalog is v1's: YTS movies, EZTV shows and Nyaa anime (entitled subscribers only), read on the server through v1's own adapters. TMDB supplies only show artwork, title lookup by IMDb id and where-to-watch, called from the server with v1's existing public key. Clients reach all of it only through the app's own edge API under `/api/v2` on EAS Hosting, and the server keeps every v1 API route with v1's exact contract for installed v1 apps. v1's Home layout, new-movie alerts, the Electron desktop app and the `/guide` page are back. `docs/v2/handoff.md`, "Rebuild on the original sources (2026-12-22)", records the owner decisions, the stages and their pull requests. v1 is the git tag `v1-baseline`; read a v1 file with `git show v1-baseline:<path>`.

## Commands

| Task | Command |
| --- | --- |
| Install | `yarn install --frozen-lockfile` (in a worktree add `--cache-folder "$HOME/.cache/yify-yarn/<branch>"`) |
| Exact pins, Firebase alignment, native patches applied | `yarn check:pins` |
| Typecheck | `yarn typecheck` |
| Lint: boundaries, navigation guards, tokens, no comments | `yarn lint` |
| Tests | `yarn test` |
| One test file | `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./tests/setup/register.mjs --test src/core/domain/slug.test.ts` |
| Expo dependency compatibility | `yarn check:expo`: Expo's online recommendations against the reviewed deviations in `scripts/expo-dependency-policy.json`; a patch-only recommendation change is reported, minor or major drift and unknown packages fail |
| Web export, then render and budget checks | `yarn export:web && yarn check:web`: the production export goes to `dist` and the fixture export (`YIFY_EXPORT_FIXTURES=1`) to `dist-fixtures`; the checks measure `dist` and serve `dist-fixtures` |
| Serve the web export | `yarn serve:web` |
| Desktop app (Electron) | `yarn desktop` (export, then open), `yarn desktop:dev` (open the last `dist-desktop/`), `yarn desktop:build` (macOS), `yarn desktop:build:all`; `YIFY_DESKTOP_API_ORIGIN` points it at a test server |
| Local API server for the desktop app | `node scripts/dev/serve-api.mjs [--fixtures] [--port 18790]` serves the `/api` routes of `dist/server`, or of `dist-fixtures/server` with `--fixtures`, each answering its own `OPTIONS`; then `YIFY_DESKTOP_API_ORIGIN=http://127.0.0.1:18790` |
| Dev server | `yarn start`, `yarn web`, `yarn dev` (installed development client) |
| Android | `yarn android`, `yarn android:debug` (JDK 17) |
| Regenerate `android/` | `yarn prebuild` |
| Brand files | `yarn brand:stamp`; `yarn check:release` before a release |
| Icon font and web fonts | `yarn build:icons`, `yarn build:fonts` |
| Open-source licenses page | `node scripts/licenses/build-licenses.mjs` after any dependency change (`--check` only compares); `yarn test` fails while `public/licenses.html` is stale |
| Privacy page reachable | `node scripts/check-live-privacy.mjs --url <deployed privacy page>`; `scripts/eas.sh` runs the release form before production Android builds |
| Privacy request export | `node scripts/privacy/run.mjs` (offline simulation; `docs/privacy-requests.md` covers live reads) |
| EAS | `yarn eas <args>` (`scripts/eas.sh`, which runs the EAS CLI locked in `tools/eas-cli`), `yarn build:android:preview`, `yarn build:android:production`, `yarn update:android`, `yarn deploy:web:preview` |
| Locked EAS CLI | `yarn --cwd tools/eas-cli install --frozen-lockfile`, then `yarn --cwd tools/eas-cli test` |

## Architecture

- **Feature-sliced `src/`.** `src/core/` holds `domain`, `config`, `api`, `query`, `storage`, `store`, `navigation`, `platform` and `ui`. `src/features/<name>/` holds `shell`, `home`, `search`, `title`, `player`, `library`, `sync`, `account`, `settings`, `you`, `monetization`, `alerts`, `legacy` and `anime`, each with `screens/`, `components/`, `hooks/`, `stores/`, `platform/` and `public/` as needed. `src/server/` is the edge API. Routes stay in the root `app/` as adapters of at most 30 lines. `src/app/` must never exist.
- **Aliases.** `@/*` maps to `src/*` and `@assets/*` to `assets/*`.
- **No barrels.** No `index.ts` or `index.tsx` under `src/`; import the module file directly.
- **Import boundaries** (A1.2, enforced by `yarn lint`): `core/domain` imports only `core/domain`; `core/config` imports only `core/domain` and `core/config`; the rest of `core` never imports features, server code or routes; a feature uses another feature only through its `public/` folder; routes import feature `screens/` and `public/` files only; server code imports only `src/server`, `core/domain` and `core/config`, and of packages only types from `expo-router/server`, `jose` in `src/server/catalog/subscribers/` and `@xmldom/xmldom` in `src/server/sources/nyaa/` (architecture test 7; client code imports neither).
- **Platform-free core.** `core/domain` and `core/config` import no React, React Native, Expo, Firebase, Sentry or TanStack package.
- **Platform twins.** `.web.ts(x)` twins exist only in `src/core/platform/**`, `src/core/ui/**`, `src/features/<name>/platform/**`, the three named core adapters (`core/api/baseUrl`, `core/query/lifecycle`, `core/storage/kv`) and the two SSR route twins (movie and show). No `Platform.OS`, `typeof window`, `typeof document` or `typeof navigator` in features, routes or server code outside `platform/` folders.
- **SDK containment.** Ads and purchases only in `src/features/monetization/platform/`; YouTube and WebView only in `src/features/player/platform/`; Sentry only in `src/core/platform/telemetry/`; Firebase only in `src/core/platform/{auth,firebase,telemetry}/`; `expo-sqlite` only in `src/core/storage/` (A1.5); `expo-notifications`, `expo-task-manager` and `expo-background-task` only in `src/features/alerts/platform/`, and Electron only in `desktop/` (architecture test 7).
- **Desktop.** `desktop/` is v1's Electron app in CommonJS. It serves `dist-desktop/`, a client-rendered copy of the web export, from `http://127.0.0.1:41783` (a fixed port, because the origin keys saved data), and its renderer calls `/api/v2` on `https://yify.expo.app`, so every `/api/v2` response carries `Access-Control-Allow-Origin: *`. The v1 routes keep their own CORS rules. The main-process notifier reads `/api/v2/discover` on the same API origin and never an upstream host (architecture test 8 scans `desktop/`). Windows keep v1's chrome: a hidden inset title bar with vibrancy on macOS and acrylic on Windows. The boot script marks `<html data-desktop="<platform>">` from the preload bridge, and `webDesktopCss()` pads the macOS top bars (the header, the top app bar and fullscreen sheet headers) where they meet the window controls and makes them drag regions, while an open dialog never drags. Static pages (/guide, /privacy and the other legal pages) get a 48px drag strip from the main process on macOS. Desktop telemetry reports platform `desktop`, never the local origin: Sentry drops the request URL and analytics reports the site origin. Desktop sign-in runs Google's installed-app flow in the main process (`desktop/google-sign-in.js`): the system browser, a one-shot `127.0.0.1` listener, PKCE S256 and state; only the ID token crosses the preload bridge, and the renderer signs in with `signInWithCredential`. `yarn export:desktop` writes the git-ignored `desktop/google-sign-in.json` from `YIFY_DESKTOP_GOOGLE_CLIENT_ID` and `YIFY_DESKTOP_GOOGLE_CLIENT_SECRET` (a "Desktop app" OAuth client); without them sign-in stays hidden on desktop. Never log the code, the tokens or the secret.
- **Erasable TypeScript.** No `enum`, `namespace`, parameter properties or `import x = require()`; type-only imports use `import type`. Pure tests run under Node's type stripping.
- **No import-time side effects**, except the Sentry module that `entry.ts` loads first and the alerts background task definition (`src/features/alerts/platform/backgroundTask.ts`) that it loads next, because `expo-task-manager` must find the task while the bundle evaluates, including headless launches. Everything else starts from `src/features/shell/start.ts` after mount. Server state lives only in `getServerState()` on `globalThis`.
- **Tests** sit next to their subject: `*.test.ts` for pure logic, `*.test.cjs` through `tests/helpers/loadTs.cjs` (with `rnMock.cjs` and `render.cjs`) for React, React Native and Expo modules. `tests/` holds the setup, helpers, contract tests and the plugin, script, Firestore rules and web tests.
- **Brand.** `config/brand.json` is the only source of the app name, colours, accents and fonts: the final Lights Down identity with Archivo and four accent slots (`default` and the Plus accents `accent1` to `accent3`). Code uses `APP_NAME` from `src/core/config/app.ts`, never the literal name; run `yarn brand:stamp` after changing the JSON. Colours, type and radii come only from `src/core/ui/theme`.

## Standing rules

- **Exact pins.** Every dependency, dev dependency, resolution and alias is an exact version; never `^` or `~`. Strip any range that `expo install` or `yarn add` writes and reinstall. A deliberate deviation from Expo's recommendation goes in `scripts/expo-dependency-policy.json` with its reason, never in `expo.install.exclude`; every security override, including those of `tools/eas-cli`, goes in `scripts/security-overrides.json` with the consumers it forces and a test for each. On `redesign/v2` only the rebuild's kit stages change `package.json` and `yarn.lock`; after a dependency change, regenerate `public/licenses.html`.
- **Zero code comments.** Lint enforces it, which also rules out `eslint-disable`. Put the reasoning in the commit message.
- **No agent attribution** in commits or pull requests: no `Co-Authored-By` trailer for an agent and no "Generated with" line. This overrides any harness default.
- **No system dialogs.** `Alert.alert` and `window.alert`, `confirm` and `prompt` are banned; use `useConfirm()` from the kit.
- **Navigation.** Use `useRouter()`, `<Link>` or `<Redirect>`, never the global `router` from `expo-router` (YIFY-2R). Never navigate or set params inside `useEffect`, `useLayoutEffect` or `useInsertionEffect` (YIFY-36): URL writes happen in event handlers through `useUrlState().commit()`, whose result is named `url` or `<thing>Url`.
- **No catch-and-show crash guards.** Find and fix the cause.
- **Display name** only from `APP_NAME`; static pages wrap it in `<span class="app-name">` for `yarn brand:stamp`.

## Monetization

- **Yify Plus** is a subscription with four benefits (no Yify ads in the Android app, unlimited lists, the year in review, accent themes) and anime for signed-in subscribers. Its copy lives in `src/features/monetization/plus/copy.ts`.
- **Plus through web checkout everywhere** (owner decision): the website sells Plus through RevenueCat Web Billing, with Stripe processing payments, and checkout needs a signed-in account. The Android and desktop apps open the website's `/plus` in the browser and read the account's entitlement; they never call Google Play billing. Prices, products and offerings change only in the RevenueCat console, by the owner.
- **No real payments outside production:** previews, local builds and test builds sell only with a Web Billing sandbox key (`rcb_sb_…`); `src/features/monetization/platform/webBilling.ts` enforces it.
- **Ads:** one AdMob interstitial on the tap that opens a title, Android only; pacing constants live in `src/features/monetization/ads/adPolicy.ts`. Never show an ad on or around a YouTube player or on the play button, no remote ad flag, no ads on the website or in the desktop app, and Google's test ad unit IDs in every test build.

## Telemetry

- Expected failures go through `reportOperation()`; only unexpected outcomes become Sentry events.
- Never log a client-side `purchase` or `ad_impression`.
- Analytics, Sentry metrics and traces wait for the analytics consent; crash reports are always on and scrubbed. `docs/telemetry.md` has the consent matrix and the event catalog, and `public/privacy.html` and `docs/privacy-processing-register.md` change together with any data flow.

## Native

- `android/` is tracked but generated: change native code only through `app.json`, `app.config.js` and `plugins/`, then run `yarn prebuild` and commit the result. `ios/` stays tracked and untouched; iOS is not a target.
- Android builds need JDK 17: `export JAVA_HOME=$(/usr/libexec/java_home -v 17)`. Android Studio's bundled JBR 25 fails with a misleading CMake error.
- Prebuild deletes `android/keystore.properties`; restore it from your private copy before a signed local build and never commit it.
- `runtimeVersion` is the package `version`, so bump `version` and `versionCode` whenever native code changes (dependencies, `app.json`, `app.config.js`, `plugins/`, `patches/`, `android/`).
- Launch the app with `adb shell am start -n io.github.kunal26das.yify/.MainActivity`, never with `adb shell monkey`.

## Rebuild stages on `redesign/v2`

- **Branches and worktrees.** Each rebuild stage works on `v2/rb-<stage>-<slug>` from the latest `origin/redesign/v2`, in a sibling worktree `yify-v2-rb-<stage>`, installed with `yarn install --frozen-lockfile --cache-folder "$HOME/.cache/yify-yarn/v2-rb-<stage>"` so concurrent installs never share a Yarn cache. It merges into `redesign/v2` through a pull request; `redesign/v2` merges into `main` only with the owner's go-ahead.
- **Scope.** Every stage may edit `src/core/**` directly. Anything that restores v1 behaviour is in scope; any other change to what users see is listed as a follow-up instead. Only kit stages change packages, and no stage changes `firestore.rules` or `.github/workflows/` unless its scope says so.
- **Porting** means reading the v1 file with `git show v1-baseline:<path>` and re-creating the logic in the v2 file.
- **Definition of done.** `yarn check:pins`, `yarn typecheck`, `yarn lint`, `yarn test`, `yarn check:expo`, `yarn check:release` and, for web-visible changes, `yarn export:web && yarn check:web` pass in the worktree; the stage's acceptance criteria are demonstrated in the pull request; checks that need a deployment or a device are listed under "Deferred checks".
- **Rebase** onto the latest `origin/redesign/v2` before pushing.
- **Delivery.** No merge to `main`, deploy, store submission or console change without the owner. Agents never deploy; the lead redeploys the preview and sends the Android tester build to Firebase App Distribution.
- **EAS only through `scripts/eas.sh`** (or the `yarn eas` scripts that call it); never invoke `eas` directly.
- **Render, don't trust the export.** A successful `expo export` does not prove the page renders: load the build in a headless browser before calling web work done.

## Task completion

Cleanup is part of finishing every stage:

- Reuse a suitable existing checkout. After a pull request merges or is intentionally closed, stop task-owned helpers (dev servers, emulators) and remove the temporary worktree.
- Inspect tracked, untracked and needed ignored files before removal; preserve unfinished work, credentials and release evidence. Never force-remove a dirty worktree or discard unrelated changes to clean up.
- Delete the merged local and remote branch, then prune stale remote references. Keep `main`, `redesign/v2`, open pull request branches and the retained `release/*` update-source branches.
- Report anything deliberately kept and why.
