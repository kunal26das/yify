# Yify v2 integrator handoff

These notes amend `docs/v2/SPEC.md`. Where they disagree with the spec, these notes win, and a later section wins over an earlier one. The integrator maintains this file through its own `v2/kit-<n>` pull requests; it is removed with `docs/v2/` in the release pull request. Streams read all of it before they start.

## Charter overrides (technical)

- **Visual identity: Lights Down, final and owner-approved (2026-11-26).** Night Ink `#0B0D13` (dark canvas, the default theme), Cool Paper `#F5F6F9` (light canvas), one Signal Lime `#C8F03C` accent, blue-grey neutrals only, Archivo 400/600/800 (`@expo-google-fonts/archivo` 0.4.2), Plus accents Ice, Orchid and Mono. The icon is **Clapmark** (an ink clapperboard-bookmark on lime). Every value lives in `config/brand.json`. Every colour value and the Lora + Hanken Grotesk pairing quoted in the spec are superseded.
- **Banned for v2:** brown, rust, terracotta, tan, beige, cream or parchment palettes; serif-headline-on-cream styling; anything that reads like Claude or Anthropic UI (for example `#D97757`, `#9C452B`, `#F3F0E9`). `yarn check:release` scans text and raster files for them.
- **CI job names are fixed:** branch protection on `main` requires exactly `Typecheck and tests` and `Web exports render and isolate catalog data`.
- **Firebase:** v2.0.0 carries `@react-native-firebase/*` 27.2.0 with the `firebase` JS SDK at exactly 13.3.0, the version 27.2.0 pins. Newer `firebase` releases stay out until React Native Firebase moves.
- **Android 7.x:** `plugins/withCoreLibraryDesugaring.js` stays while minSdk is 24 (YIFY-2Z), and the 2.0.0 DEX must contain the desugared `j$/nio/file/Path` classes.
- **Release:** `package.json` version `2.0.0`, versionCode `116`, runtime exactly `2.0.0`; a store binary, never an OTA onto 1.8.x. Order: (a) gates, (b) Firestore rules, (c) merge to `main` and the web/API deploy, (d) EAS production build and device QA including the upgrade over 1.8.33, (e) EAS Submit as a draft, (f) one Play edit with the listing and a 20% staged rollout. Each milestone needs the owner's approval (O-25).
- **Play listing languages:** Play reports exactly one listing language, `en-US` (checked 2026-11-27), so "every listing language" means `store-listing/en-US.json`.

## After F0-A (#1113)

- **I-25:** `SearchUrlState`, `DEFAULT_SEARCH_URL_STATE` and `searchPath()` live in `src/core/domain/search.ts`, not `src/core/navigation/searchUrl.ts`: `legacyMoviesToSearch` returns that type from `core/domain`, and the server middleware may only use domain and config.
- **Dates:** v1 `isJournalDate` became `isLocalDate` plus `isWatchDate`.
- **`tests/setup/register.mjs`:** the JSON-as-module transform applies only to ESM imports without a `type: 'json'` attribute, so CommonJS `require('../../app.json')` keeps working.
- **Docs** are Stream C's; the v1 legal pages need a Stream C rewrite.
- **Merges** into `redesign/v2` are squash merges.

## Identity (#1114, `952ea69`)

- **Accents:** four slots, not five: `default` Lime, `accent1` Ice, `accent2` Orchid, `accent3` Mono. An invented fifth accent ("Iris") was removed; unknown stored accents decode to `default`.
- `app.config.js` `primaryColor` is `colors.dark.surface` (`#0B0D13`). The splash uses `splash-icon.png` (light) and `splash-icon-dark.png` (dark) at `imageWidth` 96. No iOS icon variants. `BrandFont.weight` allows 800. `mediaScrim` is a flat `rgba(0, 0, 0, 0.6)`: the identity has no gradients.
- **Feature graphic copy:** "Find it. Watch the trailer. See where it streams." (`store-artifacts/v2/feature-graphic.png`).
- `public/og-card.png` was redrawn in Lights Down; P8 owns it from here. P8's `+html.tsx` (`WebDocument`) must link `favicon.ico`, the apple-touch icon and the manifest.
- **Approved icon files:** the 14 files merged in #1114 are the reference: `assets/images/{android-icon-foreground,android-icon-monochrome,favicon,icon,splash-icon,splash-icon-dark}.png`, `public/favicon.ico`, `public/icons/{apple-touch-icon,icon-192,icon-512-maskable,icon-512}.png`, `public/og-card.png`, `store-artifacts/v2/{feature-graphic,icon-512}.png`. The original session mirror was lost in a reboot; the integrator keeps a rebuilt mirror outside the repository for `yarn check:release --icons`, and `git diff --quiet 952ea69 -- <those paths>` proves the same thing.
- **Release blockers for Stream C:** `public/legal.css` still uses the warm palette and Georgia. `ios/` still carries v1's `#D97757` (P9's CNG decision removes or regenerates it).

## Spike S1 (reference branch `origin/v2/s1-spike`, never merged)

- Freeze the B route tree on `web.output: 'server'`. F0-D wrote the three web twins (title movie, title tv, person) as plain twins with `generateMetadata` and no loader.
- **P8-a:** expo-router computes a shared route's loader key with the array group name (`/(tabs)/(home,search,library,you)/title/movie/603-the-matrix`) while the server keys the data by the concrete group (`/(tabs)/(you)/...`), so the client's loader fetch matches no route. P8 fixes it with a small hash-guarded patch to expo-router (strip group names when matching loader keys) in `patches/expo-native/`, plus twins that read the loader inside `<Suspense fallback={<TitleRoute/>}>`.
- **Fallback P8-b:** the middleware renderer of the spec's fallback F1.

## After F0-B (#1116) and F0-C (#1117)

- **Analytics:** the catalog event is `store_update` (not `app_update`, which Firebase reserves and RNFirebase rejects); a test checks every catalog name against the reserved lists.
- **F0-B deviations that stand:** `getQueryClient` uses `environmentManager.isServer()`; `ApiResult` has an optional `source` (sets `X-Yify-Source`, always `fixture` in F0); `TMDB_FALLBACK_KEY` is not in `env.ts` yet (P1 adds it with `tmdbGet`); web Sentry adds `eventFiltersIntegration`; native Sentry passes no `environment`. A real NDK crash check needs a native trigger from P9 (`Sentry.nativeCrash()` throws a Java exception). Per-stream notes: the #1116 pull request body.
- **F0-D wiring (from F0-B):** API route adapters call `xRoute(request, params)` and export `OPTIONS` as `preflight('GET')` (availability and resolve are POST); the legacy catalog route calls `handleCatalogRequest(request, params.operation)`; auth proxy routes call `proxyFirebase(request, 'auth' | 'firebase', params.path)`; middleware calls `legacyRedirect(request)`; sitemap routes call `sitemapIndex` and `sitemapFile(request, params.name)`. `AppRoot` wraps the tree in `QueryProvider` and starts `startQueryLifecycle`, `startTelemetry` and `startStoreUpdates`; `RootErrorBoundary` calls `reportError(error, {boundary: 'root'})`.
- **P2:** `homeQueryOptions` reads its snapshot from `localStorage` on web, which the server render lacks, so the first web render must skip it. **Rail lazy mounting is P2's job:** B3.13's mount-when-near-viewport lives in the Home screen, not the kit `Rail`.
- **Kit (F0-C):** import each `@/core/ui/...` file directly; tokens come only from `config/brand.json`; web fonts are `Archivo-{400,600,800}.{latin,latin-ext,vietnamese}.woff2` in `public/fonts` (only latin 400 and 800 preloaded); icons are Material Symbols Rounded (Android fonts `YifyIcons.ttf` and `YifyIconsFilled.ttf`, inline SVG on web). The public kit API is listed in the #1117 pull request body.

## Kit 1 (#1118, `2e45435`): Expo SDK 58.1.0

- **Pins:** expo 58.1.0, expo-dev-client 58.0.22, expo-image 58.0.19, expo-network 58.0.6, expo-router 58.0.33, expo-splash-screen 58.0.15, expo-updates 58.0.23, with the Expo-internal `resolutions` aligned to what they declare.
- **`expo.install.exclude`** has eight entries (react-native-web removed because Expo recommends the installed 0.21.4); the spec's nine-entry C6.6 list is superseded.
- expo-router 58.0.33 kept the S1 loader-key bug (`build/hooks/useLoaderData.js` byte-identical to 58.0.32, SHA-256 `c2461898c9724e6d1cc1c54d19451fc28629be7c1eb1a4a24c83de23f8465349`).
- **Deferred check (P9, before release step d):** a cold launch on API 25 of a build that includes the newest Expo kit.

## After F0-D (#1119, `16b7e01`): foundation complete

- **Route ids** accept 1..MAX_TMDB_ID with up to 10 digits (amends A7.2 and C3.2's `\d{1,9}`); P4 and P8 implement the same rule.
- **Fixtures:** only titles 603, 299536, 1399, season 1399/1 and person 6384 have detail fixtures; other ids answer 404 in fixture mode by design.
- **Placeholders:** each stream replaces its own; "is being rebuilt" appears only in stream-owned files. Keep every F0.5 signature and pass the page title from `seo.ts` on every screen.
- **Library (P5):** the section tab list must stay a direct child of the headless tabs (a `LibraryShell tabs={...}` prop registers nothing); section tabs navigate with `router.navigate` because the kit `Touchable` drops the press event `TabTrigger` needs on web. Once, on the dev server only, the first render of `/library/watched` hit a server-rendering stack overflow (not reproduced, never on the production build): P5 must check it.
- **P1:** adapters are in place; a catch-all `params.path` arrives as one string. Config redirects still send grouped `Location` headers (for example `/watchlist` -> `/(tabs)/(library)/library`, from S1): answer those from the middleware with relative, ungrouped `Location`s.
- **P2/P3:** the home snapshot and `useGenres` read stored snapshots on web: render that UI only after hydration; keep `HOME_TITLE`.
- **P4:** keep the `TitleRoute` and `PersonRoute` props; the open-title, title-query and availability functions are frozen.
- **P6:** keep `preferencesSyncAccess` typed exactly `SyncedStoreAccess<PreferencesSectionState>`.
- **P7:** keep the types and the three tested Plus gates; both `openTitle` twins must keep the shared annotation `export const openTitle: OpenTitle = ...` (`contracts.ts` pins `OpenTitle`).
- **P8:** add loaders through P8-a in the exact `const {fn} = await import('@/server/seo/...'); return fn(...);` shape that architecture test 6 accepts; replace the `src/server/seo/{titlePage,personPage}.ts` placeholders; finish `WebDocument`; extend `check-web-export` to C3.8 with its exported helpers. Integrator-approved frozen-file change for P8: fix the duplicate `id="main"` (every stacked page renders one, so the skip link targets the hidden anchor screen until hydration and with JavaScript off) in the kit scaffold and skip-link files under `src/core/ui/**`, keeping their exports. Integrator-approved for P8 as well: the P8-a patch file and its single entry in `patches/expo-native/manifest.json` (P9 owns `patches/**` and rebases onto that entry).
- **C:** `LEGAL_PAGES` in `scripts/check-web-export.mjs` holds only `privacy.html` and `privacy/index.html` and fails once an exempted page is clean or missing: Stream C removes each entry as it rewrites the page (integrator-approved exception for that one constant); C6.8 item 8 is done when it is empty. `public/legal.css` must move to Lights Down before release.
- **Architecture test 10:** API routes and `app/+middleware.ts` may import only `src/server`, `src/core/domain`, `src/core/config` and types from `expo-router/server`.
- **Kit backlog (integrator):** the kit `TopAppBar` logs a Reanimated development warning on Android; the shell's `ReducedMotionConfig` line only logs a development warning.

## Kit 2 (#1120, `08d625f`)

- Removed the placeholder assertions for the auth adapters (P6) and `startStoreUpdates` (P9) from `src/core/platform/placeholders.test.cjs`; each stream tests its real implementation. The web Firebase app tests stay.

## Kit 3 (2026-12-15): Expo SDK 58.1.3, React Native 0.88.2 and this file

- **Why:** Expo published expo 58.1.3 and expo-router 58.1.0 on 2026-12-12, and `yarn check:expo` failed on every branch from then on.
- **Pins:** expo 58.1.3, expo-dev-client 58.0.23, expo-router 58.1.0, expo-sqlite 58.0.19, expo-status-bar 58.0.6, `@expo/metro-runtime` 58.0.19, react-native 0.88.2, react-native-screens 4.31.0 and `@react-native/metro-config` 0.88.2.
- **Resolutions:** expo-modules-core 58.2.2, expo-dev-launcher 58.1.1, expo-file-system 58.0.18, babel-preset-expo 58.0.30, `@expo/cli` 58.1.25, `@expo/metro-config` 58.0.27, `@expo/log-box` 58.0.16, `@expo/metro-file-map` 58.0.10 and `@expo/router-server` 58.0.27. The React Native alignment (`@react-native/{js-polyfills,asset-utils,dev-middleware,babel-plugin-codegen,codegen,normalize-colors}`) moves to 0.88.2, and `patches/expo-native/manifest.json` `reactNative` is `0.88.2`.
- **`android/`:** a clean prebuild changed nothing.
- **This is a native change.** The deferred API 25 cold-launch check (P9, before release step d) now covers Kit 3.
- **P8-a is still needed.** expo-router 58.1.0 rewrote `build/hooks/useLoaderData.js` (SHA-256 `fb9e87496b86a7250a828fa51b5cf5496d9dba2da3cddd0086fe0c2e041d2648`) and moved key derivation into `build/loaders/resolveLoaderPath.js` (`607db5e43c241061353f8f09de660e5123468be68f7b3010408ba9527bce19ba`).
  - The client still keys loader data by `getContextKey(node.contextKey)`, which keeps the array group `(home,search,library,you)`.
  - expo-server 58.1.1 keys it by `resolveLoaderContextKey(route.page, params)`, which uses the concrete group.
  - P8 rebases its draft patch (written against 58.0.33) onto 58.1.0, updates its manifest entry, and proves hydration end to end. The postinstall guard rejects the old entry, so the P8 worktree cannot install until that is done.

## Restart (2026-12-15)

- **The first stream run stopped about 30 minutes in** (2026-11-27 02:36, the session ended), probably from memory exhaustion: up to nine emulators, ten Metro servers and builds ran at once. Each stream branch keeps that run's commits, and its uncommitted draft was committed as one `WIP: unreviewed draft from the interrupted first stream run` commit and pushed: treat it as an unreviewed draft, keep what is right, fix or drop the rest.
- **Two P6 and P9 loops ran at once** in the first run (a message to a running agent forked it). P9's surviving loop pushed `a41e2f6`; P6's draft may hold duplicated work: check it before building on it.
- **Machine state:** a cleanup on 2026-12-14 removed every worktree's `node_modules`, the Yarn caches, the `Yify_V2_*` AVDs and the android-36 system image. The installed images are `system-images;android-37.0;google_apis_playstore_ps16k;arm64-v8a` and `system-images;android-25;google_apis;arm64-v8a`.
- **Shared limits:** at most three emulators and three heavy builds (`yarn export:web`, any `expo export`, Gradle) run at once. Streams take a slot with `$HOME/.cache/yify/v2-tools/slot.sh acquire emulator|build <stream>` and release it with `slot.sh release ...` when the step ends.
- **Integrator protocol:** the integrator does not message running stream agents. A stream messages the integrator only for a blocking frozen-file request and keeps working; everything else goes under "Requests for frozen files" in its pull request. Kit pull requests land on `redesign/v2`: fetch and rebase onto `origin/redesign/v2` before opening the pull request and again before finishing, reinstall if `yarn.lock` changed, and push with `--force-with-lease` after a rebase.
