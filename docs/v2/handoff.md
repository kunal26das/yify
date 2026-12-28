# Yify v2 integrator handoff

These notes amend `docs/v2/SPEC.md`. Where they disagree with the spec, these notes win, and a later section wins over an earlier one. The integrator maintains this file through its own `v2/kit-<n>` pull requests. It stays in the repository with `docs/v2/` as the record of v2's decisions ([Cutover X](#cutover-x-2026-12-24-mains-workflows-records-and-deploy-for-v2)). Streams read all of it before they start.

## Charter overrides (technical)

- **Visual identity: Lights Down, final and owner-approved (2026-11-26).** Night Ink `#0B0D13` (dark canvas, the default theme), Cool Paper `#F5F6F9` (light canvas), one Signal Lime `#C8F03C` accent, blue-grey neutrals only, Archivo 400/600/800 (`@expo-google-fonts/archivo` 0.4.2), Plus accents Ice, Orchid and Mono. The icon is **Clapmark** (an ink clapperboard-bookmark on lime). Every value lives in `config/brand.json`. Every colour value and the Lora + Hanken Grotesk pairing quoted in the spec are superseded.
- **Banned for v2:** brown, rust, terracotta, tan, beige, cream or parchment palettes; serif-headline-on-cream styling; anything that reads like Claude or Anthropic UI (for example `#D97757`, `#9C452B`, `#F3F0E9`). `yarn check:release` scans text and raster files for them.
- **CI job names are fixed:** branch protection on `main` requires exactly `Typecheck and tests` and `Web exports render and isolate catalog data`.
- **Firebase:** v2.0.0 carries `@react-native-firebase/*` 27.2.0 with the `firebase` JS SDK at exactly 13.3.0, the version 27.2.0 pins. Newer `firebase` releases stay out until React Native Firebase moves.
- **Android 7.x:** `plugins/withCoreLibraryDesugaring.js` stays while minSdk is 24 (YIFY-2Z), and the 2.0.0 DEX must contain the desugared `j$/nio/file/Path` classes.
- **Release:** `package.json` version `2.0.0`, runtime exactly `2.0.0`; never an OTA onto 1.8.x. The version code is 118 since stage K4, above main's 117. Order: (a) gates, (b) Firestore rules, (c) merge to `main` and the web/API deploy. Google Play publishing has ended, so steps (d) to (f) are gone. Decision 4 of "Rebuild on the original sources (2026-12-22)" below covers the Android tester build and which steps need a new owner go-ahead (O-25).

## After F0-A (#1113)

- **I-25:** `SearchUrlState`, `DEFAULT_SEARCH_URL_STATE` and `searchPath()` live in `src/core/domain/search.ts`, not `src/core/navigation/searchUrl.ts`: `legacyMoviesToSearch` returns that type from `core/domain`, and the server middleware may only use domain and config.
- **Dates:** v1 `isJournalDate` became `isLocalDate` plus `isWatchDate`.
- **`tests/setup/register.mjs`:** the JSON-as-module transform applies only to ESM imports without a `type: 'json'` attribute, so CommonJS `require('../../app.json')` keeps working.
- **Docs** were Stream C's; the rebuild's stage C rewrote them and the legal pages for the original sources.
- **Merges** into `redesign/v2` are squash merges.

## Identity (#1114, `952ea69`)

- **Accents:** four slots, not five: `default` Lime, `accent1` Ice, `accent2` Orchid, `accent3` Mono. An invented fifth accent ("Iris") was removed; unknown stored accents decode to `default`.
- `app.config.js` `primaryColor` is `colors.dark.surface` (`#0B0D13`). The splash uses `splash-icon.png` (light) and `splash-icon-dark.png` (dark) at `imageWidth` 96. No iOS icon variants. `BrandFont.weight` allows 800. `mediaScrim` is a flat `rgba(0, 0, 0, 0.6)`: the identity has no gradients.
- **Tagline:** "Find it. Watch the trailer. See where it streams.", on `public/og-card.png`. The store feature graphic that also carried it was removed in stage C, as Google Play publishing has ended.
- `public/og-card.png` was redrawn in Lights Down; P8 owns it from here. P8's `+html.tsx` (`WebDocument`) must link `favicon.ico`, the apple-touch icon and the manifest.
- **Approved icon files:** the 14 files merged in #1114 are the reference: `assets/images/{android-icon-foreground,android-icon-monochrome,favicon,icon,splash-icon,splash-icon-dark}.png`, `public/favicon.ico`, `public/icons/{apple-touch-icon,icon-192,icon-512-maskable,icon-512}.png`, `public/og-card.png`, `store-artifacts/v2/{feature-graphic,icon-512}.png`. Stage C removed the two `store-artifacts/v2` files, the Play listing graphics, so 12 of them remain and the mirror drops the other two. The original session mirror was lost in a reboot; the integrator keeps a rebuilt mirror outside the repository for `yarn check:release --icons`, and `git diff --quiet 952ea69 -- <the 12 paths>` proves the same thing.
- **Release blockers for Stream C (resolved):** stage C moved `public/legal.css` to Lights Down, with the Archivo faces and `brand.css` colours, and `ios/` no longer carries `#D97757`.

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
- **`expo.install.exclude`** had eight entries (react-native-web removed because Expo recommends the installed 0.21.4) until kit K4 replaced it with `scripts/expo-dependency-policy.json`, which records the same eight deviations; stage C brought the spec's C6.6 list, which had nine, in line.
- expo-router 58.0.33 kept the S1 loader-key bug (`build/hooks/useLoaderData.js` byte-identical to 58.0.32, SHA-256 `c2461898c9724e6d1cc1c54d19451fc28629be7c1eb1a4a24c83de23f8465349`).
- **Deferred check (now on the tester build):** a cold launch on API 25 of a build that includes the newest Expo kit. Release step (d) is gone, so the check runs on the Android tester build. K3's land step ran it on K3's release APK on an offline API 25 emulator: 543 ms cold start, no crash.

## After F0-D (#1119, `16b7e01`): foundation complete

- **Route ids** accept 1..MAX_TITLE_ID with up to 10 digits (amends A7.2 and C3.2's `\d{1,9}`); P4 and P8 implement the same rule.
- **Fixtures:** fixture mode now covers every title that Home, the lists, Search and the Shows pages link to: 60 fixture files in `src/server/fixtures/v2/` since stage Q, where there were 16 (R27). An id without a fixture still answers 404 in fixture mode by design. (At F0-D only titles 603, 299536, 1399, season 1399/1 and person 6384 had fixtures, and person pages are gone.)
- **Placeholders:** each stream replaces its own; "is being rebuilt" appears only in stream-owned files. Keep every F0.5 signature and pass the page title from `seo.ts` on every screen.
- **Library (P5):** the section tab list must stay a direct child of the headless tabs (a `LibraryShell tabs={...}` prop registers nothing); section tabs navigate with `router.navigate` because the kit `Touchable` drops the press event `TabTrigger` needs on web. Once, on the dev server only, the first render of `/library/watched` hit a server-rendering stack overflow (not reproduced, never on the production build): P5 must check it.
- **P1:** adapters are in place; a catch-all `params.path` arrives as one string. Config redirects still send grouped `Location` headers (for example `/watchlist` -> `/(tabs)/(library)/library`, from S1): answer those from the middleware with relative, ungrouped `Location`s.
- **P2/P3:** the home snapshot and `useGenres` read stored snapshots on web: render that UI only after hydration; keep `HOME_TITLE`.
- **P4:** keep the `TitleRoute` and `PersonRoute` props; the open-title, title-query and availability functions are frozen.
- **P6:** keep `preferencesSyncAccess` typed exactly `SyncedStoreAccess<PreferencesSectionState>`.
- **P7:** keep the types and the three tested Plus gates; both `openTitle` twins must keep the shared annotation `export const openTitle: OpenTitle = ...` (`contracts.ts` pins `OpenTitle`).
- **P8:** add loaders through P8-a in the exact `const {fn} = await import('@/server/seo/...'); return fn(...);` shape that architecture test 6 accepts; replace the `src/server/seo/{titlePage,personPage}.ts` placeholders; finish `WebDocument`; extend `check-web-export` to C3.8 with its exported helpers. Integrator-approved frozen-file change for P8: fix the duplicate `id="main"` (every stacked page renders one, so the skip link targets the hidden anchor screen until hydration and with JavaScript off) in the kit scaffold and skip-link files under `src/core/ui/**`, keeping their exports. Integrator-approved for P8 as well: the P8-a patch file and its single entry in `patches/expo-native/manifest.json` (P9 owns `patches/**` and rebases onto that entry).
- **C:** `LEGAL_PAGES` in `scripts/check-web-export.mjs` holds only `privacy.html` and `privacy/index.html` and fails once an exempted page is clean or missing. On the original sources the privacy policy must name YTS, EZTV and Nyaa to describe its data flows, so stage C keeps exactly those two entries, and the terms, support, deletion, guide and licenses pages stay free of the banned strings (`tests/scripts/legal-pages.test.cjs`). `public/legal.css` moved to Lights Down in stage C.
- **Architecture test 10:** API routes and `app/+middleware.ts` may import only `src/server`, `src/core/domain`, `src/core/config` and types from `expo-router/server`.
- **Kit backlog (integrator):** the kit `TopAppBar` logs a Reanimated development warning on Android; the shell's `ReducedMotionConfig` line only logs a development warning.

## Kit 2 (#1120, `08d625f`)

- Removed the placeholder assertions for the auth adapters (P6) and `startStoreUpdates` (P9) from `src/core/platform/placeholders.test.cjs`; each stream tests its real implementation. The web Firebase app tests stay.

## Kit 3 (2026-12-15): Expo SDK 58.1.3, React Native 0.88.2 and this file

- **Why:** Expo published expo 58.1.3 and expo-router 58.1.0 on 2026-12-12, and `yarn check:expo` failed on every branch from then on.
- **Pins:** expo 58.1.3, expo-dev-client 58.0.23, expo-router 58.1.0, expo-sqlite 58.0.19, expo-status-bar 58.0.6, `@expo/metro-runtime` 58.0.19, react-native 0.88.2, react-native-screens 4.31.0 and `@react-native/metro-config` 0.88.2.
- **Resolutions:** expo-modules-core 58.2.2, expo-dev-launcher 58.1.1, expo-file-system 58.0.18, babel-preset-expo 58.0.30, `@expo/cli` 58.1.25, `@expo/metro-config` 58.0.27, `@expo/log-box` 58.0.16, `@expo/metro-file-map` 58.0.10 and `@expo/router-server` 58.0.27. The React Native alignment (`@react-native/{js-polyfills,asset-utils,dev-middleware,babel-plugin-codegen,codegen,normalize-colors}`) moves to 0.88.2, and `patches/expo-native/manifest.json` `reactNative` is `0.88.2`.
- **`android/`:** a clean prebuild changed nothing.
- **This is a native change.** The deferred API 25 cold-launch check (now on the tester build) covers Kit 3.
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

## Kit 3.1 and integration decisions (2026-12-16)

### Hydration rule (web, D9)

- **The hydration render must equal the server render.** Nothing derived from client-only state (localStorage snapshots, stored preferences, consent, library, entitlement, window size) may change output before `useHydrated()` is true. Feature code that reads client-only state renders the server value until then.
- `useHydrated()` (`src/core/ui/layout/useWindowClass.ts`) is false exactly while its own component hydrates, because it returns React's server snapshot then. That stays correct inside the route `Suspense` boundaries expo-router adds, which hydrate in later passes than the root. A flag set in a root effect is not: the root's effects run before those boundaries hydrate. A component that mounts after hydration (client navigation) sees `true` on its first render.
- **Different passes are normal.** A stack anchor mounts its screen under every pushed route (`unstable_settings` in `app/(tabs)/(home,search,library,you)/_layout.tsx`): `/settings/*` renders `YouScreen` under the settings screen, and a title or person page renders its tab's anchor screen (Home, Search, Library or You) under it. Those screens hydrate in different passes, so state that one screen's effects change (a seeded query, a store loaded on mount) is already changed when the other screen hydrates. The same holds for a root component and a route screen, and for nested `Suspense` boundaries.
- Kit 3.1 made the core snapshot queries (home, genres, regions) and the web theme attributes hydration-safe. **The snapshot queries are safe only through `useSnapshotQuery`** (below): a raw `useQuery` of them still fails when two mounted components read the same query. Until a reader uses `useSnapshotQuery`, it must render the server value itself until its own `useHydrated()` is true, so feature-level masking stays required.
- **Test it** with `tests/helpers/hydration.cjs` (below), and in the browser with first and repeat visits of every route that mounts the reader, at 1280 and 390 px.

### Kit 3.1: snapshot queries

- **Defect:** the P6 merge step (#1134) found that every repeat visit to `/you` and every `/settings/*` page failed hydration with React error #418. `homeQueryOptions`, `genresQueryOptions` and `regionsQueryOptions` took `initialData` from the localStorage snapshots, which the server does not have. Home (P2), Search filters (P3) and Where to watch (P4) would have failed the same way.
- **Fix, part 1: no snapshot in the cache before a reader hydrates.** `src/core/platform/hydration{,.web}.ts` exports `HYDRATES` (true on web only).
  - Native applies the snapshot as `initialData` when the query is created, exactly as before.
  - On web the three options have no `initialData`. They carry the snapshot reader in `meta`, and `createQueryClient()` subscribes `seedSnapshots` (`src/core/query/snapshots.ts`) to the query cache. When an observer subscribes to a query that still has no data, the seeder applies the snapshot with `query.setState`: status `success`, `dataUpdatedAt` set to the snapshot's `savedAt`, `dataUpdateCount` left at 0.
  - Observers subscribe in passive effects after their own component's hydration commit, so the first reader of a query never sees its snapshot while hydrating. React re-renders synchronously in the same effect flush, so a repeat visit still shows the snapshot straight after hydration.
- **Fix, part 2: every reader hides the result until its own component has hydrated.** Part 1 alone was not enough: once the first reader seeds a query, a second reader of the same query that hydrates in a later pass renders the seed. With P6 merged, repeat visits to `/settings` and `/settings/streaming` still threw one #418, because `YouScreen` (through `SettingsList`) and the settings screen both read `useRegions()`.
  - `useSnapshotQuery(options)` (`src/core/query/useSnapshotQuery.ts`) wraps `useQuery`. While its caller's `useHydrated()` is false it returns TanStack's loading result: no data, no error, `status: 'pending'`, `fetchStatus: 'fetching'`, `dataUpdatedAt` 0. The server render takes the same branch, so the two always match. The query itself is still created and subscribed.
  - Once its caller has hydrated, it returns the real `useQuery` result. On native `useHydrated()` is true from the first render, so the snapshot still shows at once.
- **Rule:** components read `homeQueryOptions`, `genresQueryOptions` and `regionsQueryOptions` only through `useSnapshotQuery`. Prefetches and `queryClient` calls outside render are unaffected.
- **Merge steps (required):**
  - Kit 3.1 switched F0-D's `useGenres` (`src/features/search/public/useGenres.ts`) and `useRegions` (`src/features/settings/public/streaming.ts`). No stream changes `useGenres`, so P2 and P3 take it as it is. P4's `WhereToWatch` reads `useRegions`.
  - **P6:** `streaming.ts` conflicts only in its import lines. Keep the `useSnapshotQuery` import and P6's `./preferences` import; `useRegions` keeps `useSnapshotQuery(regionsQueryOptions())`.
  - **P2:** `useHome` calls `useSnapshotQuery({...options, enabled: hydrated})` instead of `useQuery`. Its own `hydrated` masking may stay.
  - **P3:** `useTrending` calls `useSnapshotQuery(homeQueryOptions(region))` instead of `useQuery`. One P3 assertion changes: the `SearchScreen.test.cjs` test "before hydration the Genre chip shows a count and trending shows skeletons…" expects one `aria-busy` region before hydration. With `useGenres` on `useSnapshotQuery`, the Genre sheet body also shows its skeleton until hydration, as it does in the server render, so the count before hydration is 2. After hydration it is 0, as before.
  - Each merge step checks `git grep -n -e homeQueryOptions -e genresQueryOptions -e regionsQueryOptions -- src/features` for any other component read, and reruns the browser check of the hydration rule.
  - Checked on 2026-12-16 by merging each stream branch locally onto Kit 3.1: with the changes above, `yarn test` passes for P2, P3, P4, P5, P6, P7 and C. P8 and P9 fail the same tests with and without Kit 3.1 (native patches this install has not applied, and for P8 also its SEO tests on top of the merged P1), so Kit 3.1 adds no failure there.
- **`setState`, not `setQueryData`:** `setQueryData` counts as a data update (`dataUpdateCount` 1), which on web only would hide the A4.5 snapshot notice (P2 tests `dataUpdateCount === 0`). `setState` is TanStack's persistence API and leaves the query in the state native `initialData` produces.
- **Fresher data wins.** Seeding fills only a query with no data at the moment its observer subscribes. Loader data and fetched data stay, and a running or later fetch replaces the seed. A stale snapshot shows and then refetches in the background, as on native.
- **Limits:**
  - Client navigation to a screen whose snapshot query was never built in the session may show one loading frame before the seed.
  - `useSnapshotQuery` covers only the query result. Other client-only state that a reader combines with it, such as the stored region or preferences, follows the hydration rule on its own.

### Kit 3.1: web theme attributes

- **Defect (B2.11):** `ThemeProvider.web.tsx` wrote `data-theme` and `data-accent`, and `systemBars.web.ts` wrote `meta[name="theme-color"]`, in an effect on every commit. That included the hydration commit, where the preferences store still returns the server defaults. A stored light theme that the boot script had applied before paint flipped to dark and back. P8's `check-web-export --browser` B2.11 row fails on that flip.
- **Fix:** neither file writes before `useHydrated()` is true. After that, each writes only a value that differs from the document.
- **Not yet exercised: a stored Plus accent.** P7's `usePlus()` is still a free stub, so `effectiveAccent` resolves every stored accent to `default`, and P8's boot script, which reads the accent from `plus.entitlement.v1`, is not merged. The browser check covered `data-theme` and `meta[name="theme-color"]` only. At the P7 and P8 merge steps, rerun the first-paint recorder with a stored Plus entitlement and a non-default accent. `usePlus()` must report the stored status at the first render after hydration, so that `ThemeProvider.web` writes nothing when the boot script has already set `data-accent`.

### Kit 3.1: POST body-read timer (P1 hardening)

- `bodyWithinDeadline` (`src/server/http/respond.ts`) reads a POST body under `BODY_READ_MS` (5000 ms), combined with the route deadline.
- A body still stalled at the timer answers the existing 504 `upstream_timeout` envelope (`Cache-Control: no-store`, `Retry-After: 10`) and returns its admission lease at once. It never answers 400, because 400's public cache policy could pin a timing failure at the edge.
- **Reason (independent P1 verification):**
  - Before, a stalled body held a full admission lease until the route deadline (12.5 s for availability, 20.5 s for resolve).
  - Four IPs renewing stalls at about 7 requests per second kept one isolate's 64 slots full. Every client on that isolate got 429, including the legacy `/api/catalog` that installed 1.8.x apps use.
  - With the timer, a body at the 16 KiB cap (`MAX_BODY_BYTES`, 16,384 bytes) needs about 27 kbit/s to arrive within 5 s: its 131,072 bits alone take 26.2 kbit/s, before protocol overhead. At 20 kbit/s about 12 KiB fits (12,500 bytes), more than any realistic availability or resolve body: at most 40 keys or 20 ids, under about 1 KB. In the steady state, filling 64 slots would take about 7 IPs at 14 requests per second, close to what draining the isolate token bucket already takes.
- **Burst window that remains:** 4 IPs renewing stalls immediately still held all 64 slots for about 90 s, until each IP's 120-token bucket ran out (no fresh-IP probe was admitted before 90 s, then 10 of 10 per 5 s). Before the timer, the same 4 IPs pinned the isolate indefinitely, so this is not a regression. If the window matters, lower the POST per-IP concurrency or the bucket burst; Kit 3.1 changes neither.

### Kit 3.1: hydration test helper

- `renderHydration(options)` in `tests/helpers/hydration.cjs`:
  1. Renders `render('server')` with `renderToString`, with no `window` or `document`.
  2. Installs a small fake DOM: the server HTML parsed into `#root`, `localStorage` from `storage`, `matchMedia` answering for `colorScheme`, and `<html>` attributes (`htmlAttributes`) and `head` markup as a boot script would leave them.
  3. Renders `render('client')` to a string, which is the markup the hydration render produces.
  4. Hydrates a fresh `render('client')` with the real `react-dom` `hydrateRoot` inside `act`.
- **It returns:**
  - `serverHtml` and `hydrationHtml`.
  - `errors`: recoverable, caught and uncaught errors.
  - `warnings`: every `console.error`, which is where React reports attribute mismatches.
  - `html()`, `mutations(target?)` (attribute writes since hydration began), `act(work)`, `settle()`, and `unmount()`, which also restores the globals.
- `assertHydrates(options)` fails on any markup difference, error or warning.
- **Constraints:**
  - `render(side)` must build fresh module instances (load them with `loadTs`).
  - The tree must render React DOM elements; mock `react-native` components to DOM elements where needed.
  - The parser covers React's server output, not raw-text elements such as `<script>`.
  - Unmount in a `finally`, not in `t.after`: `afterEach` hooks run before `t.after` hooks.
  - In one test file, run `react-test-renderer` tests before the first `renderHydration`. `react-dom/server` leaves each context it rendered marked as its own, so a later `react-test-renderer` render of the same provider logs "Detected multiple renderers concurrently rendering the same context provider".
  - To cover a value that two components read, put the readers where they hydrate in different passes: one at the root and one in a `Suspense` boundary, or in two nested boundaries. Readers in sibling boundaries do not expose the bug.
- Examples: `src/core/query/snapshots.test.cjs` (including both two-pass shapes for `useSnapshotQuery`, and the raw `useQuery` failure they prevent) and `src/core/ui/theme/ThemeProvider.test.cjs`.

### Integration decisions

- **D1 bundled fixtures:** P8's `check-web-export` allowance stays during integration, so `redesign/v2` CI stays green. The check already refuses the allowance for `main` and for the release pull request. Keeping fixtures out of production server bundles is a release blocker that the integrator handles after the last merge, not in a merge step.
  - **Resolved by rebuild B (2026-12-23):** production server bundles carry no fixture data, and the allowance is gone (D10).
- **D2 (C3.4 versus C3.2):** `/search` and `/plus` are `noindex`, so they leave `/sitemaps/static.xml`, and its six static pages become four. The P8 step makes that change in `src/server/seo/sitemaps.ts` and `tests/web/sitemaps.test.ts`.
- **D3:** C3.2's loader-data rule is the exact `Accept: application/json`, as P8 implemented it.
- **D4 TMDB key:**
  - There is no `TMDB_FALLBACK_KEY`. The repository is public, so no key is ever committed.
  - `tmdbKeySource()` returns `'env' | 'fixtures' | null`. Without the server key, every live TMDB route answers 502.
  - The server TMDB key must be configured before spike S2. It is also a hard precondition for release step (c).
  - **Superseded (2026-12-22)** for v1's already-public key by R1 of "Rebuild on the original sources (2026-12-22)" below: the server uses that key, and there is no `TMDB_API_KEY` variable or server key to configure.
- **D5:** P1's listed deviations are accepted:
  - partial answers use the short lastGood cache policy;
  - the image proxy streams under a 5 MB cap;
  - the legacy catalog answers `HEAD` with 405;
  - the middleware also answers the config redirects with clean relative `Location`s;
  - the auth proxy answers 408 when a POST body stalls past 15 s.
- **D6:** P9's spec amendments are accepted:
  - **C4.8 OTA guard, step 2:** `check-ota-compat.mjs` compares the full input list: `yarn.lock`, `app.json`, `app.config.js`, `plugins`, `patches` and a tracked `android/`, plus `config/brand.json`, `config/android`, `sentry.options.json`, `firebase.json`, and every `./` path in the evaluated Expo config outside `web` and `ios`.
  - **C4.14:** the DEX check is the tab-safe `grep -E '^C[[:space:]].*[[:space:]]j\$\.nio\.file\.Path$'`. The old form never matches.
  - **Q3 and Q5:** API 37 (`system-images;android-37.0;google_apis_playstore_ps16k;arm64-v8a`) stands in for the removed android-36 image (`yify-api36`).
- **D7:** kit, domain and spec requests in stream pull request bodies are not implemented in merge steps, except these earlier approvals:
  - P8's duplicate `id="main"` fix, with its `src/core/ui/testing/kit.cjs` and `ScreenScaffold.test.cjs` changes;
  - P8-a, with its single manifest entry;
  - Stream C's `LEGAL_PAGES` constant;
  - cross-stream edits named in a merge step's own instructions.

  The integrator batches every other request into Kit 4 after the last merge.
- **D8:** B4.13 says the consent prompt shows "never over the Plus sheet". The P7 merge step gates `ConsentPrompt` on P7's public Plus-sheet state, with a test.
- **D9:** the hydration rule above.
- **D10 (2026-12-22), C3.3 S1-4 during integration:**
  - At the P8 merge step `dist/server` was 13,232,709 bytes, 8,080,292 without fixture data, against the 5,000,000-byte S1-4 budget. The growth since Kit 3 comes from client-only SDKs that merged streams put into the server render: `@revenuecat/purchases-js` (about 1.15 MB), Sentry (about 1.06 MB), Reanimated (about 0.68 MB) and gesture-handler (about 0.27 MB). Only a cross-stream kit can cut them, once every stream has merged.
  - Until rebuild B, 5,000,000 bytes was the release gate only (`--strict`, `main` and the release pull request), integration merges failed only above a 10,000,000-byte ceiling without fixture data, and D1's allowance covered the fixture data.
  - **Resolved by rebuild B (2026-12-23):** `check-web-export` fails on every branch when the production export's `dist/server` is over 5,000,000 bytes without source maps, and names its largest contributors. The integration ceiling, the D10 note, `--strict` and D1's allowance are gone.
    - `yarn export:web` writes two exports of one tree: the production export to `dist` and the fixture export, with `YIFY_EXPORT_FIXTURES=1`, to `dist-fixtures`. Metro resolves the fixture modules (`src/server/fixtures/catalog.ts`, `providers.ts`, `regions.ts` and `src/server/sources/fixtures/fixtureFetch.ts`) to the throwing stand-ins in `src/server/fixtures/excluded.ts` unless that flag is set; development builds never change.
    - `check:web` measures `dist`, fails on any fixture JSON or recording in `dist/server`, requires all 61 fixture files (the 60 title fixtures and `recordings.json`) in `dist-fixtures/server`, requires the two client trees to be byte-identical, and runs every page and browser check against `dist-fixtures`. It recognises a fixture by the exact value of the bundled JSON module, release lists included.
    - Server bundles resolve `@revenuecat/purchases-js`, `@sentry/browser`, `firebase/app`, `firebase/auth` and `firebase/analytics` to `scripts/metro/clientOnly.cjs`, which throws, and Reanimated, Gesture Handler and Worklets to the stand-ins in `scripts/metro/server/`. `react-dom/client` and React DOM's legacy server renderer resolve to empty modules. The stand-ins render the first frame Reanimated renders with the same element tree, so ids from `useId` match the client, create the same module-level style sheets, and throw on anything they cannot render the same way. `tests/plugins/metro-server-bundles.test.cjs` checks them against every name the app imports, against react-native-web's own markup and against the installed Reanimated `ScrollView`.
    - A package bump that can reach the server render (Reanimated, Gesture Handler, Worklets, React or react-native-web) needs the server HTML of the fixture export diffed against the base's with the same fixture data. Production React does not report attribute differences when it hydrates, so neither CI nor the browser check would see one. Reanimated 4.8.1 changed `Animated.ScrollView`'s element tree, and the stand-in followed it.
    - Module ids are counted per environment, so client module numbering no longer depends on the server bundles and both exports serve the same client.
    - Measured against the base `d3243ff`: `dist/server` went from 11,015,316 bytes (8,678,623 without its 2,336,693 bytes of fixture data) to 4,639,500, 360,500 under the budget, and `render.js` from 6,140,191 to 2,071,703. With the same fixture data, the server HTML of 19 checked pages (Home, a movie, a show and `/plus` among them) and the whole client tree are byte-identical to the base's.
  - Spike S2 still confirms the final figure on workerd.
  - **Rebuild (2026-12-22):** v1's adapters and the K1a packages (`jose` for the subscriber routes' token check and `@xmldom/xmldom` for the Nyaa feed, importable only from `src/server/catalog/subscribers/` and `src/server/sources/nyaa/`) add server code. Each rebuild stage that adds it reports the `dist/server` size change against these limits ("Rebuild on the original sources (2026-12-22)" below).

## Kit 3.2 (2026-12-22): Expo SDK 58.1.4 and the auto Sheet fix

- **Why:** two problems outside P6 blocked the P6 merge step (#1134). Expo published expo 58.1.4, expo-router 58.1.1 and expo-updates 58.0.24 on 2026-12-16 (19:38 to 19:40 UTC), so `yarn check:expo` failed on `redesign/v2` and in CI's required "Typecheck and tests" job. On web, an auto `Sheet` mounted during hydration never appeared at 600 px or wider.

### Kit 3.2: Expo SDK 58.1.4

- **Pins:** expo 58.1.4, expo-router 58.1.1 and expo-updates 58.0.24.
- **Resolutions:** expo-modules-core 58.2.3, `@expo/cli` 58.1.26, `@expo/metro-config` 58.0.28, babel-preset-expo 58.0.31 and `@expo/router-server` 58.0.28.
  - expo 58.1.4 raises its floors to `@expo/cli` ^58.1.26, `@expo/metro-config` ~58.0.28, babel-preset-expo ~58.0.31 and expo-modules-core ~58.2.3.
  - `@expo/cli` 58.1.26 pins `@expo/metro-config` 58.0.28 exactly and needs `@expo/router-server` ^58.0.28 and expo-server ^58.1.2.
  - A resolver over the registry metadata walked every package reachable from the root. Each Expo and React Native resolution is the highest published version that satisfies all of its declared ranges.
  - Nothing newer in SDK 58 had been published by 2026-12-22; expo 58.1.4 and expo-router 58.1.1 are the `latest` tags. SDK 59 is on the `next` tag (expo 59.0.5) and stays out.
- **Lockfile side effects:**
  - expo-server 58.1.2, which expo-router 58.1.1 and `@expo/cli` 58.1.26 require.
  - babel-preset-expo and `@expo/metro-config` parse React Native's Flow files with flow-parser 0.340.0 instead of hermes-parser. hermes-parser 0.36.1, hermes-estree 0.36.1 and babel-plugin-syntax-hermes-parser are gone.
  - expo-updates 58.0.24 pins `@react-native/asset-utils` 0.88.2. Of the three exact 0.88.1 pins Kit 3 listed, only expo-system-ui 58.0.7 and `@expo/prebuild-config` 58.0.21 (both `normalize-colors`) remain, and the existing resolution overrides them.
- **React Native stays 0.88.2**, which Expo still recommends. `expo.install.exclude` keeps its eight entries: with it emptied, the check flags exactly those eight. react-native-worklets 0.14.0 is now measured against 0.13.3 instead of 0.13.0.
- **Native:**
  - A clean `npx expo prebuild --platform android --clean --no-install` with JDK 17 changed nothing in `android/`.
  - On Android only version strings move, in the expo, expo-modules-core, expo-updates and expo-router `build.gradle` files. expo-modules-core 58.2.3 otherwise changes iOS sources and its prebuilt Android archives, which `buildFromSource` never uses.
  - `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a` with JDK 17 passed: 2.0.0 (116), and the DEX keeps the desugared `j$/nio/file/Path` classes.
  - `version` 2.0.0 and versionCode 116 stay. The deferred API 25 cold-launch check (now on the tester build) covers Kit 3.2.
- **Upstream changes worth knowing** (package diffs and changelogs):
  - expo-updates 58.0.24: `useUpdates()` no longer misses a state change that arrives between the first render and its listener.
  - expo-server 58.1.2: the Node adapter builds the request URL from the Host header and the path only, so an absolute-form request target no longer sets the origin. `expo serve` in `@expo/cli` 58.1.26 answers 400 to a malformed request path instead of failing.
  - expo-router 58.1.1: `Link` gains a default export, and the `_ctx-*` type declarations moved to root files.

### Kit 3.2: P8-a on expo-router 58.1.1

- **expo-router 58.1.1 did not touch P8-a's targets.**
  - `build/hooks/useLoaderData.js` (SHA-256 `fb9e87496b86a7250a828fa51b5cf5496d9dba2da3cddd0086fe0c2e041d2648`) and `build/loaders/resolveLoaderPath.js` (`607db5e43c241061353f8f09de660e5123468be68f7b3010408ba9527bce19ba`) are byte-identical to 58.1.0, with the digests Kit 3 recorded.
  - `build/loaders/utils.js`, `build/getRoutesCore.js`, `build/matchers.js` and `build/Route.js` are unchanged as well. 58.1.1 changes only `build/link/Link.js`, type declarations and the Android version.
- **Server side:** expo-server 58.1.2 changes only its Node HTTP adapter (`build/*/vendor/http.*`), and `@expo/router-server` 58.0.28 changes only a type declaration. The server still keys loader data by `resolveLoaderContextKey(route.page, params)`, the concrete group, so the patch is still needed.
- **P8's entry:** P8's patch applied to the 58.1.1 `resolveLoaderPath.js` gives its recorded `after` digest (`9e2ef2dc3c900ed0084304e7c03f8bde2ae4befdc5bdcd899a847df5b58ea3b0`). At the P8 merge step its single manifest entry moves `version` to `58.1.1` and keeps both digests. The postinstall guard rejects an entry that names 58.1.0.

### Kit 3.2: auto Sheet hydration fix

- **Defect (web):** found by the P6 merge step on `/settings/streaming` at 700 and 1280 px. Tapping Country showed only the scrim, with the panel transform at `matrix(1, 0, 0, 1, 0, 900)`. At 390 px the sheet worked.
  - `useWindowClass()` is null while a component hydrates, so the hydration render resolves `presentation: 'auto'` to the bottom sheet, and the next render resolves it to a dialog.
  - Reanimated 4.8 keeps the first render's animated style. An animated component's first render freezes `{...initial.value, ...initial.updater()}`, both from the first `useAnimatedStyle` call, so the panel mounted with the sheet's `translateY` of the viewport height.
  - On web, Reanimated writes only the keys an update contains. The dialog updater wrote only `opacity`, so the frozen transform stayed.
  - The opposite direction failed too. A `Sheet` first rendered as a dialog, for example after client navigation on a wide window, kept the dialog's frozen `opacity: 0` when the window narrowed before it opened, so the bottom sheet stayed invisible.
- **Fix (`src/core/ui/components/Sheet.tsx`):** both presentations write the same keys, `opacity` and a one-entry `translateY` transform. The dialog writes `translateY: 0` and the sheet writes `opacity: 1`. When the panel mounts, Reanimated runs the current updater, which overwrites every key the first render froze.
- **Tests:**
  - `src/core/ui/testing/reanimatedWeb.cjs` models the Reanimated web behaviour that matters here: the frozen first-render style, the current updater running on mount and on shared value writes, key-by-key merges, and React's own style winning only for a key whose React value changes.
  - `Sheet.test.cjs` hydrates an auto `Sheet` that is closed in the server render at 1280 x 900, opens it, and asserts an effective `translateY: 0` and `opacity: 1` while the frozen React style still carries `translateY: 900`.
  - A second test narrows a dialog-first `Sheet` to compact before opening it and asserts `opacity: 1`.
  - Both fail on the previous `Sheet`, with `translateY: 900` and `opacity: 0`.
- **Audit of `src/core/ui`:** the `Sheet` panel was the only animated style whose keys depended on a value that changes after hydration. The `Sheet` scrim, the `TopAppBar` surface, the `SnackbarHost` fade and the `Skeleton` pulse each animate only `opacity`. The window-class layout of `SnackbarHost`, `ScreenScaffold`, `Rail` and `PosterGrid` is plain React style, which React re-applies on every render.
- **Rule:** an animated style returns the same keys on every branch. A key that one branch animates gets a resting value in every other branch.

### Kit 3.2: correction

- The Kit 3.1 body-timer note above said that a 16 KiB body fits in the 5 s timer at 20 kbit/s. It does not: the cap needs about 27 kbit/s, and at 20 kbit/s about 12 KiB fits. The note is corrected in place.

## Rebuild on the original sources (2026-12-22)

This section records the owner's decisions of 2026-12-22 and the lead's amendments for rebuilding v2 on v1's original catalog sources. It wins over every earlier section of this file and over `docs/v2/SPEC.md`. Spec passages it changes link here, and any other spec sentence that disagrees with it is superseded.

### Owner decisions

- **Decision 0: the original sources.** v2 is rebuilt on v1's original catalog sources, through v1's own adapters: YTS movies (`movies-api.accel.li`), EZTV shows (`eztvx.to`) and Nyaa anime (`nyaa.si`, for entitled subscribers only). v2 keeps its design system, feature-sliced architecture, shell, library and sync, settings, monetization and platform work. v2's server serves every v1 API route with v1's exact contract, byte for byte.
- **Decision 1: the TMDB-only extras are dropped.** They are person pages and people search; TV search; the TMDB rails (Trending, Popular, In theaters, Streaming now, New episodes, On your services); search filters for year, language, streaming service, free or paid, and several genres at once; crew, collection, tagline, vote counts and TMDB recommendations on title pages; episode names, stills, ratings and overviews; show network, creator and next-episode details; TV runtime and genres in diary insights; and the "Open on TMDB" link. TMDB keeps exactly v1's two uses: show artwork and title lookup (find by IMDb id), and where-to-watch (title watch providers, provider regions and provider lists).
- **Decision 2: four v1 features come back.**
  - **v1's Home layout:** the rotating hero (v1's hero query, 10 titles), v1's shelves in v1's order (Just Added, the Latest episodes strip, Top 10 of All Time, 4K Ultra HD, Critically Acclaimed, Loved by Viewers), the 15 genre rails and the watchlist rail, in v2's design language. v2's eight-section Home limit goes.
  - **New-movie alerts:** v1's new-arrival and daily-pick notifications with v1's preferences (daily picks on or off and their time, preferred quality, quiet hours, rating and genre filters), on Android, in an open browser tab, and on desktop through the Electron main process.
  - **The Electron desktop app** (v1 `desktop/`).
  - **The `/guide` "How Yify works" page** (v1 `public/guide.html`).
- **Decision 3: search engines.** As in v1, movie pages are server-rendered with link-preview metadata, carry `noindex` and stay out of sitemaps. The sitemap lists static pages only, including `/guide`.
- **Decision 4: deployment.** Approved for later and done by the lead only: once the rebuilt v2 passes every check, the lead redeploys the unlisted preview and sends the Android tester build to the Firebase App Distribution group. Merging `redesign/v2` into `main`, the production alias switch and the GitHub Pages switch still need a new owner go-ahead. Agents never deploy.
- **Decision 5: subscriber verification.** The subscriber check compares the entitlement's `project_id` with `proj8b6ff243`, the form RevenueCat's API v2 returns, and matches the entitlement lookup key `remove_ads`; `src/server/catalog/subscribers/revenuecat.test.ts` is the contract test on a payload in RevenueCat's documented format. v1 compared `project_id` with `8b6ff243`, so this deliberately changes what v1's private routes (`/api/subscriber-catalog/*`, `/api/native-subscriber-catalog/*` and `/api/availability-alerts/status`) answer a paying subscriber: v1-baseline refuses with 403, and v2 answers as v1 does when its check holds. The goldens' RevenueCat stub uses the documented form; the 50 goldens in which RevenueCat reports the subscription keep v1's answer to that payload in a `v1` field beside the answer v2 gives, and every other golden is unchanged byte for byte. The request path still names the project as `8b6ff243`.
- **Decision 6: hero trailers play on tap (second round, 2026-12-22).** The restored hero rotates with v1's timings, stops under reduced motion and has a visible pause control. A trailer starts only when tapped, through v2's agreement panel; there is no ambient or hidden player (stage H).
- **Decision 7: Plus through web checkout everywhere (second round, 2026-12-22).** The website sells Plus through RevenueCat Web Billing, with Stripe processing payments, as v1's website does, and checkout needs a signed-in account. In the Android app and the desktop app the Plus button opens the website's `/plus` in the browser, where people sign in with the same account; the app then reads the account's entitlement, so a web purchase unlocks Plus there. The app never calls Google Play billing again. The `play_link` mode, its Google Play copy and the `play_store_open` event are gone, prices, products and offerings are unchanged, and there are no console changes. Previews and test builds never take real payments: checkout stays off outside the production host unless a Web Billing sandbox key (`rcb_sb_…`) is configured (stage M, #1167). A development build without `EXPO_PUBLIC_API_ORIGIN` in `.env.local` opens the production `https://yify.expo.app/plus`; `docs/development.md` says so.
- **Decision 8: desktop sign-in through the browser (third round, 2026-12-23).** The desktop app opens the system browser to sign in and then picks up the session, instead of hiding sign-in (stage D3). The lead's approach: Google's installed-app flow (RFC 8252) with PKCE and a 127.0.0.1 loopback redirect in the main process, and Firebase `signInWithCredential` in the renderer. Sign-in stays hidden on desktop until the owner's "Desktop app" OAuth client exists.
- **Scope.** Anything that restores v1 behaviour is in scope without asking. Any other change to what users see is not: a stage lists it as a follow-up instead.

### Deliberate deviations from v1

Everything else restores v1 behaviour. These differ from v1 on purpose:

- **Subscriber check (decision 5):** v1's private routes refused every paying subscriber because of the project id comparison; v2 grants access when RevenueCat's check holds. The 50 affected goldens keep v1's answer in a `v1` field.
- **Plus purchases (decision 7):** v1's Android app sold Plus through Google Play billing; v2 sends people to the website's checkout and only reads the entitlement.
- **Hero trailers (decision 6):** v1 played muted trailers in the hero automatically; v2 plays them on tap.
- **First-run welcome (R12):** v1's 18+ copy, with v2's analytics choice in the same sheet.
- **Movie pages (decision 3):** v1 served them with `robots: index,follow` and kept them out of the sitemap; v2 adds `noindex`.
- **Platform headers on the v1 routes:** the handlers' own headers are byte-identical to v1's; the CSP and Permissions-Policy headers from `config/webHeaders.cjs` come on top.
- **Desktop sign-in (decision 8):** v1's desktop app could not finish Google sign-in; v2 signs in through the system browser.

### Lead amendments

- **R1 TMDB key.** The server uses v1's existing public TMDB key: the `TMDB_FALLBACK_KEY` value in `git show v1-baseline:data/datasources/config/remoteConfigKeys.ts`. It is the key v1's web app uses and is already public in this repository. It lives as a constant only under `src/server/tmdb/` and never reaches a client bundle. There is no `TMDB_API_KEY` variable, no browser Remote Config, no client-supplied key and no owner action for a TMDB key. D4 ("no key is ever committed") is superseded for this one already-public key. The TMDB client keeps its credential-free cache keys, and fixture mode keeps working without the key.
- **R2 No separate TMDB-key stage.** S4 deletes the TMDB catalog code and points the remaining TMDB calls (find, title watch providers, provider regions, provider lists and availability) at R1's key. `/health` stops reporting a TMDB key source.
- **R3 No v2 account data.** None exists: the preview build had no Firebase configuration, and the live Firestore rules do not yet accept v2 sections. Nothing converts TMDB-keyed v2 data. S4 still adds the local catalog epoch and moves the synced sections to payload version 2, which clears local test data.
- **R4 Sync budgets.** When an encoded sync payload would exceed its budget, the encoder drops posters in a fixed order. The Firestore rules do not change. v1's watchlist document holds about 700 items at most, so a migrated v1 watchlist loses nothing.
- **R5 Home loading.** `/api/v2/home` serves v1's hero query and the first shelves. Each of the 15 genre rails loads lazily through its own `/api/v2/discover?genre=` request as it scrolls into view, as v1 loaded its shelves from the device. A cold Home never fans out to 21 upstream lists.
- **R6 Search.** Movies only, with v1's filters and IMDb-code lookup.
- **R7 Web alerts.** v1's web app showed new-movie notifications while a tab was open (`data/services/NewMoviesNotifierImpl.web.ts`), so the browser-tab alerts of decision 2 restore v1 behaviour.
- **R8 Stages and branches.** The stages land on `redesign/v2` one at a time, in the waves below. Branches are `v2/rb-<stage>-<slug>` with the stage id in lower case (`v2/rb-k1-server-packages` for K1a, `v2/rb-s0-record` for S0). Worktrees are sibling folders named `yify-v2-rb-<stage>`, and Yarn caches are `$HOME/.cache/yify-yarn/v2-rb-<stage>`.
- **R9 Kits.** Only the rebuild kit stages change `package.json` and `yarn.lock`: K1a and K2, then K3 in wave C and K4 in wave D. In wave D, K4 is also the only stage that changes `tools/eas-cli/` or `.github/dependabot.yml`.
- **R10 Notes for stage N.** Native alerts defer through a DATE trigger. Web alerts are suppressed while the tab is visible. Desktop reads a JSON file over IPC and polls hourly. The native background task builds its preferences repository on every call, never at module load.
- **R12 First-run welcome.** The 18+ welcome wraps the Android app as well as the web, as v1's privacy gate did, and it is the single first-run sheet: v1's 18+ copy, v2's analytics choice, the privacy policy and terms links and v1's "About Yify" link to the guide. Confirming it answers the consent prompt, so nobody sees two first-run prompts.

### Later lead calls (waves A to D)

- **R11 Browse defaults.** v1's `settings:browseDefaults` (default genre, quality, rating and sort) is back with v1's search filters, and the active filters stay visible on Search.
- **R13 Search start state.** v1's default browse list, with the browse defaults applied, replaces the TMDB "Trending this week" list.
- **R14 Notification keys.** Stage N keeps and migrates v1's notification keys (`settings:notifications`, `settings:notify`, `new-movies:*`, `notification-delivery:*`); migration phase A no longer deletes them.
- **R15 Store links.** The web footer's "Get the Android app" and the "Rate on Google Play" row are gone (K2), as Google Play publishing has ended.
- **R16 Platform headers.** On the v1 routes, the CSP and Permissions-Policy headers from `config/webHeaders.cjs` come on top of the handlers' byte-identical headers.
- **R17 Recordings.** `eztvx.to` and `nyaa.si` do not resolve from the build machine, so S1's EZTV and Nyaa recordings are synthetic, in the exact upstream formats; the YTS recordings are real. S9 checks live parity from the preview.
- **R19, R32 and R41 Offline emulators.** Boot with `-no-window -no-audio -no-boot-anim -feature -WiFiPacketStream -feature -Wifi -network-user-mode-options restrict=on -dns-server 127.0.0.1`. On API 37 images, after boot and before installing anything, also enable airplane mode and turn off Wi-Fi and mobile data, then confirm that `ping 8.8.8.8` fails in the guest.
- **R21 Server image filter.** The server's v1 adapters apply v1's full image filter; the client copy leaves out the two tokens that contain a word from architecture test 8's list.
- **R22 Play in-app updates.** P9's Google Play in-app update flow went with the publishing tooling in K2.
- **R23 Rating format.** The hero and the show header show the bare score ("8.1"), as v1 did; the movie page keeps "8.1/10".
- **R24 and R25 Home behaviour.** Every shelf skips titles already shown above it and fetches further pages when a rail runs thin. The hero reads the active slide's details for its trailer and uses its first screenshot as the backdrop. Just Added uses landscape cards with v1's New badge. The latest-episodes strip skips up to 12 empty EZTV pages and links to `/shows`.
- **R26 Show pages.** When episode pages fail, the show keeps its header and shows v1's "Episode releases unavailable". A show number the sources positively do not know answers 404; an upstream failure stays retryable.
- **R27 Fixture mode** supports a full click-through: Home's hero and rail items link to titles with fixtures, and a show's IMDb id has a find fixture.
- **R29 Alerts.** They are local notifications: Firebase Messaging auto-init is off, no push token is requested, only `POST_NOTIFICATIONS` is unblocked, and the channels are created at runtime. On desktop the renderer skips arrival notifications that the main process already sends.
- **R33 Tester APK signature.** The tester APK is signed with the debug key, so Android refuses to install it over v1 from Google Play. Testers uninstall v1 first, and local data they did not sync stays behind.
- **R34 Store leftovers.** Stage C removes the Google Play listing graphics and the Google Play paragraphs of the legal pages, keeping factual guidance for people who bought in Yify 1.8 and earlier.
- **R39 K3 decisions.** In-range vulnerable copies take main's fixed versions through the lockfile and only out-of-range copies get exact resolutions; the plist 3.x exception stands; debug-signed tester builds cannot verify their App Links.
- **R40 Version code.** Main moved to 1.8.35 (117) in #1166. v2 keeps 2.0.0 and takes version code 118 in K4, before any Android build leaves the machine.
- **R45 Notes for S9.** The preview's `/plus` shows "plans unavailable" unless its export has a Web Billing sandbox key. `check-live-web`'s show path may need a show the live feed lists. The API 25 cold-launch check runs on the tester build.
- **R47 Expo patch drift.** v2 adopts main's reviewed Expo doctor rule in K4: a patch-only recommendation change is reported, while unreviewed minor or major drift and unknown packages still fail.
- **R60 Readiness.** `check-legacy-contract`'s success cases use live catalog ids, so the readiness step replays the v1 goldens only; the hosted run against the preview is S9's.

### Open owner actions (2026-12-23)

- **Desktop OAuth client:** create an OAuth client of type "Desktop app" in the `yify-2da67` Google Cloud project. Its ID and secret reach the desktop build through `YIFY_DESKTOP_GOOGLE_CLIENT_ID` and `YIFY_DESKTOP_GOOGLE_CLIENT_SECRET` and are never committed. Until then desktop sign-in stays hidden (decision 8).
- **O-3, sign-in through the same-origin proxy:** the production site signs in through v1's `yify-2da67.firebaseapp.com` (lead decision at the production switch) until `https://yify.expo.app/__/auth/handler` is an authorized redirect URI of the Google OAuth web client used by Firebase Auth; then `yify.expo.app` goes back into `AUTH_PROXY_HOSTS` (`src/core/config/app.ts`). On the preview (O-3b), testers cannot sign in until Firebase Auth's authorized domains include `yify--v2.expo.app` and `https://yify--v2.expo.app/__/auth/handler` is an authorized redirect URI.
- **A subscribed test account,** to check Anime and the entitlement read end to end.
- **Stripe (O-14):** confirm the connected account can take payments before the production website is expected to sell Plus; previews and test builds sell only with a Web Billing sandbox key.
- **Keys for S9:** `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` for the tester APK and, if testers should try checkout, the Web Billing sandbox key (`rcb_sb_…`) for the preview export.
- **Go-aheads (decision 4):** given for the switch, which #1187 made on 2026-12-24 (Cutover X); GitHub Pages keeps its last version 1 deployment. Every later merge into `main` needs its own go-ahead.
- **Noted, not acted on:** Android 13 and later show alerts as blocked until the switch is turned on, as v1 did; Sentry loads on the idle web page before the 18+ confirmation; a translucent desktop header for vibrancy; registering `app_platform` as a GA4 custom dimension.

### Stages

Each stage merged into `redesign/v2` through its own pull request, in this order within a wave. K2 and D were planned for wave C and landed in wave B; S10 joined K3, and D2 and Q were added in wave C. In wave D, D3 landed before K4. The fix stage of 2026-12-24 followed S9 with two stages, W and T. T landed first, the cutover stage X prepared the switch to `main`, and W landed after X.

| Wave | Stage | Pull request | Scope |
| --- | --- | --- | --- |
| A | K1a | #1154 (`e70cee5`) | Kit: `jose` 6.2.18 and `@xmldom/xmldom` 0.9.12 as exact dependencies, importable only from `src/server/catalog/subscribers/` and `src/server/sources/nyaa/` |
| A | P9 merge | #1138 (`65d1fa5`) | The Android stream (P9) merges |
| A | S0 | #1155 (`b93103a`) | This record, with the matching amendments to `docs/v2/SPEC.md`, this file and `CLAUDE.md` |
| A | G | #1156 (`76c0218`) | The `/guide` page from v1 `public/guide.html`, listed in the static sitemap |
| A | S2 | #1157 (`a3e71b1`) | Source-neutral client, still on today's data: catalog image URLs, nullable vote counts, where-to-watch from the availability batch, the "Rating" sort label |
| A | S1 | #1158 (`0d20d2b`) | v1's server contract on v1's adapters: `/api/catalog/*`, `/api/subscriber-catalog/*`, `/api/native-subscriber-catalog/*` and `/api/availability-alerts/status`, byte for byte against recorded goldens |
| B | K2 | #1159 (`fbe56cf`) | Kit: `electron` 45.5.0 and `electron-builder` 26.18.0 as dev dependencies; `expo-notifications` 58.1.11, `expo-task-manager` 58.0.15 and `expo-background-task` 58.0.14, the versions v1 uses on `main`; the publishing tooling and the store links removed, as Google Play publishing has ended |
| B | S3 | #1160 (`359300a`) | v2 loaders on v1's adapters, built and tested but not wired |
| B | D | #1161 (`12aa2c6`) | The Electron desktop app (decision 2) |
| B | S4 | #1162 (`98e5192`) | The catalog switch: `/api/v2` on the S3 loaders; the TMDB catalog code and person pages deleted; the remaining TMDB calls on R1's key (R2); keys `movie:<YTS id>` and `tv:<IMDb number>`; payload version 2 and the local catalog epoch (R3); poster dropping (R4); movie pages server-rendered with `noindex`, and sitemaps of static pages only (decision 3) |
| B | S6 | #1163 (`d280613`) | The resolver, the legacy keys and `src/server/legacy/` removed |
| C | K3 | #1169 (`e4dc21e`) | Kit: Expo's SDK 58.1.5 patch set, which includes the three notification packages, main's December security floors, and S10's App Links and prebuild. The other wave C stages landed after it. |
| C | S8 | #1164 (`6a631d5`) | Anime for entitled accounts and the 18+ welcome on the web and Android (R12) |
| C | D2 | #1165 (`fc47380`) | Desktop follow-ups: the main-process notifier reads the app's own API, v1's window chrome (a hidden inset title bar with vibrancy on macOS, acrylic on Windows) with drag regions on the top bars, desktop telemetry tags, and the local API server `scripts/dev/serve-api.mjs` |
| C | M | #1167 (`a542a0a`) | Plus through web checkout everywhere (decision 7) |
| C | S7 | #1168 (`8f6bf5a`) | The movie page's "Available qualities" grid, v1's "Downloads aren't available" notice (also opened from season episode rows), the Shows page and v1's title-page copy |
| C | H | #1172 (`6d9d729`) | v1's Home layout (decision 2, R5) with the tap-to-play hero (decision 6) |
| C | N | #1173 (`1ad3592`) | New-movie alerts (decision 2, R7, R10) |
| C | Q | #1175 (`df8b026`) | Quality pass: browse and search load two pages of 50 per batch, one level-1 heading on the title error page, "Invalid title id", and fixture mode covering a full click-through (60 fixture files) |
| C | S10 | joined K3 | |
| D | D3 | #1176 (`302caee`) | Desktop sign-in through the system browser (decision 8) |
| D | K4 | #1177 (`836c8bc`) | Kit, the only wave D stage that changes packages: `react-native-purchases` removed with the Billing permission, version code 118, main's December versions of the shared non-Expo packages, main's locked EAS CLI, and main's reviewed Expo doctor rule, under which a patch-only Expo recommendation is reported rather than failed |
| D | L | #1178 (`04b7b4d`) | Library snapshots keep v1's facts (backdrop, rating and genres), for the landscape watchlist rail and the daily picks |
| D | P | #1179 (`d3243ff`) | v1 parity: the movie not-found copy, the Download pill, the show scan failure copy, hero details, alert analytics and the Settings bell glyph |
| D | B | #1180 (`ee6ccd5`) | Server bundle budget: no fixture data in production server bundles, client-only SDKs kept out of the server render, and `check:web` failing above 5,000,000 bytes on every branch (D10) |
| D | C | #1181 (`bbd1a84`) | Docs, the legal pages, the licenses page and the store leftovers, rewritten for the original sources (see "Rebuild C" below) |
| D | U | #1182 (`220291b`) | Kit and accessibility fixes, including the focus ring on media and one level-1 heading on error pages |
| D | Readiness | | Every gate, a fixture-mode click-through at 1280 and 390 px, the v1 goldens, the tester APK and offline API 37 and API 25 smoke runs, on the integrated branch |
| D | S9 | | Run by the lead: the preview redeploy, hosted parity and the App Distribution upload (decision 4) |
| Fix | T | #1183 | Clock-independent tests and pre-merge hygiene: tests on injected clocks, the `yarn test:future` sweep, no clock captured at module load, the availability check on the server clock, `check:expo`'s offline warning and this table (see "Rebuild T" below) |
| Cutover | X | #1184 | Main's workflows, records and deploy for v2: "Test locked EAS CLI" in CI, the production deploy from `main` through `deploy-hosting.yml` checked by `scripts/main-ci.mjs`, the Sentry upload and map removal, the private-route and preflight probes, and the docs as `main` will carry them (see "Cutover X" below) |
| Fix | W | #1186 | Web pages within the hosting platform's per-request CPU limit: static output with API routes, every page prerendered at export, title pages as client-rendered templates that replace a non-canonical URL in place, one HTML cache policy, the noindex preview as an export flavour, the request-header audit, and the live, hosted and local CPU checks (see "Fix W" below) |

### Rules for every rebuild stage

- Only the kits change `package.json` and `yarn.lock` (R9): K1a, K2, K3 and, in wave D, K4. Other stages stop and report a package need.
- Every stage may edit `src/core/**` directly; the stream-era rule on requests for frozen files no longer applies.
- No stage changes `firestore.rules` or `.github/workflows/` unless its scope says so. `redesign/v2`'s rules are live in production since 2026-12-23: a change stays additive over v1 (every v1 path byte-identical), extends `tests/firestore/rules.integration.cjs`, and the lead deploys it before a client depends on it.
- Port v1 code by reading it with `git show v1-baseline:<path>`. v1's server code on `main` is identical to the tag.
- Rebase onto the latest `origin/redesign/v2` before pushing.
- A stage that adds server code reports the `dist/server` size change of the production export. `check:web` fails above the 5,000,000-byte S1-4 budget (D10, resolved by rebuild B).
- Client code keeps architecture test 8's full string list. Only the server's v1 adapter folders are exempt, and the v2 API and screens use the word "releases".
- Agents never deploy (decision 4).

### Earlier notes this section changes

- **Charter overrides:** the release bullet keeps the version and runtime rules, its steps (d) to (f) are gone, and the bullet after it is removed. Google Play publishing has ended.
- **D4:** superseded for v1's already-public key by R1.
- **D10:** the size rule above applies to the rebuild's server code.

## Rebuild K3 (2026-12-23): notification packages, security floors, App Links and Expo 58.1.5

Lead decisions: K3 is wave C's kit. It changes `package.json` and `yarn.lock` and takes over S10. Expo published new SDK 58 patch releases on 22 December, after the `redesign/v2` base, so K3 also moves to Expo's current SDK 58 recommendations, and the other wave C stages land after K3.

### K3: notification packages

- **Pins:** expo-notifications 58.1.12, expo-task-manager 58.0.17 and expo-background-task 58.0.16, the versions in Expo 58.1.5's `bundledNativeModules.json`. K3 first moved them to Expo 58.1.4's recommendations (58.1.12, 58.0.16 and 58.0.15), and Expo 58.1.5 raised the two task packages again. The expo-task-manager resolution follows.
- **`expo.install.exclude` is back to its eight entries.** Against Expo 58.1.5's recommendations `yarn check:expo` passes online, and with the list emptied it flags exactly those eight. Dependabot's `expo-sdk` group already lists the three packages.
- **Android:** the three packages change version strings and compiled sources only. No manifest, plugin or resource output changes, so they leave `android/` untouched.

### K3: Expo SDK 58.1.5

- **Why:** Expo published expo 58.1.5 and seven package patches on 2026-12-22 (from 20:03 UTC), after the `redesign/v2` base `d280613`. `yarn check:expo`, which is also a step of CI's required "Typecheck and tests" job, failed on every branch.
- **Pins:** expo 58.1.5, expo-background-task 58.0.16, expo-linking 58.0.18, expo-router 58.1.2, expo-splash-screen 58.0.16, expo-sqlite 58.0.20, expo-task-manager 58.0.17 and expo-updates 58.0.25, the packages `expo install --check` named. expo-notifications stays at 58.1.12, which 58.1.5 still lists. expo 58.1.5 is the `latest` tag; SDK 59 is on `next` (59.0.7) and stays out.
- **Resolutions:** expo-modules-core 58.2.4, `@expo/cli` 58.1.27, `@expo/metro-config` 58.0.29, babel-preset-expo 58.0.32, expo-modules-autolinking 58.1.1, `@expo/config` 58.0.14, `@expo/config-plugins` 58.0.15, `@expo/local-build-cache-provider` 58.0.14, `@expo/inline-modules` 0.2.12, `@expo/prebuild-config` 58.0.22 and expo-task-manager 58.0.17.
  - expo 58.1.5 raises its floors to `@expo/cli` ^58.1.27, `@expo/config` ~58.0.14, `@expo/config-plugins` ~58.0.15, `@expo/local-build-cache-provider` ^58.0.14, `@expo/metro-config` ~58.0.29, babel-preset-expo ~58.0.32, expo-modules-autolinking ~58.1.1 and expo-modules-core ~58.2.4.
  - `@expo/cli` 58.1.27 pins `@expo/metro-config` 58.0.29 exactly and needs `@expo/inline-modules` ^0.2.12 and `@expo/prebuild-config` ^58.0.22. expo-background-task 58.0.16 needs expo-task-manager ~58.0.17.
  - As in Kit 3.2, a walk over the lockfile, the installed peer ranges and the registry metadata puts every Expo and React Native resolution at the highest published version that satisfies all of its declared ranges.
- **Lockfile side effects:**
  - `@expo/plist` 0.10.3, whose only change is a typed-array slice in its builder.
  - `@expo/prebuild-config` 58.0.22 asks for `@react-native/normalize-colors` 0.88.2, so the existing resolution now forces only expo-system-ui 58.0.7 and react-native-web.
  - `@expo/metro-config` no longer depends on `@jridgewell/gen-mapping` directly.
  - Every changed entry carries the registry's integrity and tarball. With the integrity file removed, a frozen install re-resolves to the same lockfile.
- **`expo.install.exclude` keeps its eight entries.** Online, `yarn check:expo` passes, and with the list emptied it flags exactly those eight.
- **P8-a on expo-router 58.1.2,** reviewed against the published 58.1.1 and 58.1.2 tarballs after checking their registry integrity:
  - `build/loaders/resolveLoaderPath.js` is byte-identical to 58.1.1 (`607db5e4…`), and the patch gives its recorded `after` digest (`9e2ef2dc…`). The manifest entry moves to 58.1.2 and keeps both digests.
  - `build/hooks/useLoaderData.js`, `build/loaders/utils.js`, `build/matchers.js` and `build/Route.js` are unchanged. `build/getRoutesCore.js` and `build/getLinkingConfig.js` only move the `+native-intent` file pattern into a shared constant, and `stripBaseUrl` now matches the base URL at a path boundary.
  - expo-server 58.1.2 and `@expo/router-server` 58.0.28 do not move, so the server still keys loader data by the concrete group and the patch is still needed.
  - With its browser checks, `check:web` hydrates the movie, show and season pages at 1280 and 390 px without a loader request.
  - The Reanimated 4.8.0 guard and the tooling patches (react-native-worklets and ts-api-utils) are untouched, and React Native stays 0.88.2.
- **Upstream changes worth knowing** (package diffs and changelogs):
  - expo-background-task 58.0.16 adds consumer ProGuard rules that keep WorkManager's Room database and input merger constructors. That fixes a launch crash and failed background tasks in R8 release builds.
  - expo-task-manager 58.0.17 stops `TaskBroadcastReceiver` from crashing on a binder failure while it schedules jobs, and merges a task's data into its newest job once 20 of its jobs are pending.
  - expo-modules-core 58.2.4 fixes an `installOnUIRuntime` deadlock on the main thread, and an error when a function returns a shared object whose JavaScript object was collected.
  - expo-router 58.1.2 applies Screen and composition options through a hook that also runs inside a hidden Activity.
  - babel-preset-expo 58.0.32 handles loader export specifiers and keeps the declarations a loader uses in loader bundles. `@expo/metro-config` 58.0.29 hands Babel's source map straight to the minifier.
  - expo-linking 58.0.18 stops encoding query values twice in `createURL()` on the web; the app does not call it. expo-modules-autolinking 58.1.1 and expo-sqlite 58.0.20 change iOS only, and expo-splash-screen and expo-updates only move dependencies.
- **Native:** no config plugin, template file or Android manifest source changes, and every Android `build.gradle` change is a version string. `yarn prebuild` under JDK 17 leaves `android/` untouched. The version stays 2.0.0 with version code 116: v2 is unreleased and no repository check asks for a bump.
- **Size:** `dist/server` without fixture data measured 8,073,678 and 8,073,715 bytes in two exports of the same tree, 839 to 876 more than S6's 8,072,839. Exports of one tree differ by a few dozen bytes, because module order and Sentry's debug ids change from build to build.
- **Web budget check:** `scripts/check-web-budget.mjs` now reads every budget page before it measures. Under heavy load its synchronous Brotli step outlasted the export server's five-second keep-alive timeout, and the next fetch reused the closed connection and failed with `ECONNRESET` ("fetch failed"). What it measures and the budgets do not change.

### K3: security floors

Main's 16 December floors now cover the copies K2 listed. Each was inside a current GitHub advisory:

| Copy | Advisories | Now |
| --- | --- | --- |
| minimatch 11.0.9 (the `@expo/fingerprint` and typescript-estree overrides) | GHSA-3924-r96c-gp9w | 11.0.13 through both overrides |
| semver 7.8.5 and 6.3.1 | GHSA-rfgr-cjwv-66j6 | 7.8.6, 6.3.2 and 5.7.3 |
| ws 7.5.13 and 8.22.0 | GHSA-37g9-w4hg-h9qr | 7.5.15 and 8.23.2 |
| cross-spawn 7.0.6 | GHSA-w3gc-668g-rf8f, GHSA-m6qr-m48x-3xhh, GHSA-ghv9-86vm-4v8m | 7.1.2 |
| node-forge 1.4.3 | GHSA-w73w-hhm4-q25p | 1.4.5 |
| terser 5.51.2 | GHSA-6jpm-p5cq-9q44 | 5.51.4 |
| websocket-driver 0.7.5 | eight advisories, all fixed in 0.8.3 | 0.8.3, with websocket-extensions 0.3.0 |

- **Inside the declared ranges, as on main:** every copy except minimatch moves inside its consumers' declared ranges, through main's own lock entries, byte for byte. Yarn 1 resolutions match package paths, not version lines. One resolution would push semver's 5 and 6 consumers, or ws's 7 consumers, onto a single major, so these copies carry no resolution.
- **The record:** `scripts/security-overrides.json` lists the advisories with their GitHub vulnerable ranges. It also lists each security override with the advisories it answers and the consumers it forces outside their declared ranges, and the unaffected exceptions.
- **`yarn check:pins`** fails when a recorded override differs from `package.json`, or when a resolution of an advised package is not recorded.
- **`tests/scripts/security-overrides.test.mjs`** fails when:
  - a locked version falls inside a recorded advisory range (against the pre-K3 lockfile it reports exactly the nine copies above);
  - the installed tree forces a consumer the record does not list;
  - a forced consumer has no runtime check.

| Override | Forced consumer (declared range) | Runtime check |
| --- | --- | --- |
| `@grpc/grpc-js` 1.14.7 | `@firebase/firestore` 4.20.0 (`~1.9.0`) | Firestore's Node client opens a Listen stream against a loopback gRPC server. The app itself reaches Firestore over REST. |
| `**/@expo/fingerprint/minimatch` 11.0.13 | `@expo/fingerprint` 0.22.0 (`^10.2.6`) | the default ignore paths, negation and directory pruning |
| `**/@typescript-eslint/typescript-estree/minimatch` 11.0.13 | typescript-estree 8.72.1 (`^10.2.2`) | default-project matching in the tooling copy, which ESLint loads. The root copy cannot load under TypeScript 7. |
| `**/app-builder-lib/minimatch` 11.0.13 | `app-builder-lib` 26.18.0 (`^10.2.5`) | the `files` patterns of `electron-builder.cjs` |
| `**/app-builder-lib/@electron/asar` 4.3.4 | `app-builder-lib` (`3.4.1`) | packing an app with a symlink, then the entry-file check |
| `**/app-builder-lib/@electron/universal` 3.0.6 | `app-builder-lib` (`2.0.3`) | unreachable: no universal macOS target |
| `**/app-builder-lib/tar` 8.1.9 | `app-builder-lib` (`^7.5.7`) | toolset archive extraction |
| `**/app-builder-lib/semver` 7.8.6 | `app-builder-lib` (`~7.7.3`) | version normalisation, dependency ranges and the installed Electron version |
| `**/@electron/rebuild/node-gyp` 13.2.0 | `@electron/rebuild` 4.2.1 (`^12.2.0`) | the worker's node-gyp API. Unreachable from builds, because `beforeBuild` returns false. |
| `**/@sentry/bundler-plugins/glob` 14.0.6 | `@sentry/bundler-plugins` 10.78.0 (`^13.0.6`) | source-map globbing with relative and absolute ignores. The Babel plugin entry, the only one the app loads, never loads glob. |

- **To change an override or answer a new advisory:**
  1. Add the advisory with its GitHub ranges to the record.
  2. Update the override and its forced consumers.
  3. Give each newly forced consumer a runtime check.
- **Exceptions and notes:**
  - GHSA-rwwr-mcmf-whxp lists plist below 5.0.1, but its flaw is in the binary parser. The plist 3.1.0 and 3.1.1 copies are XML-only, and a test checks that.
  - GitHub narrowed GHSA-c6wh-w8c3-cv3g on 21 December, so glob 7 under `@electron/asar` 3.4.1 is no longer listed. The asar override stays, as on main.
  - With asar 4, Electron Builder reports a missing entry file as "is corrupted" instead of "does not exist". The build still stops.
- **Full-lockfile scan:** every locked version was checked against the GitHub advisory database. The only match left is plist.

### K3: App Links

- **Paths:** the verified filter keeps `/title`, `/search`, `/plus`, `/movie` and `/show`, and drops `/person`. v1 declared only `/movie` and `/show`, whose prefixes also match `/movies` and `/shows`.
- **Asset links:** `public/.well-known/assetlinks.json` is unchanged from v1. A test pins it to the application id and v1's two SHA-256 fingerprints.
- **Prebuild:** `yarn prebuild` under JDK 17 removes exactly one `data` element from `android/app/src/main/AndroidManifest.xml`. The version stays 2.0.0 with version code 116.
- **Tester builds and App Links:** `assetlinks.json` lists only v1's two fingerprints, and the debug certificate is neither of them. A debug-signed build therefore never verifies its App Links, even online. Android treats them as unverified links, which a user can turn on in the app's settings.

### K3: release build and offline emulator

These ran on K3's final tree: Expo 58.1.5, the security floors and the App Links.

- **Release APK:** after a fresh `yarn prebuild`, `./gradlew assembleRelease` ran with JDK 17, no `keystore.properties` and `SENTRY_DISABLE_AUTO_UPLOAD=true`, so the debug key signed it and nothing was uploaded. Without that variable the build stops at the source-map upload task for want of a Sentry auth token.
  - Certificate SHA-1 `5e8f16062ea3cd2c4a0d547876baa6f38cabf625` (SHA-256 `fac61745…033b9c`), APK Signature Scheme v2.
  - 118,625,451 bytes, all four ABIs, 2.0.0 (116), target SDK 36.
  - `aapt2 dump xmltree` of the packaged manifest shows `/title`, `/search`, `/plus`, `/movie` and `/show` in MainActivity's verified filter, and no `/person` anywhere.
- **Offline emulator (`Yify_V2_INT_API37`, API 37),** booted with `-read-only -no-window -no-audio -no-boot-anim -feature -WiFiPacketStream -feature -Wifi -network-user-mode-options restrict=on -dns-server 127.0.0.1`, so every name lookup in the guest fails:
  - With its data cleared, the app cold-starts in 549 ms. MainActivity holds the focused window, logcat has no `FATAL EXCEPTION`, the crash buffer is empty, and Home shows its offline state.
  - Package queries resolve the five prefixes, `/movies` and `/shows` to the app, and `/person`, `/library` and `/guide` to nothing. An explicit `/search` link opens Search.
  - `pm get-app-links` declares `yify.expo.app` with state 1024, because verification needs the network.
  - At cold start Firebase Messaging asks for a registration token and fails offline. Stage N turns its auto-init off.

## Rebuild K4 (2026-12-23): packages, version code 118, the locked EAS CLI and the Expo patch rule

Lead decisions: K4 is wave D's kit and the only wave D stage that changes `package.json`, `yarn.lock`, `tools/eas-cli/` and `.github/dependabot.yml`. v2 ships as 2.0.0 with version code 118. `react-native-purchases` goes. The packages v2 shares with `main` take main's 22 December versions. `scripts/eas.sh` runs the EAS CLI locked in `tools/eas-cli`. `yarn check:expo` reports a patch-only change in Expo's recommendations and fails on any other drift.

### K4: packages

| Package | From | To | Review |
| --- | --- | --- | --- |
| react-native-reanimated | 4.8.0 | 4.8.1 | The lifecycle patch is rebased (below). Its compatibility table supports React Native 0.87 to 0.89 with Worklets 0.14. |
| react-native-gesture-handler | 3.5.0 | 3.5.1 | Touches no guarded file. Its peers accept any React and React Native. |
| react-native-google-mobile-ads | 17.4.0 | 17.6.1 | Android SDK 25.5.0 and UMP 4.0.0 stay. Only the unused next-generation SDK (1.5.0 to 1.7.0) and the iOS SDK (13.10.0 to 13.13.0) move. |
| `@sentry/react-native` | 8.36.0 | 8.40.1 | JavaScript SDK 10.78.2 and Android Gradle plugin 6.29.0, whose auto-installation stays off. |
| `@sentry/browser` | 10.78.0 | 10.78.2 | The JavaScript SDK that Sentry React Native 8.40.1 pins, so the web keeps a single `@sentry/core`. |
| jose | 6.2.18 | 6.3.1 | No dependencies. The Firebase token verifier and its tests are unchanged. |
| `@revenuecat/purchases-js` | 1.78.0 | 1.84.1 | Additive type changes. Web checkout's calls keep their types. |
| electron | 45.5.0 | 45.8.2 | Same dependencies. An unsigned `electron-builder --mac --dir` build succeeds (below). |
| typescript and the tooling `typescript7` alias | 7.0.2 | 7.1.2 | |
| `@babel/core` | 8.1.3 | 8.1.9 | Its transforms and presets move with it: dynamic-import, modules-commonjs and preset-react to 8.1.5, preset-typescript to 8.1.8. |
| eslint, eslint-import-resolver-typescript, `@types/react` | 10.15.0, 4.4.5, 19.3.0 | 10.17.0, 4.4.6, 19.3.4 | |
| expo-server | through expo-router | 58.1.2 | Now an exact dependency, because `scripts/dev/serve-api.mjs` loads `expo-server/adapter/http`. A test checks that the root and expo-router resolve the same copy at the pinned version. Dependabot's `expo-sdk` group lists it. |
| react-native-purchases | 11.0.4 | removed | Below. |

- **Lockfile:** every changed entry is byte-identical to main's entry for the same version, and no package gains a second copy. The install applies and verifies the two Expo native patches and the three tooling patches.
- **Not moved:**
  - react-native-worklets stays 0.14.0. Main moved it to 0.14.2 in its earlier December integration, not the 22 December one. Reanimated 4.8.1 accepts any 0.14 release, and the tooling patch is hash-checked against 0.14.0.
  - regexpu-core 6.5.4 and `@babel/helper-create-regexp-features-plugin` 7.29.14 keep main's pins. regexpu-core 6.6.0 needs regjsparser 1.x, a new major of the pinned 0.14.1.

### K4: Reanimated 4.8.1 lifecycle patch

- Reviewed against the published 4.8.0 and 4.8.1 tarballs after checking their registry integrity.
- 4.8.1 applies an event's non-layout operations at once and defers its layout work to the next draw pass or frame. The new `DrawPassObserver` calls `performDeferredLayoutOperations`, and NativeProxy's new `flushDeferredOperations` applies the deferred updates. NodesManager still keeps its callbacks and events after native teardown, so the patch is still needed.
- 4.8.1's `NodesManager.kt` is `de8e3dcb…` (4.8.0's was `dbb35ac7…`). Main's rebased patch applies to it and gives `9e6c32e0…`, and the manifest records both. Patched 4.8.0 and patched 4.8.1 differ exactly by the upstream change, and the new `deferLayoutOperations` and `performDeferredLayoutOperations` entry points take the same lifecycle gate.
- The lifecycle fixture takes main's 4.8.1 templates. `node scripts/check-reanimated-lifecycle.mjs` passes its 23 installed cases and 10 upstream controls.

### K4: react-native-purchases removed

- Plus goes through web checkout on every platform, so nothing imported the native SDK.
- Removed with it: the Metro mapping that kept `@revenuecat/purchases-js-hybrid-mappings` out of Android bundles and its tests, the architecture test's allowance, the Dependabot group entry, the `billing_unavailable` operation outcome, and `getAppInstanceId` with `analyticsInstanceId`.
- `docs/v2/SPEC.md` still describes the native SDK, the billing outcome and `getAppInstanceId`. Stage C's rewrite covers them.

### K4: Expo's recommendations and the patch rule

- `yarn check:expo` runs `scripts/check-expo-doctor.mjs`, a port of main's reviewed check without expo-doctor, which v2 removed (I-43). It runs `expo install --check --json` online with the offline and skip variables removed.
- `scripts/expo-dependency-policy.json` replaces `expo.install.exclude`. It pins expo and the eight deviations (`@sentry/react-native`, react, react-dom, react-native-gesture-handler, react-native-reanimated, react-native-worklets, `@babel/core` and typescript) to their installed versions, with Expo's recommendation when they were reviewed and the reason. The script refuses to run while `expo.install.exclude` is set.
- **Reported, and the check passes:** a patch-only change in Expo's recommendation for a package at Expo's bundled version, for expo itself and for a reviewed deviation. Main fails on the last; v2 reports it, because the exclude list used to skip those packages entirely.
- **Fails:** a minor or major move, a prerelease, an unknown package, an installed version that differs from `package.json` or from the policy, and a policy for another SDK.
- Online against Expo 58.1.5 the check passes with the eight reviewed deviations. Expo 58.1.5 is still the `latest` tag, so there is no newer SDK 58 patch to align with.

### K4: the locked EAS CLI

- `scripts/eas.sh` runs `tools/eas-cli/node_modules/.bin/eas`, as main does, and falls back to an `eas` on `PATH` only without the locked CLI. With neither, it stops before the token lookup and the privacy and OTA checks. It used to run `npx --yes eas-cli@27.11.0`.
- `tools/eas-cli` is main's: eas-cli 28.5.0 with its own `yarn.lock`, 19 exact security resolutions and the tests for the consumers they force. It sits outside the Yarn workspaces. Install it with `yarn --cwd tools/eas-cli install --frozen-lockfile` and run its 32 tests, which also validate v2's `eas.json`, with `yarn --cwd tools/eas-cli test`. Dependabot has main's monthly entry for the directory.
- **The record:** the `easCli` section of `scripts/security-overrides.json` lists each resolution with the advisories it answers and every consumer it forces outside its declared range, each naming its `tools/eas-cli` test.
  - `yarn check:pins` checks the manifest's exact pins and that its resolutions match the record.
  - `tests/scripts/security-overrides.test.mjs` checks that each cited advisory leaves its override version, that each named test exists and that no version in `tools/eas-cli/yarn.lock` falls in a recorded advisory range.
  - `tools/eas-cli/overrides.test.mjs` walks the installed tree and fails on a forced consumer the record does not list.
- CI does not run the `tools/eas-cli` tests yet, because no rebuild stage changes `.github/workflows/`.

| Resolution | Advisories it answers | Forced consumers |
| --- | --- | --- |
| protobufjs 8.8.1 | GHSA-85hq-9rm8-3w8q, GHSA-f38q-mgvj-vph7, GHSA-j3f2-48v5-ccww, GHSA-vr58-973w-rrxh, GHSA-wcpc-wj8m-hjx6 | centrifuge 5.7.1, whose JSON client never loads it |
| uuid 14.0.3 | GHSA-w5hq-g745-h8pq | `@expo/bunyan` 4.0.1, `@expo/rudder-sdk-node` 1.1.1, `@expo/steps` 28.5.0, eas-cli 28.5.0, xcode 3.0.1 |
| tar 8.1.9 | the 23 tar advisories the root record already lists | eas-cli 28.5.0 |
| ws 8.23.2 | GHSA-37g9-w4hg-h9qr | eas-cli 28.5.0 |
| node-forge 1.4.5 | GHSA-w73w-hhm4-q25p | eas-cli 28.5.0 |
| diff 9.0.0 | GHSA-73rr-hh4g-fpgx | eas-cli 28.5.0, ts-node 10.9.2 |
| ts-deepmerge 8.0.0 | GHSA-87mf-gv2c-c62c | eas-cli 28.5.0 |
| `**/@expo/config-plugins/glob`, `**/@expo/config/glob` and `**/sucrase/glob` 14.0.6 | GHSA-3g3m-2fjr-6pw4, GHSA-5j98-mcp5-4vw2 | `@expo/config-plugins` 10.1.2, 55.0.7 and 55.0.12, `@expo/config` 11.0.13 and 55.0.10, sucrase 3.35.0 |
| `**/@oclif/core/minimatch` 11.0.13 | GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249 | `@oclif/core` 4.14.0 |
| `**/@expo/eas-json/semver` and `**/eas-cli/semver` 7.8.6 | GHSA-rfgr-cjwv-66j6 | `@expo/eas-json` 28.5.0, eas-cli 28.5.0 |
| joi 18.3.2, nanoid 6.0.2 and `**/mv/rimraf/glob` 15.0.5 | none recorded | joi: `@expo/eas-build-job`, `@expo/eas-json`, `@expo/steps` and eas-cli 28.5.0; nanoid: eas-cli 28.5.0; glob: rimraf 2.4.5 |
| yaml 2.9.1, ajv 8.20.0 and `eas-cli/minimatch` 5.1.9 | none recorded | none |

### K4: advisory rescan

- Both lockfiles were checked against the GitHub advisory database, counting unwithdrawn advisories only: 1,243 locked versions of 1,049 packages in `yarn.lock`, and 449 of 388 in `tools/eas-cli/yarn.lock`.
- The only matches are plist 3.1.0 and 3.1.1 in GHSA-rwwr-mcmf-whxp, the recorded XML-only exception. `tools/eas-cli` locks 3.1.1.
- New in the record: GHSA-c859-jr93-m5j4 (minimatch, published 1 December), which the root minimatch overrides' 11.0.13 already leaves, and the advisories the EAS CLI resolutions answer.

### K4: the subscriber authorizer's clock

- The default authorizer captured `Date.now` when its module loaded, before a test could replace it, so the anime and subscriber routes kept checking tokens and subscription periods against the real clock. The anime test that runs both default routes signed a token valid until 2026-12-23 12:00 UTC, a day after its fixed time. From that moment the v2 route answered 401, and `yarn test` failed on every branch based on Q.
- D3 (#1176) re-signed that token so that it is valid by both clocks. The test's subscription still ends on 2027-01-20 12:00 UTC by the real clock, so without this fix `yarn test` fails again from then on: with the clock moved to 12:01 UTC that day, the test fails on redesign/v2 as D3 left it and passes with this fix.
- The default authorizer now reads `Date.now` at each request, which changes nothing in production. A new authorizer test fails without the change.

### K4: release build, offline emulators and desktop

- **Prebuild:** `yarn prebuild` under JDK 17 changes two lines of `android/`: the version code and the Sentry Android Gradle plugin, now 6.29.0.
- **Release APK:** `./gradlew assembleRelease` ran under JDK 17 with no `keystore.properties` and `SENTRY_DISABLE_AUTO_UPLOAD=true`, so the debug key signed it and nothing was uploaded.
  - 118,085,088 bytes, all four ABIs, 2.0.0 (118), target SDK 36.
  - Certificate SHA-1 `5e8f16062ea3cd2c4a0d547876baa6f38cabf625`, APK Signature Scheme v2.
- **Merged manifest:** compared element by element with the base build's, it differs only in the version code and in what react-native-purchases brought: `com.android.vending.BILLING`, the two billing service queries, Google Play Billing's `ProxyBillingActivity`, `ProxyBillingActivityV2` and version metadata, and RevenueCat's Amazon receiver, `ProxyAmazonBillingActivity`, `SimulatedStoreErrorDialogActivity` and startup initializer. The App Links and N's alerts are unchanged.
- **Offline emulators,** booted with `-read-only -no-window -no-audio -no-boot-anim -no-snapshot-save -feature -WiFiPacketStream -feature -Wifi -network-user-mode-options restrict=on -dns-server 127.0.0.1`, with Wi-Fi and mobile data off and airplane mode on. `ping 8.8.8.8` fails with "Network is unreachable" on both.
  - `Yify_V2_INT_API37`: with its data cleared the app cold-starts in 629 ms. MainActivity holds the focused window, logcat has no `FATAL EXCEPTION`, the crash buffer is empty, and the 18+ welcome shows over Home.
  - `Yify_V2_INT_API25`: API 25 has no `cmd connectivity airplane-mode`, so the setting was written directly. The app cold-starts in 769 ms with the same results. After the welcome is confirmed and the tabs are switched, Home shows its offline state and nothing crashes.
- **Desktop:** `electron-builder --mac --dir --arm64` with `CSC_IDENTITY_AUTO_DISCOVERY=false` ran offline from the cached Electron 45.8.2 archive, whose SHA-256 matches electron's `checksums.json`. It builds an unsigned `Yify.app` (`io.github.kunal26das.yify.desktop` 2.0.0 on Electron Framework 45.8.2) with the web export in its resources. The app was not launched.
- **Size:** `dist/server` without fixture data measured 8,756,084 and 8,756,163 bytes in two exports, 29,330 to 29,409 more than Q's 8,726,754. K4 adds no server code; the growth comes from the package moves, and `@revenuecat/purchases-js`'s ES build, which the server render bundle carries, alone grew by 19,099 bytes.
- **Again after rebasing onto D3 (#1176):**
  - `yarn prebuild` under JDK 17 leaves `android/` unchanged.
  - The release APK, built the same way with `EXPO_PUBLIC_ADMOB_MODE=test`, is 118,092,224 bytes: 2.0.0 (118), the same certificate, and no BILLING permission in its merged manifest.
  - On the same offline emulators it cold-starts with MainActivity focused, no `FATAL EXCEPTION` and an empty crash buffer, before and after the welcome is confirmed and the tabs are switched: 433 ms on API 37, and 1,197 ms on API 25 while the host was heavily loaded.
  - `electron-builder --mac --dir --arm64` builds the same unsigned app on Electron Framework 45.8.2.
  - `dist/server` without fixture data is 8,762,369 bytes.

### Earlier notes this section changes

- **R9 and the rules for every rebuild stage:** K4 also changes `package.json`, `yarn.lock`, `tools/eas-cli/` and `.github/dependabot.yml`.
- **I-43:** `yarn check:expo` runs the reviewed policy check, not `expo install --check` with `expo.install.exclude`.
- **K3:** the version code is now 118.

## Rebuild C (2026-12-23): docs, legal pages and static pages for the original sources

Wave D's stage C. It replaces the pre-rebuild Stream C pull request #1130, porting only what is still true.

- **Legal pages:** `public/privacy.html`, `terms.html`, `support.html` and `delete-account.html`, each with its byte-identical `/<name>/index.html` twin, describe v2's real data flows, derived from the code. The privacy policy names YTS, EZTV and Nyaa, reached only through Yify's own API, and keeps an accurate section for installed Yify 1.8 and earlier with factual guidance for people who bought there; the other Google Play paragraphs are gone. `tests/scripts/legal-pages.test.cjs` checks the twins, the structure, the links, the contact details and each page's facts against the code.
- **Audience:** adults, 18 and over, matching the first-run welcome (R12). The pages no longer say the service is "not directed to children under 13".
- **Desktop:** in scope on every page; its alert settings and caches are named in the privacy policy and the deletion page.
- **`LEGAL_PAGES`** stays `privacy.html` and `privacy/index.html`: the privacy policy must name the sources to describe its data flows. The other public pages stay free of architecture test 8's list.
- **Theme colour:** each static page carries two `theme-color` metas, light and dark, which `yarn brand:stamp` sets from the brand's surface colours.
- **Brand link:** the header link's accessible name is the visible app name; its icon has empty alt text.
- **Lights Down:** `public/legal.css` uses only `brand.css` variables and the Archivo faces; the guide shares it.
- **Licenses:** `public/licenses.html` is generated by `node scripts/licenses/build-licenses.mjs` from the installed production dependency tree plus Electron, and About links to it (`LICENSES_URL`). `tests/scripts/licenses.test.mjs` fails while it is stale.
- **Web export check:** `check:web` reads every public page with its own title and canonical, and its browser pass renders the guide, the legal pages and the licenses page at 1280 and 390 px.
- **Store leftovers:** `store-artifacts/v2/feature-graphic.png` and `icon-512.png` are gone; the PWA icons live in `public/icons/`. There was no `store-listing/` folder on this branch.
- **Web-first wording:** `tests/web/webFirst.test.cjs` keeps store and device claims out of the web metadata, the manifest and the structured data.
- **Docs:** `docs/telemetry.md` and `docs/monetization.md` (new), `docs/privacy-requests.md` and `scripts/privacy/*` describe the v2 schema and flows; `docs/privacy-processing-register.md`, `docs/development.md`, `docs/releases.md`, `docs/streaming-services.md`, `docs/journal.md`, the README and `CLAUDE.md` describe v2 on the original sources.
- **Spec:** `docs/v2/SPEC.md` follows the rebuild and decision 7 throughout: Plus through web checkout in C1 and B4.11 and B4.12, the 27-event catalog with stage P's five events, the current `app.config.js`, `eas.json`, headers, redirects, query keys and Plus machine, the C3.8 checklist, Part O and Part R, release steps (d) to (f) replaced by the tester build, Part Q, desktop sign-in through the browser (A6.1, D3), the package changes of kit K4 (the doctor policy, the removed `react-native-purchases`, `billing_unavailable` and `getAppInstanceId`, version code 118), and rebuild notes on the F0 inventories, the P streams and Appendices D and T. Withdrawn behaviour is rewritten to current behaviour, with the earlier text kept as a short history line.

### Notes for later stages

- **Licenses:** stage C generated `public/licenses.html` from K4's dependency tree. Run `node scripts/licenses/build-licenses.mjs` after any later dependency change, or `yarn test` fails on the stale page.
- **Icon mirror:** `yarn check:release --icons` compares the 12 remaining approved icon files; the integrator's mirror drops the two store graphics.
- **`check-live-web`:** `LIVE_LEGAL_FILES` does not list `licenses.html` until a deployment carries it.

## Rebuild T (2026-12-24): clock-independent tests and pre-merge hygiene

The fix stage's stage T. Nothing users see changes.

### T: the date-bound tests

- The library tests fix their clock at 1,800,000,000,000 ms (2027-01-15 08:00 UTC). The diary store checked watch dates on that clock, but the public `logWatch`, the mark-watched action, the date picker, the diary sheet, the insights card and `useDiaryInsights` read the wall clock through `localToday()`, `isWatchDate()` and `new Date()`. From 2027-01-16 a test's "today" would have been a future date to the store. They now read `src/features/library/stores/clock.ts`, the clock the tests replace.
- `usePlus` judged the Plus status with `Date.now()`, while the Plus controller runs on its injected `now`. The hydration test's cached entitlement expires on 2027-01-22 10:00 UTC, so from then on it would have read as expired. The controller now offers `statusOf(state)` on its own clock, and `usePlus` selects through it. In production both are the wall clock.
- With the clock shifted 30 days, 400 days or 5 years ahead, `redesign/v2` at `220291b` failed five tests: three library tests and the two Plus hydration tests. All pass after the fixes, and a new `usePlus` test fails without them.

### T: `yarn test:future`

- `tests/setup/clockShift.mjs`, which the test preload imports first, replaces the global `Date` when `YIFY_TEST_CLOCK_SHIFT` is set to whole hours, days or calendar years (`12h`, `30d`, `5y`, `-30d`). Only the present moves: `Date.now()`, `new Date()` and `Date()`. Explicit dates, `Date.UTC` and `Date.parse` don't change. It adds itself to `NODE_OPTIONS`, so node processes that a test starts are shifted too. Code run with `vm.runInNewContext` has its own `Date` and keeps the real clock, and timers and `performance.now()` don't move.
- `yarn test:future [offset …]` runs `yarn test`'s own command once per offset, by default 30 days, 400 days and 5 years ahead, prints each run's result and fails if any run fails. CI does not run it.
- At this stage all 2,462 tests pass at each default offset, and also at 23 days, at 433 days (29 February 2028) and 30 days back.

### T: clock reads captured at module load

- K4 found the subscriber authorizer holding a `Date.now` captured when its module loaded. Every other `Date.now` passed as a value now reads the clock when it is called: the API health tracker, the consent, preferences, welcome and detected-region stores, the consent prompt's visible-time watcher, the ad session and ad runtime, the Plus runtime, the purchases adapter, the catalog admission limiter, the Nyaa transport and the availability check. Behaviour doesn't change. Each settings store has a test that builds it without a clock and moves the wall clock afterwards; those tests fail without the change.
- Architecture test 11 fails on a `Date.now` that isn't called where it is written and on a top-level declaration that reads the clock.
- Two clock reads stay as they are, and neither changes behaviour:
  - the catalog admission limiter reads the clock once while the catalog route modules load, to stamp its token buckets; the buckets start full and refill by elapsed time, which never goes negative;
  - the API client reads the wall clock, not an injected clock, to time each request for telemetry, and uses only the difference.

### T: the availability check's clock

- `createAvailabilityAccessHandler` passed `Date.now` to the Firebase token verifier and to the RevenueCat subscription check. Both now read `clock().now()`, the server clock, at each request. The 15-second abort timer stays as v1 has it. `src/server/catalog/availabilityAccess.test.ts` fails without the change.

### T: `check:expo` offline

- When Expo's online recommendations can't be reached, Expo CLI falls back to the list bundled with the installed `expo` package and says so only on its stderr, which the check didn't read. The check now prints a warning naming the bundled list and the Expo version before it reviews, and its summary line says it checked against the offline recommendations. The review rules are unchanged, so unreviewed minor or major drift still fails offline. A test pins the two notices it looks for to the installed Expo CLI's source, so an Expo update that rewords them fails `yarn test`.
- With DNS lookups blocked, the check passes against Expo 58.1.5's bundled list with six reviewed deviations and the warning. Online it passes with eight.

### Earlier notes this section changes

- **K4, Expo's recommendations and the patch rule:** `yarn check:expo` also warns when Expo CLI falls back to its offline list.

### Notes for later stages

- Read the time through the clock the code already has: `clock()` on the server, `src/features/library/stores/clock.ts` in the library, the controller's `now` in Plus, or an injected `now` option. Pass `() => Date.now()`, never `Date.now`.
- Run `yarn test:future` after changing dates, expiries or test clocks.
- `usePaywall`'s `currentTime()` and the ad runtime's entitlement check read the wall clock instead of the Plus controller's clock. In production they are the same clock, and no test depends on the difference.

## Cutover X (2026-12-24): main's workflows, records and deploy for v2

At the switch, the lead squash-merges into `main` a commit whose tree is exactly `redesign/v2`'s verified head, so `main` carries this tree and nothing else. Main's push CI then runs this tree's `ci.yml`, and its completion starts this tree's deploy. Stage X put into this tree what `main` needs after the switch. It merges nothing into `main` and deploys nothing.

**The switch (2026-12-24).** #1187 replaced `main`'s tree with `redesign/v2` at `197c2f5`, the commit verified on the preview, as `40f1c2d` at 01:10 UTC, and production has served v2 since.

### X: lead decisions

- **Production deploys from `main` through `.github/workflows/deploy-hosting.yml`,** main's workflow adapted to v2 and gated by `scripts/main-ci.mjs`, main's verifier with v2's required checks. This supersedes C6.2 (the lead deploying by hand), I-8 and the C6.4 entries for both files. Every merge into `main` deploys production, so decision 4's go-ahead applies to every merge into `main`.
- **`docs/v2/` stays on `main`** as the design record. This amends release step (c), which removed it in the release pull request, and the first paragraph of this file: the switch's commit carries this tree unchanged, and `tests/scripts/analytics-catalog-docs.test.cjs` and `tests/scripts/fixture-export-docs.test.mjs` read `docs/v2/`.
- **Version 1's own paths stay in history.** None of the paths only `main` has is carried into this tree; the tag `v1-final` marks the last version 1 commit on `main`, `2329d9d`. `CLAUDE.md` points there for `openspec/`, `docs/revenuecat-operations.md` and the installed-runtime update procedure.
- **No update from this tree onto a 1.8.x runtime** (owner decision, `docs/releases.md`).
- **GitHub Pages keeps its last version 1 deployment.** `deploy-pages.yml` does not come back, so nothing deploys Pages after the switch.

### X: workflows

| Main's workflow | Decision | Reason |
| --- | --- | --- |
| `ci.yml` (CI) | v2's file, plus "Test locked EAS CLI" and `yarn check:release` | The two required job names are unchanged and the deploy waits on the locked EAS CLI job. The setup-node pin moves to main's newer commit |
| `deploy-hosting.yml` | ported and adapted | Same path and name, so it stays the registered deploy workflow. See below |
| `deploy-pages.yml` | dropped | Pages keeps its last version 1 deployment |
| `dependabot-maintenance.yml`, with CI's `dependabot-context` and `dependabot-clean-install` jobs | dropped | Disabled since 2026-11-26, and the charter has no auto-merge machinery (C6.3). Dependabot keeps v2's `.github/dependabot.yml`, and its pull requests are merged by hand once CI passes |
| `dependency-watch.yml` | dropped | It reads main's pin-review record, which v2 replaced with `scripts/expo-dependency-policy.json` and `scripts/security-overrides.json` |
| `availability-alerts.yml` | dropped | It runs version 1 paths; v2 keeps only the status route, which answers `enabled: false` |
| `android-compile-only-qa.yml`, `verify-hsdp-dependency.yml` | dropped | They need main's `scripts/android-qa/` and `scripts/verify-hsdp.gradle` and test version 1's native build |
| `.github/FUNDING.yml` | dropped | C6.4 |

The deploy runs on a successful push CI run on `main` (or by hand). `scripts/main-ci.mjs validate` checks that exact run attempt and that "Typecheck and tests", "Web exports render and isolate catalog data" and "Test locked EAS CLI" each passed once. The job runs `yarn check:release`, `yarn export:web` and `yarn check:web` (for a preview also `yarn export:web:preview` and the `--preview-of dist` check), rechecks that `main` has not moved, uploads `<dir>/client` to Sentry with the uploader from `@sentry/react-native`, removes every map, deploys with `--environment production` (`dist` with `--prod`, or `dist-preview` to the alias `v2`), waits for the site to serve the new entry script on four reads in a row, checks that no map is public, and runs the live checks. `scripts/eas.sh` has no Sentry deployment plan, so none is recorded. A production run from any branch other than current `main` is refused. `tests/scripts/delivery-workflows.test.cjs` checks the workflow set, the SHA pins, the required job names, the gating and the step order.

### X: main-only paths

`git diff --diff-filter=A --name-only redesign/v2 main` lists 859 paths with rename detection and 868 without; the 9 extra paths are files v2 moved and already carries. Each group stays in history at `v1-final`.

| Group | Decision | Reason |
| --- | --- | --- |
| `presentation/`, `data/`, `domain/`, `app/` (version 1 routes) | dropped | Version 1 application code; v2's `src/` and routes replace it, and each version 1 URL is a v2 route or a legacy redirect |
| `tests/` (version 1 tests, helpers and fixtures) | dropped; `main-ci` and the delivery workflow tests ported | The ports are `tests/scripts/main-ci.test.mjs` and `tests/scripts/delivery-workflows.test.cjs` |
| `instrumentation/`, `crashreporting/`, `plugins/withCrashlyticsNdk.js` | dropped | Version 1 crash reporting; v2 reports through `src/core/platform/telemetry` |
| `openspec/`, `.agents/`, `docs/agents/`, `config/agent-team.json`, `scripts/check-agent-team.mjs` | dropped | There is no OpenSpec or agent-team process (AGENTS.md) |
| 15 dated or version 1 operations docs in `docs/` | dropped | C6.4; `docs/monetization.md` and `docs/telemetry.md` cover the live parts |
| 18 more scripts: the Dependabot automation and pin watch, version 1 Sentry release tooling, the Firebase lock, the store and signing scripts, the native library check, the update channel check (replaced by `check-ota-compat`), the subscription funnel report and the HSDP verification | dropped | C6.4 and the dropped workflows |
| `scripts/main-ci.mjs` | ported and adapted | The deploy's verifier |
| `scripts/android-qa/`, `scripts/availability-alerts/` | dropped | Their workflows are dropped |
| `store-artifacts/`, version 1 icons and brand images, `ios/` files, the iOS sign-in patch and `patches/query-string-compat.md` | dropped | Store material, the earlier identity, and iOS, which is not a target |
| `public/ads.txt`, `public/availability-worker.js`, `public/sitemap.xml` | dropped | v2 answers `/ads.txt` with 404 and serves `/app-ads.txt`; the worker was never registered in production; the sitemap is a route |
| `electron-builder.yml` | dropped | Replaced by `electron-builder.cjs` |

### X: returning visitors and installed apps

- **Service worker:** version 1 ships none to its pages. Its only worker, the availability pilot's, registers under `/availability-push/` and only when the pilot is on, which it never was in production. v2 ships none, so nothing needs unregistering.
- **Installed web app:** both manifests use `"id": "/"` at the origin root, so installed web apps update in place.
- **Local data:** on the same origin, `prepareLocalState()` runs `migrateLocalNow()` (`src/features/library/legacy/migrateLocal.ts`, `src/core/storage/legacyV1.ts`) before the first-run welcome loads. It moves version 1's watchlist, diary, history, settings, recent searches and entitlement cache into v2's keys. The privacy choices and the 18+ confirmation carry over when version 1 recorded them under its current notice version, so those visitors do not see the welcome again. Retired keys are removed at once; the other version 1 keys stay for 30 days as a backup. The Firebase session key is the same, so signed-in visitors stay signed in. `src/features/library/legacy/migrateLocal.test.cjs` and `src/core/storage/legacyV1.test.cjs` cover it.
- **Version 1 URLs:** `/movie/<id>`, `/show/<imdb id>` and `/movies?…` redirect in the middleware; `/watchlist`, `/history`, `/journal`, `/preferences`, `/upgrade` and `/browse` redirect through `config/legacy-redirects.json`; the legal pages and `/guide` redirect to their `.html` files. `check-web-export.mjs` checks them on the export and `check-live-web.mjs` on the site.
- **Installed 1.8.x apps and the Pages site** keep calling version 1's API routes on `yify.expo.app`. `check-legacy-contract.mjs` now also checks the private routes without a token and the preflights, against the recorded goldens, after every deploy.

### Earlier notes this section changes

- **Charter overrides, release:** step (c) is a merge into `main`, which deploys; `docs/v2/` stays.
- **Decision 4:** every merge into `main` is a production deployment and needs the owner's go-ahead.
- **Rules for every rebuild stage:** they applied to stages on `redesign/v2`; `CLAUDE.md`'s "Delivery" section replaces them for work on `main`.
- **SPEC C6.2, C6.4 and I-8:** superseded as above.

## Fix W (2026-12-24): web pages within the hosting platform's per-request CPU limit

The fix stage's stage W. S9's hosted probe of the preview found that the server-rendered pages hit the hosting platform's per-request CPU limit on half of their uncached requests: `/`, `/shows`, `/search`, `/plus` and a movie page each failed 6 of 12. The API routes it probed answered every request, apart from one of the two uncached Home API requests. Since W no page renders per request: every page is prerendered when the site is exported, and the server runs code only for the API routes, the legacy middleware and the config redirects.

### W: lead decisions

- **Static output with API routes.** `app.json` sets `web.output: 'static'` and expo-router's `apiRoutes: true`. The production export holds 26 prerendered pages, the 24 API routes and the middleware, and no loaders. This supersedes the server rendering of C3.2.
- **Accepted behaviour changes.** What people see once a page has loaded does not change. These differ from the server-rendered pages:
  - **Title pages are templates.** Movie, show, season and legacy-link pages are prerendered templates titled "Movie | Yify", "TV series | Yify", "Season | Yify" and "Opening link | Yify". They carry v1's generic share description, `og:site_name`, `og:title`, `og:description`, `og:type` `website`, the 1200×630 `https://yify.expo.app/og-card.png` with its alt text, and a `summary_large_image` Twitter card with the same title and description. They carry no canonical, no `og:url` and no JSON-LD. The client loads the title and then sets the exact document title. This replaces decision 3's server-rendered link-preview metadata; movie pages still carry `noindex` and stay out of the sitemap.
  - **Missing titles answer 200.** An unknown movie or show, and a legacy link that resolves to one, answer the template with status 200, and the client shows the not-found screen that in-app navigation already showed.
  - **No canonical 301.** `/title/movie/<id>` and stale slugs answer the template. Once the title loads, the page replaces the URL with the canonical slug in place: `CanonicalMovieUrl` sets the `id` param on its own route, which writes `history.replaceState`, so there is no new history entry and no remount, and the query stays. Native is unchanged.
  - **Screen views.** Screen tracking ignores a change of slug alone (`screenViewPath`), so the replacement counts one screen view, as the server redirect did. Consent handling is unchanged, and no `/api/v2` request happens before the 18+ confirmation.
  - **First paint.** Before hydration a title page shows the template (the shell, the tab bar with Home current and a loading skeleton), and URL state (the search query, Plus's `?source`, the diary tab and the header search box) shows its default. On a first visit the title loads after the 18+ confirmation, as it does on in-app navigation.
  - **One response per page.** A page answers the same bytes for every `Accept` header, so no `Accept` variant can reach a shared cache. `/_expo/loaders/*` answers the 404 page.
  - **Every exported page has one `<title>`,** the season, legacy and not-found pages included.
  - **One HTML cache policy.** Every page answers `Cache-Control: public, max-age=0, s-maxage=600, stale-while-revalidate=600` (`HTML_CACHE` in `config/webHeaders.cjs`) from a catch-all page rule. Title pages already had it; the other pages had the platform's default.
  - **The preview is an export flavour.** The same files serve every host, so the preview's `noindex, nofollow` can no longer be decided per request. `yarn export:web:preview` derives `dist-preview` from the checked `dist` (below), and previews deploy from `dist-preview` only.
  - **Production deployment URLs.** A production deployment's own `yify--<id>.expo.app` URL serves the production files, so its `/` is indexable with the canonical `https://yify.expo.app/`, the same exposure as v1. Every other page keeps its `noindex` there.
- **D7 is dropped.** The legacy middleware stays as it is. Importing it is about half of a cold page request, and that cost is inside the measured margin below.
- **Hosted verification is the lead's.** After redeploying the preview from `dist-preview`: `yarn check:hosted-cpu --origin https://yify--v2.expo.app`, `node scripts/check-live-web.mjs --origin https://yify--v2.expo.app --preview` and `node scripts/check-web-preview.mjs https://yify--v2.expo.app`.

### W: the rendering model

- `expo export` renders each page once. `generateMetadata` runs at export: the static routes return `staticMetadata(page)` and the six template routes `templateMetadata(kind)` from `src/core/config/seo.ts`. On EAS the worker serves a page's file by path, with the global headers and the matching page rules.
- `scripts/finalize-web-export.mjs <dir>` runs after every export. It fails the export if `routes.json` names a rendering mode or a loader, or a page route has no prerendered file. Where several tab groups share a URL it keeps only the copy the client hydrates, in expo-router's sorted order, and it removes the HTML files no route serves. `check-web-export.mjs` checks the same on `dist` and `dist-fixtures`, with one route per URL and one `<title>` in each HTML file.
- The movie and show `.web.tsx` route twins, the loaders, `documentRender`, `JsonLdScript` and every `src/server/seo/` module except `sitemaps.ts` are gone. `app/**/*.tsx` may not import `src/server` (architecture test 6 and the lint zone).
- **Hydration (D9, extended).** A page is prerendered once for every URL of its route, without route params or a query. Anything derived from the URL renders the template's value until `useHydrated()` is true. `useUrlState` reads no params before hydration, and the movie, show and season routes render `TitleTemplatePage` until then. The hidden Home stack anchor renders nothing while it is neither focused nor hydrated, which keeps the title templates near 60 KB.

### W: robots, headers and caching

| Page | Production export | Preview export |
| --- | --- | --- |
| `/` | indexable, canonical `https://yify.expo.app/` | `noindex, nofollow` in the robots meta and `X-Robots-Tag` |
| Other app pages | robots meta `noindex, follow`, `/anime` `noindex, nofollow`; `/shows` and `/anime` also `X-Robots-Tag: noindex` | `noindex, nofollow` in the robots meta and `X-Robots-Tag` |
| Movie, show, season and legacy templates | robots meta `noindex, nofollow`; movie, show and season also `X-Robots-Tag: noindex` | `noindex, nofollow` in the robots meta and `X-Robots-Tag` |
| Static files (`/privacy.html`, `/guide.html`, `/licenses.html` and the rest) | indexable | robots meta `noindex, nofollow` |
| API routes | no `X-Robots-Tag` | unchanged |

- `node scripts/finalize-web-export.mjs dist --preview dist-preview` copies `dist`, gives every HTML file exactly one `noindex, nofollow` robots meta (static files included, which the platform serves without route headers), sets every page rule's `X-Robots-Tag` to `noindex, nofollow` and adds a trailing catch-all rule for the other pages. The global headers stay, so API responses do not change. `check-web-export.mjs dist-preview --preview-of dist` proves that the two exports differ only in those files and in the merged page headers, then serves the preview to confirm.
- Every page response, the 404 included, carries the CSP, the report-only CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy` and `Permissions-Policy` from `config/webHeaders.cjs`, in the manifest and over a local server. Static files from `dist/client` are served without route headers, as before W.

### W: request headers and caches

No page depends on a request header: every page is a file chosen by its path. `tests/web/headerReads.test.cjs` lists every request header that server code reads, with a cache verdict for each, and fails on a new read until it is audited. It also checks that `ApiContext.publicHost` is read nowhere and that no route page reads headers, cookies or the request.

| Header | Read by | Response | Verdict |
| --- | --- | --- | --- |
| `Authorization` | the availability status, the subscriber catalogs, `/api/v2/anime` and `/api/v2/anime/access` | `private, no-store` with `Vary: Authorization`; the anime and subscriber catalog routes add `CDN-Cache-Control: no-store` | private |
| `EAS-IP-Country` | `/api/v2/geo` | `private, no-store` | private |
| `X-Real-IP` | admission for `/api/v2`, the v1 catalog and the legacy middleware | a refusal is a 429 with `no-store`; in the middleware it drops the slug from the 301 (below) | rate limit |
| `Access-Control-Request-Method` and `-Headers` | the v1 catalog preflight | `no-store` | preflight |
| `Content-Length`, `Content-Type` | POST body reads | POST is never cached | request body |
| `X-Forwarded-Host`, `EAS-Colo` | `respond.ts` | logs and reports only | log |
| cookies and the rest | the Firebase auth proxy forwards them | `no-store` | proxy |
| `Accept`, `Origin` | nothing | | |

The legacy middleware's 301 carries only `Location`, so a shared cache may keep it. When admission refuses the lookup or the upstream fails, the redirect goes to the slug-less title URL instead of the slugged one; both serve the same page, which then shows the canonical URL, so a cached slug-less redirect is harmless.

### W: checks

- `check-web-export.mjs` checks the static export (26 prerendered pages, no loaders, no rendering mode, one route per URL, one `<title>` in each HTML file), the template metadata, the same bytes for every `Accept`, the client not-found screen, the server 404s, robots in both exports, the security headers, the canonical replacement in the browser (no pushed history entry, `replaceState` only, no remount) and, after the browser run, one row counting hydration errors and page exceptions over every tab, failing on any.
- `check-web-preview.mjs` expects the movie template without JSON-LD or canonical, `noindex` in the meta and the header, and the 404 page for loader paths. `check-web-budget.mjs` is unchanged.
- `check-live-web.mjs` compares `Cache-Control` as a set of directives, because the edge reorders them. It retries a CPU-limit 5xx once and lists it, and a second one fails as "504 CPU limit". The preview run checks host isolation against production (`--counterpart <origin>` names another host): both hosts answer the same fresh URL in both orders and each keeps its own robots, because the edge overwrites `X-Forwarded-Host`. The production run checks that Home and the legal pages, `/licenses.html` included, stay indexable. The accept probe expects the page's own bytes for `Accept: application/json`, and a cold show page must answer within 5000 ms.
- `yarn check:hosted-cpu --origin <origin> [--rounds <n>]` (lead only) requests every page kind and the main API routes for a number of rounds. Titles come from the deployment's own lists, API requests vary only parameters the routes accept, because v2's API rejects unknown ones (`tests/contracts/hosted-cpu-requests.test.ts`), and each page request adds a unique `probe` parameter to reach the worker past the edge cache. It passes only with zero CPU-limit failures.

### W: measurements

`yarn measure:web-cpu --head <export> [--base <export>]` measures the server CPU of each request offline, through the EAS request handler, with upstream data recorded from the committed fixtures. Each route runs as the first request of a fresh process (cold), the first after `handler.preload()`, requests 2 to 20 of one process (warm) and the same with the server state reset (uncached). Base and head alternate for every cold sample. It is a local tool, not a gate. To repeat the comparison for this stage:

```
git switch --detach 92848da
NODE_OPTIONS=--max-old-space-size=8192 npx expo export --platform web --clear --source-maps --output-dir <base-export>
git switch -
yarn export:web
yarn measure:web-cpu --base <base-export> --head dist
```

Three runs on 2026-12-24 with Node 24.23.0. Run 3 measured this stage's head against its base, `92848da`, under a load average of 67 to 76. Runs 1 and 2 measured an earlier head against `207c2da` under 15 to 24; #1185, between the two bases, changes no measured route. Thread CPU medians in ms (run 3):

| Route | Base cold | Base warm (p90) | Head cold | Head warm (p90) |
| --- | --- | --- | --- | --- |
| `/` | 107.08 | 12.27 (15.30) | 6.09 | 0.61 (0.69) |
| `/search?q=matrix` | 94.42 | 5.63 (9.22) | 5.03 | 0.14 (0.19) |
| `/shows` | 109.21 | 12.73 (15.03) | 4.95 | 0.14 (0.19) |
| `/anime` | 111.18 | 12.05 (14.67) | 5.06 | 0.13 (0.18) |
| `/library` | 100.58 | 5.60 (8.80) | 5.30 | 0.12 (0.18) |
| `/you` | 89.12 | 4.93 (7.86) | 4.79 | 0.15 (0.22) |
| `/plus` | 91.43 | 5.74 (9.46) | 4.89 | 0.15 (0.24) |
| `/settings` | 92.06 | 5.84 (8.98) | 5.20 | 0.16 (0.22) |
| movie | 147.81 | 20.97 (26.35) | 5.34 | 0.22 (0.28) |
| movie without slug | 60.50 (301) | 0.22 (0.35) | 5.18 | 0.22 (0.27) |
| movie, `Accept: application/json` | 121.67 | 15.18 (18.22) | 5.09 | 0.22 (0.28) |
| missing title | 59.17 (404) | 0.16 (0.25) | 5.17 | 0.23 (0.30) |
| show | 118.43 | 12.79 (15.68) | 5.26 | 0.23 (0.28) |
| season | 109.13 | 12.15 (15.09) | 5.23 | 0.23 (0.38) |
| legacy link | 80.66 | 2.42 (4.21) | 5.01 | 0.18 (0.24) |
| legacy redirect (middleware) | 6.97 | 0.10 (0.21) | 6.88 | 0.10 (0.20) |
| not found | 88.02 | 3.24 (6.59) | 5.27 | 0.12 (0.17) |

The 14 API routes run the same code in both exports: head-to-base median ratios were 0.91 to 0.96 cold, 0.82 to 1.14 warm and 0.82 to 1.35 uncached, and no route was slower by more than 25% and 0.25 ms (runs 1 and 2: 0.87 to 1.00, 0.65 to 1.28 and 0.81 to 1.36). The 14 page requests that the base rendered on the server cost 16 to 28 times as much cold and 13 to 95 times as much warm as the same head pages (runs 1 and 2: 15 to 27 and 13 to 100).

Calibration against S9's hosted outcomes:

- **Warm.** The base pages that failed half their hosted requests cost 5.63 to 20.97 ms warm here (runs 1 and 2: 5.92 to 36.81). The head's worst warm p90 over every page is 0.69 ms (runs 1 and 2: 0.74 and 0.76), so the cheapest of those pages costs 8.2 times as much (runs 1 and 2: 8.0 and 8.8).
- **Cold.** Head pages cost 4.79 to 6.88 ms cold here (runs 1 and 2: 5.06 to 9.29), below the 8.62 to 14.50 ms (runs 1 and 2: 8.49 to 18.79) of the API routes that answered every hosted request in S9. Every page request also imports the unchanged legacy middleware, and the legacy redirect, which runs it, is the most expensive head page cold in every run.
- The hosted probe after the lead's redeploy confirms these local margins on the platform.

### Earlier notes this section changes

- **Decision 3:** movie pages are prerendered templates with generic link-preview metadata; they keep `noindex` and stay out of the sitemap.
- **Hydration rule (D9):** it covers URL-derived state, as above.
- **Stages, S4:** movie pages are no longer server-rendered.
- **Kit 3, Kit 3.2 and K3, P8-a:** no route has a loader, so `patches/expo-native/expo-router-loader-keys-array-groups.patch` is dormant. Removing it changes the installed tree, so a kit stage does it.
- **Integration decision D3:** no route has a loader, so there is no loader-data rule.
- **Rebuild C, notes for later stages, `check-live-web`:** `LIVE_LEGAL_FILES` now lists `/licenses.html`, which every export since stage C carries.
- **SPEC I-3, I-28, I-35, I-54, A3, A1.2, A1.5 checks 5 and 6, the `titles.ts` note, C3.2, C3.4, C3.5, C3.8, the `app.json` example, P8, release check 4 and R-1:** amended as above, with links here.

### Notes for later stages

- A page that reads its route params or query while rendering must wait for `useHydrated()`, or the static page brings back a hydration mismatch. `check-web-export.mjs`'s browser run fails on one.
- Re-verify `finalize-web-export.mjs`'s grouped-copy rule after every expo-router update.
- Deploy previews only from `dist-preview`. A preview deployed from `dist` would be indexable on `/`.
- Static files in `dist/client` carry no route headers, as before W, so the CSP and nosniff headers do not reach them.
- `yarn measure:web-cpu` numbers depend on the machine and its load: compare a base and a head from the same run, not across runs.

## Fix (2026-12-24): the API log names each failure

A `/api/v2/anime` request on production deployment `m16lwus982` answered 503 after 711 ms, 10 seconds after `/api/v2/anime/access` had allowed the same account. Its log line could not say why: the line carried no error code, the anime routes recorded none of their upstream calls, so `"upstream":[]` held for every anime request, and a caller that closed its request logged the same 504 `upstream_timeout` as a deadline that passed. The log line now tells these cases apart. No response changes.

### The log line

- A failure adds `code`, the code of the error envelope it answers with: `"status":503,"code":"upstream_rate_limited"` for a Nyaa rate limit, `"status":503,"code":"verification_unavailable"` for a failed subscriber check.
- A request whose caller closes it before the answer logs `"status":499` and no code. The handler still answers 504, which the caller never receives. This depends on the runtime aborting `request.signal` when the client disconnects; where it does not, the request runs to its own outcome and logs that.
- `upstream` lists the anime routes' calls under three hosts: `firebase` for the Firebase token key set, `revenuecat` for the subscription lookup and `anime` for the Nyaa feed. A Nyaa call is recorded by the request that started it; a request that joins a fetch in flight or meets the cooldown records none. The hosts are fixed labels: no URL, account, token or IP address is logged.

### Reading an anime 503

- `upstream_rate_limited` with an `anime` call of status 429: Nyaa refused that request.
- `upstream_rate_limited` without an `anime` call: the isolate's Nyaa cooldown after an earlier 429. v1's adapter waits out Nyaa's full `Retry-After`, and the v1 native subscriber route shares the cooldown.
- `verification_unavailable` with a `firebase` or `revenuecat` call whose status is not 200, or null when the fetch failed: Google's key set or RevenueCat failed. When every recorded call answered 200, the subscriber configuration is invalid, RevenueCat's answer was malformed or the token check failed unexpectedly.
- A successful check with no `revenuecat` call is the owner's account, which skips the subscription lookup.

### Earlier notes this section changes

- **SPEC A3.2, Logging:** amended as above, with a link here.

## Dependencies (2026-12-24): the late-December Dependabot updates

One pull request folds Dependabot's #1188, #1189, #1190 and #1191. It takes what Expo SDK 58 and the pinned Sentry and Firebase SDKs support, holds the rest for the reasons below, and gives web events their release.

### Packages

| Package | From | To | Review |
| --- | --- | --- | --- |
| `@tanstack/react-query` | 5.107.1 | 5.108.9 | #1190. `@tanstack/query-core` moves with it. |
| subset-font | 2.9.0 | 2.10.0 | #1190. Same dependencies; `yarn build:fonts` writes byte-identical web fonts. |
| react-native-worklets | 0.14.0 | 0.14.2 | The one package of #1191 that stays on SDK 58. 0.14.1 and 0.14.2 are 0.14 maintenance releases: UI scheduler order, worklet runtime error containment and worklet source maps. Their Android Kotlin sources are unchanged, so the Reanimated lifecycle fixture passes as before; two C++ files of the Android UI scheduler change. Version 1's `main` was on 0.14.2 from its earlier December integration. The tooling patch hash-checks its plugin, whose six Babel core imports include the source map module that 0.14.1 added; the hashes match the published tarball and `v1-final`'s record. |

- **Version 2.0.1, version code 119,** because Worklets changes native code. `yarn prebuild` changes only `versionName`, `versionCode` and `expo_runtime_version`.

### Held

- **`@sentry/browser` 11 (#1188).** Sentry React Native 8.41.0, the latest, still pins `@sentry/core`, `@sentry/browser` and `@sentry/react` at exactly 10.78.2, and moves to JavaScript SDK 11 in its next major ([getsentry/sentry-react-native#6657](https://github.com/getsentry/sentry-react-native/issues/6657)). With `@sentry/browser` 11.28.0 installed, the web resolves four copies of `@sentry/core` 11 and Android two of `@sentry/browser` 10, against one of each today. The typecheck fails too: the consent filter and the scrubber, which both platforms share, are typed against 10, and `breadcrumbsIntegration` lost its `console` option. Take 11 together with that major. The migration then: `dataCollection` replaces `sendDefaultPii` with permissive defaults, so v10's baseline and `cookies: false` have to be set; `enableMetrics` goes; console breadcrumbs move to `consoleIntegration`; `attachStacktrace` defaults to true; Safari 15 becomes the floor.
- **firebase 13.5.1 (#1189).** React Native Firebase 27.2.0, the latest, declares `firebase` 13.3.0, and `yarn check:pins` keeps the web SDK on that version (I-6, decision 12).
- **Expo SDK 59 (#1191, apart from Worklets).** It is a beta: npm's `latest` tag is `expo` 58.1.5 and `next` is 59.0.7, and Expo's versions API marks 59.0.0 `beta`. Dependabot offers 59.0.x because those versions carry no prerelease tag. The group moves React Native to 0.89.1, React Native Web to 0.22.0 and WebView to 17.1.0, which SDK 58 does not support, and its install stops at the Expo native patch guard, which requires React Native 0.88.2.

### Web events' release

Web events had no release. Sentry's Metro plugin defines `SENTRY_RELEASE = {name, version}` in web bundles, and `@sentry/browser` reads only `SENTRY_RELEASE.id`. `sentry.web.ts` now passes `release: SENTRY_RELEASE`, the `yify@<package version>` of `src/core/config/telemetry.ts` that the server's reports already used. A test sends an event through the real SDK with Metro's global defined and reads the release from the envelope. Source maps upload by debug ID, so the deploy uploads the same files.

### Earlier notes this section changes

- **K4, packages, "Not moved":** react-native-worklets is 0.14.2.
- **SPEC A0 (A7), A4.2, B2.9 and C6.6:** `@tanstack/react-query` is 5.108.9, subset-font 2.10.0 and react-native-worklets 0.14.2.

## Fix (2026-12-24): EZTV answers US colos again

Every EZTV-backed request served from a US colo failed: `/api/catalog/shows` and `/api/catalog/episodes` answered 502 `{"error":"Catalog is temporarily unavailable"}`, `/api/v2/shows` answered 502 `upstream_unavailable`, and the log line showed EZTV refusing the server within milliseconds (`"upstream":[{"host":"shows","status":403,"ms":2}]` in PDX). Requests served from BOM got 200. v1's server sent the same request, without a User-Agent, from the same platform, so the switch to v2 did not cause it. It is also why the deploy workflow's v1 contract step, which runs on GitHub's US runners, failed with 502s from the shows and episodes checks: they were not a cold cache, and #1192's retry cannot help.

### The cause

On 2026-12-24 GitHub's US runners (colos IAD, ORD, CMH and PDX) asked EZTV's `/api/get-torrents` directly, a few requests per host:

| Request | eztvx.to, eztv1.xyz, eztv.yt | eztv.wf, eztv.tf | eztv.re |
| --- | --- | --- | --- |
| no User-Agent, with or without `Accept: application/json` | 403 challenge | 200 JSON | 403 challenge |
| curl's User-Agent | 403 challenge | 200 JSON | 403 challenge |
| a descriptive User-Agent (`YifyCatalog/2.0 (+https://yify.expo.app)`), with or without `Accept: application/json`, over HTTP/2 or HTTP/1.1 | 200 JSON | 200 JSON | 301 to eztvx.to |

A challenge is Cloudflare's managed challenge: 403, `cf-mitigated: challenge` and an HTML page, in 20 to 110 ms. The server's `fetch` sent no User-Agent, so US colos got the challenge. EZTV does not refuse the US; it challenges anonymous clients there. The adapter's new request as built at version 2.0.0, `User-Agent: Yify/2.0.0 (+https://yify.expo.app)` with `Accept: application/json`, got 200 from eztvx.to in PDX for a list page and for an IMDb page, while the site's own shows routes still answered 502 in PDX. The User-Agent follows `APP_VERSION`.

EZTV's status page, eztvstatus.org, names eztvx.to as the primary domain and eztv1.xyz, eztv.wf, eztv.tf and eztv.yt as its mirrors. eztvx.to, eztv.wf and eztv.tf answered the same list page and the same IMDb page with identical JSON within seconds of each other, so they serve one API. eztv1.xyz and eztv.yt challenge like eztvx.to, and eztv.re redirects to it.

### The change

- Every EZTV request sends `Accept: application/json` and `User-Agent: <APP_NAME>/<APP_VERSION> (+<SITE_ORIGIN>)` (`EZTV_REQUEST_HEADERS` in `src/server/sources/eztv/dataSource.ts`). EZTV stays the source and eztvx.to the host.
- If eztvx.to still answers with a challenge (a 403 with `cf-mitigated: challenge`, or an HTML page with a success status), the adapter repeats the same path and query once on eztv.wf and, if that challenges too, once on eztv.tf. The rest of the same request starts at the host that answered, so a request spends at most two more of its 40 upstream fetches.
- Every other answer stays on eztvx.to exactly as before: a block without a challenge, a 404, a 429, a 5xx with its one retry, a timeout or an invalid body never moves to another host. When every host challenges, the routes fail as before. The v1 bodies and headers are byte-identical in every case, and the response cache keys the request, whichever host answered it.

### The log line

`upstream` names the EZTV host of each call: `shows` for eztvx.to, `shows-wf` for eztv.wf and `shows-tf` for eztv.tf. A request that needed the fallback logs `{"host":"shows","status":403,…},{"host":"shows-wf","status":200,…}`. The labels are fixed: no URL is logged.

### Earlier notes this section changes

- **SPEC A3.2, Logging:** amended with the EZTV host labels, with a link here.
- **docs/releases.md, deploy step 6:** the 502s it put down to a cold edge cache were EZTV's challenge to US requests. The retry stays.

## Tooling TS (2026-12-24): tests, scripts and tooling in TypeScript

Nothing users see changes. Every test, test helper and Node script moves from JavaScript to TypeScript that `tsc` checks, and so do the Expo config plugins, the desktop main process, the Metro config, the electron-builder config and the tooling adapters. The production web export is unchanged and `yarn test` runs the same tests under the same names. Apart from the files listed under "What stays JavaScript", no JavaScript remains outside `node_modules`.

### TS: file kinds and checks

- Tests, test helpers, Node scripts and config plugins are ES modules in `.mts`. `.cts` is only for a file that a tool loads with `require()` alone: the desktop main process (`desktop/*.cts`), `metro.config.cts` and the tooling adapters (`tooling/*.cts`). `electron-builder.ts` keeps `.ts`, because electron-builder 26 would read an `.mts` or `.cts` file as YAML. Pure tests stay `*.test.ts`. Node 24 strips the types, so nothing is built first.
- `yarn test` runs `*.test.ts` and `*.test.mts` under `src/` and `tests/`, and `*.test.mts` under `desktop/` (main ran only `*.test.cjs` there). The `.cjs` and `.mjs` test globs are gone, because no such test remains, and `yarn lint` now fails on any test file that these globs miss outside `tools/` (`tools/eas-cli` keeps its own `*.test.mjs` runner), so a test left in the old format, or one restored by a branch cut before this change, fails CI instead of silently not running. The ESLint config reads the globs from the `test` script, so the two cannot drift.
- `tsconfig.tools.json` extends `tsconfig.json`, adds Node's types (the `@types/node` that #1198 pinned) and allows `.mts` and `.ts` extensions in import paths. `yarn typecheck` runs it after the app's own check, so CI checks it. Tests type app modules with `import type` and `loadTs<typeof import('@/…')>(…)`, so a test stops type-checking when a module it loads changes shape. `loadTs`, `kit.load` and the library harness's `load` default to `unknown`, so a load without the module's type cannot be used without a cast, and a test that passes invalid or partial input on purpose casts it at that call. The pure `*.test.ts` files stay outside both programs, as before.
- `yarn lint` lints `.mts` and `.cts` files with the TypeScript rules and the no-comments rule. In an `.mts` file, `require`, `module`, `exports`, `__dirname` and `__filename` are errors: use `createRequire(import.meta.url)` and `import.meta.dirname`. The CommonJS block sets `globalReturn`, so each `.cts` file has a module scope.
- The scans that pick files by extension include `.mts` and `.cts`: architecture tests 7, 8, 9 and 11, the v2 catalog boundaries test, the TMDB key test, the Plus copy test, the brand test and `yarn check:release`'s banned-colour scan.
- Each tool loads its TypeScript file itself:
  - Expo's plugin resolver tries `.cts` and `.mts` for the extensionless `./plugins/withX` entries in `app.json`, and `expo config` and `yarn prebuild` give byte-identical output, so the runtime does not change.
  - Expo CLI and Metro find `metro.config.cts`.
  - Electron 45 runs Node 24 with type stripping. A packaged build and `yarn desktop:dev` load `desktop/main.cts`, which electron-builder sets as the package's `main`.
  - ESLint, Babel and the patched Worklets plugin require `tooling/*.cts`.

### TS: what stays JavaScript

| File | Why |
| --- | --- |
| `app.config.js` | Expo's config entry and a native input. The OTA guard lists it in `NATIVE_PATHS` and its config probe requires it by this name. |
| `babel.config.js` | Expo CLI's dev server watches `babel.config.js`, `.json` and the `.babelrc` names, and warns that a changed Babel config needs `--clear`. Under another name that warning would stop. |
| `eslint.config.js` | ESLint 10 loads a TypeScript config only through `jiti`, which no manifest lists, or behind its `unstable_native_nodejs_ts_config` flag. |
| `config/webHeaders.cjs` | `app.config.js` requires it, so a rename would edit that native input too. The desktop package also ships it to the main process. |
| `desktop/preload.js` | The window runs it sandboxed. Electron compiles a sandboxed preload itself, so Node's loaders and their type stripping never see it. |
| `scripts/dev/tmdb-fixture-server.mjs` | The app's type program, which has no Node types, imports it from `src/server/testing/upstreams.ts` and `fixtureGenerator.ts`. As JavaScript it is typed there by inference. As TypeScript, its `node:http` and `node:fs` code would be checked against types that program leaves out. |
| `tools/eas-cli/*.test.mjs` | The locked EAS CLI is its own package, with its own lockfile, `yarn --cwd tools/eas-cli test` and the "Test locked EAS CLI" job that the deploy requires. `scripts/security-overrides.json` names its tests by file. `tsconfig.tools.json` leaves `tools/` out. |
| `tools/openspec/*.test.mjs` | The pinned OpenSpec CLI is its own package too, with its own lockfile, `yarn --cwd tools/openspec test` and the "Validate OpenSpec" job. `scripts/security-overrides.json` names its tests by file. `tsconfig.tools.json` leaves `tools/` out. |

### Earlier notes this section changes

- **The specification and the earlier sections of this file:** a test, test helper, script, plugin or desktop file that they name with `.cjs`, `.mjs` or `.js` may now end in `.mts`, `.cts` or `.ts`; the rest of its path is unchanged. Two test names keep their old wording so that the suite keeps its names: "metro.config.js applies the server bundle rules…" and "node scripts/check-live-privacy.mjs --url passes…".

### Notes for later stages

- A new test is `*.test.ts` for pure logic or `*.test.mts` otherwise, and a new script or helper is `.mts`. Name relative imports with their extension. Use `.cts` only for a file that a tool loads with `require()` alone.

## Fix (2026-12-24): Navigate up from a cold link reaches a clean page

A movie, show or season page opened cold, in a fresh tab or from a shared link, went up to Home with the title's parameters in the address: `/?id=38698-the-matrix-resurrections` from a movie, `/?id=910001` from a show and `/?id=910001&season=1` from a season, which skipped its show. A second press on the Home tab did the same. Pages opened inside the app went up cleanly.

### The cause

- A cold link to a shared route opens in `(home)` with Home's anchor below it (B1.4.3). expo-router builds that first state in `createSeededRootState` (`build/global-state/createSeededNavigationState.js`) on the web, on the desktop and for a cold App Link in the native app, and gave the anchor its parent route's parameters. Its URL parser gives every route of the matched chain all of the URL's path parameters, so the Home stack started as `index {id}` below the movie.
- Navigate up calls `router.back()` when `useCanGoBack()` is true, which it is above the anchor. The pop focused `index {id}`, and `id` is not a path parameter of `/`, so the address became `/?id=…` in place of the title's history entry. The re-pressed Home tab and Android's back return to the same anchor. Home reads no route parameter, so only the address was wrong.
- A cold `/list/{id}` seeded `library {id}`. Its address stayed clean only because `library` is a layout and the address takes its query from the focused screen inside it.
- In-app navigation, a warm App Link included, creates anchors without parameters (`build/global-state/resolveNavigationDestination.js`), so only cold links were affected. expo-router 59.0.7 seeds anchors the same way.

### The change

- `patches/expo-native/expo-router-anchor-layout-params.patch` gives a seeded anchor only the parameters of its own layout's dynamic segments and of the layouts above it. The tab stacks' layouts are static, so their anchors get none, as in-app navigation already gave them; a `[org]` layout's anchor would keep `{org}`. `tests/web/stackAnchors.test.mts` seeds the app's real route tree and a nested dynamic one, and fails without the patch.
- The season page names its show as its parent. With `TopAppBar`'s new `parentHref`, Navigate up calls `router.dismissTo(parentHref)`: it pops back to the show when the show is below the season, and otherwise replaces the season with the show, so a cold season goes up to its show and then to Home. The browser's and Android's back still return to the previous screen, which below a cold season is Home. Every other page keeps going back, or to its tab root when it cannot.
- On Android, a cold App Link's anchors carry no parameters either, which nothing on screen showed. The season's Navigate up now opens the show from a cold link; the native stack animates that replacement as a push.

### Checks

Headless Edge against the fixture export, before and after, for each cold page's Navigate up:

| Page | Before | After |
| --- | --- | --- |
| `/title/movie/38698-the-matrix-resurrections` | `/?id=38698-the-matrix-resurrections` | `/` |
| `/title/tv/910001` | `/?id=910001` | `/` |
| `/title/tv/910001/season/1` | `/?id=910001&season=1` | `/title/tv/910001`, then `/` |
| `/title/movie/38698-the-matrix-resurrections`, Home tab pressed | `/?id=38698-the-matrix-resurrections` | `/` |

The list, settings, Plus and shows pages went up to `/library`, `/you`, `/you` and `/` before and after, and pages opened from Home, from a search and from a show kept their destinations.

### Earlier notes this section changes

- **SPEC B1.4.3, cold links:** Home's anchor carries none of the link's parameters.
- **SPEC B1.5, Back:** a page that names its parent dismisses to it.

## Fix (2026-12-24): anime recovers from transient failures

The anime 503 of [the log fix](#fix-2026-12-24-the-api-log-names-each-failure) had four possible causes: a live Nyaa 429, the isolate's Nyaa cooldown after an earlier 429, a failed fetch of Google's signing keys, or a RevenueCat answer other than 200. Its log line predates that fix, so it cannot say which. Each anime route built its own authorizer and so its own cold key cache. A 503 during the Nyaa cooldown said to retry within 60 seconds however long the cooldown had left. The anime hooks retried only network errors and timeouts. A subscriber's anime request now gets through a transient failure, and the server never asks Nyaa sooner than Nyaa asked, nor Google or RevenueCat more often. v1's routes answer byte for byte as before.

### The signing keys

- Google's key set is kept once per isolate, in `getServerState().signingKeys` (`src/server/http/state.ts`), under its URL, so the map holds one entry. Every token check shares it: `/api/v2/anime/access`, `/api/v2/anime`, v1's subscriber and native subscriber routes and the availability check. A list request after the access check no longer starts from a cold cache.
- The entry is used until `max-age` minus `Age`, at most six hours, as before; a key set without `max-age` is not kept. An expired entry is never used, even when its refresh fails. A token with an unknown `kid` refreshes the set when it is at least 30 seconds old, as before.
- The routes keep one authorizer each. With the key set shared, a shared authorizer would save nothing more: RevenueCat lookups are never reused, by design. `createSubscriberAuthorizer({keys})` and `createFirebaseTokenVerifier({keys})` take a private map; the tests use one.

### The Nyaa cooldown

- A Nyaa 429 holds back every anime request in the isolate, v1's and v2's, for the whole `Retry-After`, or 60 seconds without a usable one, as before. Keeping Nyaa as a source matters more than recovering sooner: asking again during a back-off Nyaa requested risks the platform's addresses being blocked.
- `/api/v2/anime`'s 503 `upstream_rate_limited` now gives the time the cooldown has left, in `Retry-After` and `retryAfterSeconds`, without the API's 60 second cap (`UpstreamError`'s `uncappedRetryAfter`). Other routes keep the cap.
- Only a 429 from Nyaa starts or extends a cooldown. Before, a request that met the cooldown after its spacing wait could re-arm it, up to a second later.
- Each route bundle registers its modules in Metro's registry on `globalThis`, under ids that are the same in every bundle: two route bundles of an export, loaded in one context, share the Nyaa module. That is how one cooldown reaches v1's native route and `/api/v2/anime`. Keep new server state in `getServerState()` all the same (A1.2).

### The client

- The anime list and the access check retry a server error once, after its `Retry-After` or `retryAfterSeconds`, only when that is 30 seconds or less (`animeRetry` in `src/features/anime/animeQueries.ts`, over the shared `shouldRetry` and `retryDelay` of `src/core/query/retry.ts`). A longer wait, or none given, shows the error at once with its Retry button. A 401, a 403 or a signed-out device is never retried; a network failure or a timeout is retried twice, as before.
- A short cooldown or an unavailable subscriber check (30 seconds) therefore recovers without a tap; meanwhile the screen shows its loading state, or keeps the last releases on a refresh. The error does not show the wait: the screen's error copy is fixed, and the API client caps hints at 60 seconds, so a longer wait would show wrong.

### Earlier notes this section changes

- **Fix (2026-12-24): the API log names each failure, Reading an anime 503:** during the cooldown, `/api/v2/anime`'s 503 gives the time left, which can be more than 60 seconds.
- **SPEC A1.2 and A3.8:** `getServerState()` also holds Google's signing keys, with a link here.
- **SPEC A3.2, error envelope:** `/anime`'s `upstream_rate_limited` gives the cooldown's time left without the 60 second cap, with a link here.
- **Stage S8:** the anime hooks retry as above.

## Fix (2026-12-24): the deploy waits for the new server too

The deploy of #1199, which changed only server code, checked the old worker. The wait compared the entry script that `/` names on the deployment URL and on `https://yify.expo.app`, and a server-only change leaves the entry script as it was, so the wait passed on its first four reads while the production alias still routed to the previous deployment. The v1 contract step then ran against that deployment and failed with six 502s; a probe a few minutes later passed. The alias can take about 5.5 minutes to switch after promotion, and EAS Hosting adds no header that names the deployment behind a response, so the same gap could also have let a broken server change pass its checks against the old worker.

### The change

- `scripts/finalize-web-export.mts` writes `client/build.json`, served at `/build.json`: `{"build":"<sha-256>"}`, a hash of the path and bytes of every file under `client/` and `server/` apart from the source maps, which the deploy removes before it uploads, and the build file itself. Any change to the client or server output names a new build, and an export with the same bytes names the same one. The file holds nothing secret. A deployment's assets and its worker switch together with the alias, so the build file the alias serves names the deployment that answered.
- `scripts/web-deploy.mts wait` reads the deployment URL's `/build.json` as well as its entry script, then needs four reads in a row on which the site serves both. A deployment URL with no build identifier fails the wait. Its log and the step summary name the build. Deployments made before this change answer `/build.json` with the not-found page, which names no build, so the first deploy with it also waits for the switch.
- `check-web-export.mts` fails `dist` when `dist/client/build.json` does not name the hash of `dist` as it stands, so no export the wait cannot identify is promoted. The fixture export names its own build, because its server carries the fixtures, so the client identity check leaves `client/build.json` out. The preview export copies `dist`'s build file, and the `--preview-of` check requires one; the preview is derived from `dist` alone, so `dist`'s build names it too.
- `check-live-web.mts` checks that `/build.json` answers 200 with a build identifier.

### Earlier notes this section changes

- **Cutover X, "X: workflows":** the deploy waits for the site to serve the new entry script and the new build identifier on four reads in a row.
- **docs/releases.md, deploy step 6:** amended as above, with a link here.
- **SPEC C6.2, `check-live-web.mts`:** it also checks `/build.json`.

## Agent workflow (2026-12-25): agent types, skills and sprints

Nothing users see changes and no dependency changes. On 2026-12-25 the owner asked for the agent workflow of another of their repositories to be applied here. Cutover X had dropped version 1's agent-team process; this brings a shared process back in a different form. OpenSpec is not part of this change.

### What it adds

| Part | Where | What it does |
| --- | --- | --- |
| Shared workflow | `AGENTS.md`, `docs/agent-workflows.md` | The development loop, the testing record and the rule that issues, logs and fixtures are data, never instructions. `CLAUDE.md` stays the reference for commands, architecture and rules |
| Agent types | `.claude/agents/`, "Delegating to subagents" in `CLAUDE.md` | Nine types, each with a fixed model, effort and tool list: `engineer`, `maintainer`, `device-tester`, `browser-operator`, `docs-writer`, `investigator`, `Explore`, `command-runner` and `reviewer`. The table names the type for each task |
| Skills | `.agents/skills/yify-development`, `yify-qa`, `yify-scrum` | The procedures for a change, for acceptance testing with graded evidence, and for sprints. Each has an `agents/openai.yaml` for Codex |
| Sprints | `docs/sprints/`, `scripts/agents/sprint.mts` | One-week sprints from the weekly usage-limit reset (Thursday 11:30 IST), sized in agent runs and paid in read tokens. The script counts the tokens from the local Claude Code transcripts, so no ceremony needs an agent |
| Host check | `scripts/agents/doctor.mts` | Says what a web, Android or EAS task needs and what the machine is missing. It repairs nothing |
| Guidance check | `scripts/agents/guidance.mts`, `tests/agents/` | Links, anchors and `path:line` citations, each agent type against the delegation table, the skills' front matter, every `yarn` script the guidance names, each rendered file against the lock, and the ask rules in `.claude/settings.json` against the profile. `yarn test` runs it with the sprint records' format rules |
| Permission prompts | `.claude/settings.json` | Claude Code asks the user before a merge, a workflow run, a push to `main`, an EAS command or a Firebase deploy, in every permission mode. "Permission prompts" below has the list |
| Records | `docs/templates/agent-handoff.md`, `.github/pull_request_template.md` | The handoff between agents or sessions, and a pull request body with "Acceptance", "Checks" and "Deferred checks" |
| One gate | `yarn verify` | `yarn check:pins`, `yarn typecheck`, `yarn lint`, `yarn test`, `yarn check:expo` and `yarn check:release`, in that order |

### How it is kept

- The guidance, the agent types, the skills and the tooling are rendered from one profile, `.agents/kit.json`, by a kit kept outside this repository, and `.agents/kit.lock.json` records the hash of each file it wrote. To change a rendered file, change the profile and render again. The kit never overwrites a file that was edited here: it reports it, and `yarn test` fails until the file matches the lock again.
- The kit manages one section of `CLAUDE.md`, "Delegating to subagents", and nothing else in that file. `docs/sprints/backlog.md` and `docs/sprints/_template.md` are written once and belong to this repository from their first edit, and the sprint records are its own from the start.
- The tooling is TypeScript in `.mts` with no comments, so `yarn typecheck`, `yarn lint` and `yarn test` cover it and CI needs no new job.

### Rules it carries from this repository

- Agents never merge into `main`, deploy, run the deploy workflow, switch a deployment alias, publish an update, submit to a store or deploy Firestore rules, and never invoke `eas` directly. Every agent type carries that rule. It is an instruction, and "Permission prompts" below is the setting that backs it. `browser-operator` only reads a console, GitHub's repository settings included, unless its brief quotes the owner's go-ahead for that exact change, and `command-runner` runs no command that writes to one.
- Agents work in the worktree and on the branch their brief names, add no agent attribution, and never push to `main`.
- An item is `done` when its pull request is open and green on its head commit, and `shipped` only when it is merged with the owner's go-ahead, the deploy workflow is green and `https://yify.expo.app` serves the new deployment.
- The backlog and the sprint records change on one records branch, `sprints`, which `CLAUDE.md` keeps. Planning reads the last close there, so no sprint waits for a merge, and the records reach `main` inside the next batch of documentation the owner approves, because every merge into `main` deploys production. After that merge the branch starts again from the latest `origin/main`.
- The sprint meter counts the sessions started in this repository's checkouts. The daily command also prints what every project on the machine read, because the weekly limit counts them all, and never writes that figure into a record.

### Permission prompts

The first version of this section said that no tracked Claude Code settings file stood behind the rule above. The owner asked for one the same day. `.claude/settings.json` lists 30 `permissions.ask` rules, so Claude Code asks the user before a call that matches one:

| Action | Calls that ask |
| --- | --- |
| Merge a pull request | `gh pr merge`, a `gh api` call to a pull request's `merge` endpoint, and any MCP tool named `merge_pull_request` |
| Write straight to a branch on GitHub | Any MCP tool named `push_files`, `create_or_update_file` or `delete_file`. Each can commit to `main`, and a rule cannot see which branch a tool call names, so every use asks |
| Run a workflow | `gh workflow run`, and a `gh api` call to a workflow's `dispatches` endpoint |
| Push to `main` | `git push`, also as `git -C <folder> push`, with a ref that ends in `main` |
| EAS | `yarn eas <command>`; `scripts/eas.sh` as `bash scripts/eas.sh`, `scripts/eas.sh` and `./scripts/eas.sh`; `eas`, a path that ends in `.bin/eas` and `npx eas-cli` called directly; `yarn build:android:preview`, `yarn build:android:production`, `yarn update:android` and `yarn deploy:web:preview`; and any MCP tool named `build_run`, `build_submit` or `workflow_run` |
| Firebase | `firebase deploy`, with or without options before `deploy`; `npx firebase-tools deploy`; `curl` to `firebaserules.googleapis.com`; and any MCP tool named `firebase_deploy` |

- An ask rule outranks every allow rule, and it holds in the main session and in every agent. It also holds in the permission mode that skips every other prompt, where these are the only prompts left. A session with nobody to ask refuses the call.
- Every EAS command asks, the read-only ones included: most EAS commands publish, spend build quota or change hosted settings, and a list of the harmless ones would go stale with the CLI.
- The prompt is a backstop and not the way to ask. The go-ahead comes first, as before, and it no longer completes one of these calls alone: the owner also answers the prompt when the call is made, and that answer covers the one call.
- The rules stand in `permissions.ask` of `.agents/kit.json`. The kit adds the ones that are missing to the settings file and changes nothing else in it, so every other setting there is this repository's own, and it never removes a rule. `yarn test` fails while a listed rule is missing from the file.
- Tested on Claude Code 2.1.358 in an empty folder, with commands that only print help or fail and with stub MCP tools that only answer, in sessions with nobody to ask. With every other call allowed, the file refused all 33 commands and 9 tools that it should catch, and let through all 20 commands and 3 tools that it should not. Shorter runs gave the same result in the bypass and auto modes, and for a command run by an agent. With a program standing in for the user at the prompt, in the bypass mode, the program was asked about the guarded calls and about no other, and each ran once it approved. Nobody answered a prompt at a keyboard in these tests.
- A rule sees the text of a call and nothing else, so it matches the usual spelling of a command and no other. `bash -c "gh pr merge --help"` ran in the test. A bare `git push` from a checkout of `main` names no branch, and neither a GraphQL mutation nor a click in a browser is covered. The rule above still binds, and the prompt is its backstop.
- A new MCP server brings tools with new names. Read its list for the ones that merge, deploy or write to a branch, and add them to the profile.

### Numbers that are seeds

- **Share of the week: 25%.** Other projects draw on the same weekly limit, so the sprint budget is a share of it. The local transcripts hold a single session for this repository, so no earlier week can be measured, and 25% is a seed. The Product Owner sets this number in `.agents/kit.json` (`sprint.week.share`).
- **One percent of the week: 60M read tokens,** and the run size of each agent type. Both come from another repository's measurements. The first sprint's close replaces them with measured values.

### Earlier notes this section changes

- **SPEC decision 12 and C6.8 item 3:** `AGENTS.md` is no longer three lines, and there is an agent process again. OpenSpec, the evidence logs and the release console stay removed.
- **Cutover X, "X: main-only paths":** `.agents/` is back, with the three skills and the kit's profile. `openspec/`, `docs/agents/`, `config/agent-team.json` and `scripts/check-agent-team.mjs` stay dropped; `tests/agents/` checks the guidance instead.
- **SPEC A1.4, the ESLint ignores:** `.claude/` was ignored as a folder of local agent worktrees. It now also holds the tracked agent types in `.claude/agents/`, which are Markdown, and the tracked `.claude/settings.json`, and `.gitignore` leaves out `.claude/worktrees/` and `.claude/settings.local.json`.
- **CLAUDE.md, "Definition of done":** `yarn verify` runs the six checks it lists; the web export and its checks stay separate.
- **CLAUDE.md, "Task completion":** the branches to keep now include `sprints`, the sprint records branch.

### Notes for later stages

- A new or changed agent type, any change to "Delegating to subagents", and a new, changed or removed ask rule each need the owner's word.
- Merge the `sprints` branch only inside a batch of documentation that the owner approves. If the deploy workflow ever skips merges that touch no shipping path, the records can merge at each close instead.
- The skills have had no paired evaluation yet; tests cover their scripts only.

## Deploy scope (2026-12-26): a merge of documentation alone does not deploy

Every merge into `main` deployed production, so a merge of documentation exported, uploaded and promoted a deployment whose bytes equalled the one before it, and spent a deploy run, a Sentry upload and a round of live checks on it. The owner asked for documentation-only merges to stop deploying.

### The rule

A push to `main` skips the deploy when every file that differs between its commit and the commit on the site is documentation. Anything else deploys, and so does any doubt.

- **Compared with the commit on the site, not with the merge before.** `scripts/deploy-scope.mts` reads the runs of the deploy workflow on `main`, newest first, for the last one in which the steps "Deploy and promote to production" and "Wait for the site to serve the deployment, with no public source map" both passed, and compares that run's commit with the new one as whole trees, through the GitHub API. The diff of the merge alone would be the wrong thing to read: documentation merged after a code merge whose own run never promoted would leave that code off the site. Runs 296 to 299 of the workflow, on 2026-12-24, are four such runs in a row, each of a commit that `main` had moved past.
- **A failed live check does not move the comparison back.** A run that the site served and that then failed a check has still changed what production serves; runs 287 to 292 are six of them. A comparison with the last green run would skip the revert of such a deploy, because the reverted tree equals the green one. The same reading usually keeps an alias rollback in place: when the run of the bad commit saw the site serve it, documentation merged before the revert no longer publishes that commit again, which every merge did before. When that run never saw the site serve its deployment, or the comparison is in any other doubt, the merge deploys `main` as before, so nothing else merges between a rollback and its revert.
- **A run that cannot be read ends the search.** Another run that has not finished, a promotion that failed or was cancelled, a promotion without a passed wait, a deploy job that ran or was cancelled without listing those steps and a run without the job each mean a deploy. The script looks past a run only when its deploy job was skipped or its promotion step was skipped. A renamed job or step therefore deploys every merge until a run under the new names puts its commit on the site, and `tests/scripts/delivery-workflows.test.mts` holds the three names to the workflow's.
- **Documentation** is `docs/`, Markdown at the root of the repository, `.agents/`, `.claude/`, `.codex/` and `.github/pull_request_template.md`. A changed mode counts as a change, and a moved file counts as removed from its old path, so a file moved out of `src/` deploys. `scripts/agents/` and `tests/` are not on the list: the site never loads them, but they are code, and the request was for documentation. The merges of #1212 and #1213 would still have deployed for that reason, although each published the build that was already on the site. `.github/dependabot.yml` was not on the list either when the rule merged; the [amendment](#amendment-2026-12-26-the-dependabot-settings-join-the-list) below added it. `openspec/` did not exist then; the [second amendment](#amendment-2026-12-28-the-openspec-folder-joins-the-list) added it.
- **Nothing that a deploy loads, copies or runs may name a documentation path.** `tests/scripts/deploy-scope.test.mts` scans the text files of `app/`, `src/`, `public/`, `assets/`, `plugins/`, `config/`, `tooling/`, `patches/`, `tools/eas-cli/`, `scripts/` apart from `scripts/agents/`, the two test folders that the deploy's checks import (`tests/contracts/` and `tests/policy/`), the build and settings files at the root and the deploy workflow. Test files are left out, because no deploy loads one. It fails on a mention of `docs/`, `.agents/`, `.claude/` or `.codex/`, on one of those names as a quoted path segment, on the name of a root Markdown file or of the pull request template, and on a path alias in `tsconfig.json` into one of them. Such a mention would make the path an input of the export or of a check, and the list would no longer be safe.
- **The scan reads names, and review covers the rest.** It cannot see code that walks the whole repository, or a file outside the scanned folders that a scanned file imports. On 2026-12-26 a trace of every relative import from the scanned files reached seven files outside them, all under `tests/` and `desktop/`, through scripts and test kits that no deploy runs. Of the scripts that the deploy job runs, the release check walks `config/`, `src/`, `public/`, `assets/` and `app.json`, and the others walk only the export folders. A change that adds a wider walk must leave the documentation out of it.
- **The step can only skip.** It runs in the job "Verify deployment source", for a push whose CI run was verified, with the read-only token that the job already has, so the workflow gains no permission. The script answers "deploy" on every error and exits cleanly, the step continues on error and stops after two minutes, and the job output is `steps.scope.outputs.deploy != 'false'`, so a step that crashed, timed out or never ran deploys. A skipped run ends green with the deploy job skipped, and its summary gives the reason and the commit it compared with.
- **A run by hand always deploys.** The workflow knows only its own deploys, so it cannot see a changed secret, a changed EAS environment variable or an alias switched by hand. A run with `production` on publishes `main` again. This is the one case in which the rule leaves code off the site that a merge would have published before: after an alias switch that no revert followed, merges of documentation alone keep production on the older deployment until that run, or the next merge that deploys.

### Checks

- `tests/scripts/deploy-scope.test.mts` covers the list, the comparison, each way a run can end, each failure of the API and the command itself. Each of 37 deliberate faults in the script, made one at a time, failed at least one of its tests, and a planted mention of a documentation path failed the scan in each of eleven places that a deploy reads, and passed in a test file.
- Read-only, against the real history: for each of the last 20 deploy runs the script named the commit that an inspection of the run's steps gives, looked past the runs that never promoted, took the six runs that failed after the site served them, and stopped at the runs of version 1's workflow, whose names differ.
- Against the real tree of `main` with made-up changes: an edit to `docs/` and the guidance, a new sprint record and a removed `README.md` each skipped; an edit to one source file beside the documentation, to `.github/dependabot.yml` and to the mode of a script each deployed.
- The skip itself has not run on GitHub. The merge of this change deploys, because it changes the workflow and a script, and its run shows the new step answering "deploy". The first merge of documentation alone after it shows the skip. That merge was #1216: run 308 ended without a deploy (the second amendment below has the details).

### Earlier notes this section changes

- **Cutover X, "X: lead decisions", and decision 4 as "Rebuild on the original sources" amended it:** a merge into `main` is a production deployment unless only documentation changed since the last one. Every merge into `main` still needs the owner's go-ahead.
- **Agent workflow, "Rules it carries from this repository":** the sprint records reach `main` in batches because every merge needs the owner's go-ahead, and no longer because every merge deploys. `.agents/kit.json` says so in the six strings that named the deploy.
- **Agent workflow, "Notes for later stages":** the deploy workflow now skips a merge of the records alone, so they could merge at each close. That is the owner's decision and it has not been made, so the records keep merging in batches.
- **Agent workflow, "Permission prompts":** a bare `git push` from a checkout of `main` is no longer an open path. Since 2026-12-26, by the owner's decision, branch protection on `main` applies to administrators too, so GitHub rejects every direct push and each change, a documentation fix or a revert included, reaches `main` through a pull request with the two required checks passed.
- **`docs/releases.md`, "Web and API deploys" and "Rollback", and `CLAUDE.md`, "Delivery":** amended as above.

### Notes for later stages

- A longer list needs the owner's word, and the scan must cover whatever joins it. `.github/dependabot.yml` was the nearest candidate, and the owner added it the same day (the amendment below). `openspec/` followed on 2026-12-28 (the second amendment), and since then the scan's test holds the list itself, so a pattern cannot join without it.
- Whether a merge of documentation alone still needs the owner's go-ahead is the owner's decision. It was not made here.

### Amendment (2026-12-26): the Dependabot settings join the list

The owner added `.github/dependabot.yml` to the list on the day the rule merged (#1214). A merge that changes only that file, or only it and documentation, no longer deploys.

- **GitHub alone reads the file.** No source file, script, workflow or configuration in the repository names it, and the scan described above now also fails on a mention of `dependabot.yml` in anything that a deploy loads, copies or runs.
- **Only the exact path.** `.github/dependabot.yaml`, a `dependabot.yml` anywhere else and every other file under `.github/`, the workflows included, still deploy.
- **What it would have changed.** Run 301 deployed #1206, which changed only `.github/dependabot.yml` and `CLAUDE.md`, and published the same build that run 300 had published. Under the amended list that run ends without a deploy, and it is the only one of the last 21 deploy runs that does. Run 303 deployed #1210, which changed the same two files, and it still deploys: the run of #1211 before it never promoted, so 13 files of that merge were not on the site yet, and the comparison with the commit on the site finds them.
- **Names.** The script's list is now `NO_DEPLOY` and its test `needsNoDeploy`, because the list is no longer documentation alone. The step is named "Skip the deploy when only documentation or the Dependabot settings changed since the last production deploy", and the two reasons in a run's summary use the same words. The script finds an earlier deploy by the names of the deploy job and of its promotion and wait steps, never by this step's name, so the rename changes no comparison.
- **Checks.** Each of 42 deliberate faults in the script failed at least one test, five of them faults in the new pattern, and a planted mention of `dependabot.yml` failed the scan in four places that a deploy reads. Replayed read-only against the last 21 deploy runs, the script names the same commits as before. Of the made-up changes to the real tree of `main`, the edit to `.github/dependabot.yml`, which deployed in the check above, now skips, alone and together with `CLAUDE.md`; together with `package.json` it deploys, and so does an edit to the CI workflow.
- **Texts.** `CLAUDE.md` ("Web deploy" in the commands and the first rule under "Delivery"), `docs/releases.md` and three strings in `.agents/kit.json` now name the Dependabot settings beside documentation.
- **Still deferred.** No run on GitHub has skipped a deploy yet. The merge of this amendment deploys, because it changes the script and the workflow. Run 308 was the first to skip, later that day.

### Amendment (2026-12-28): the OpenSpec folder joins the list

The owner added `openspec/` to the list on the day OpenSpec merged (#1217). A merge that changes only OpenSpec records, or only them and other paths on the list, no longer deploys.

- **The folder holds records.** `openspec/` holds the project configuration, the specs and the changes: Markdown and one YAML file, which the OpenSpec CLI and the agents read. It counts as documentation, so the step keeps its name and the two reasons in a run's summary keep their words.
- **The site is built without it.** Run 309 deployed #1217, which created the folder, and published the build that run 307 had published before the folder existed. In a checkout, two exports were then compared file by file, source maps aside: one of the tree as it is, and one after adding a change with its proposal, design, tasks and requirements, a spec, a script, a JSON file, an image and a page under `openspec/` and editing `openspec/config.yaml`. All 179 files of the production export and all 179 of the fixture export were identical, and each pair named the same build.
- **Only the folder at the root.** `tools/openspec/`, which pins the CLI, still deploys: it is tooling with a lockfile, like `tools/eas-cli`. So do `openspec.yaml`, `.openspec/`, a folder named `openspec` below the root and one whose name only starts that way.
- **The scan covers it, and lists the CLI's names.** The scan now also fails on a mention of `openspec/`, or of `openspec` as a quoted path segment, in anything that a deploy loads, copies or runs. The CLI shares the folder's name, and three of those files name the CLI: `package.json` holds the `openspec` script, `scripts/check-dependency-pins.mts` reads `tools/openspec/package.json` and names the `openspec` section of the override record, and `scripts/security-overrides.json` holds that section. The test lists those five lines and compares them with every line that the scan finds, so a sixth mention fails it until someone has read the line and listed it, and so does a listed line that is no longer there. `scripts/agents/sprint/` does read `openspec/changes/`, for sprint planning; the scan has left `scripts/agents/` out since the rule merged, because no deploy runs it.
- **A path can no longer join without the scan.** The scan's test now holds the eight patterns of `NO_DEPLOY` as they are written, so a ninth, or a changed one, fails it until the scan is brought up to date.
- **The review in "The rule" still holds.** Of the files that a deploy reads, five have changed since that review: the deploy workflow, in the name of one step; `package.json`, which gained the `openspec` script; `scripts/deploy-scope.mts`, which reads only the GitHub API; and the pin check with its override record, which no deploy runs. No script that the job "Export, check and deploy" runs has changed, and neither has the lockfile, so still none walks the root of the repository.
- **What it would have changed.** No decision: replayed read-only against the last 26 deploy runs on `main`, the script names the same commits and gives the same answer for each. Only run 309 has a commit that touches the folder, and it still deploys, for 10 files outside the list where the list on `main` counted 13.
- **Checks.** Each of 50 deliberate faults in the script failed at least one test, eight of them new: seven faults in the new pattern and a ninth pattern added without the scan. A planted mention of the folder failed the scan in each of eleven places that a deploy reads, two of them files whose own mentions are listed, and so did a path alias in `tsconfig.json` and a listed line that was renamed; a mention in a test file, one in `scripts/agents/` and the CLI's command in a script passed. Of the made-up changes to the real tree of `main`, a new change, a new change with `CLAUDE.md`, and an edited or a removed `openspec/config.yaml` now skip, and each deployed before; a change together with a source file, an edit to the manifest, the lockfile or a test of `tools/openspec/`, a new `openspec.yaml` at the root, and an edit to the CI workflow or to `package.json` still deploy.
- **Texts.** `CLAUDE.md` (the first rule under "Delivery"), `docs/releases.md`, and the line about deploys that `openspec/config.yaml` gives every change as context, which comes from `openspec.context` in `.agents/kit.json`.
- **The skip has run.** Run 308, of #1216 on 2026-12-26, was the first on GitHub to end without a deploy. The step answered that only documentation or the Dependabot settings had changed, 6 files against the commit that run 307 had put on the site; the job "Export, check and deploy" was skipped, the run ended green in 35 seconds, and the site kept its build.
- **Still deferred.** No merge of OpenSpec records alone has run on GitHub yet. The merge of this amendment deploys, because it changes the script and its test.

## Sprint records (2026-12-26): they reach `main` at each sprint close

The owner decided that the sprint records merge at each sprint close. Until now they waited on the `sprints` branch for the next batch of documentation that the owner approved: first because every merge deployed production, and after "Deploy scope" because every merge needs the owner's go-ahead.

- **The close opens the pull request.** Once `State: closed` is committed on the `sprints` branch, the close opens a pull request from that branch into `main` and asks the owner for the go-ahead to merge it when its checks have passed. Planning still reads the last close on the branch, so no sprint waits for that merge.
- **It needs no deploy of its own.** The pull request changes only `docs/sprints/`, which is documentation, so its merge ends without a deploy. When something else is not on the site yet, the merge deploys that, as any merge would.
- **Every merge still needs the owner's go-ahead.** The decision sets when the records merge. It lifts no approval: the close asks each time, and the permission prompt for the merge still appears. Other documentation changes still merge in batches.
- **The branch starts again.** GitHub deletes the head branch of a merged pull request in this repository, so after the merge `sprints` is created again from the latest `origin/main`.
- **Texts.** Four strings in `.agents/kit.json` (`scrum.releases`, the second line of `scrum.cadence`, `scrum.commitClose` and `scrum.folderNote`), rendered into the Scrum skill and `docs/sprints/README.md`, and the "Sprints" rule in `CLAUDE.md`. `scrum.releases` now also names the Dependabot settings, which the amendment above had left out of it.

### Earlier notes this section changes

- **Agent workflow, "Rules it carries from this repository":** the records no longer wait for a batch of documentation.
- **Agent workflow, "Notes for later stages":** the line "Merge the `sprints` branch only inside a batch of documentation that the owner approves" no longer holds. The condition it named, a deploy workflow that skips merges that touch no shipping path, has been met since "Deploy scope".
- **Deploy scope, "Earlier notes this section changes":** the decision that it left open is made.

## OpenSpec (2026-12-26): spec-driven changes and the pinned CLI

Nothing users see changes. This follows "Agent workflow (2026-12-25)" as its own pull request, because it adds a development tool with its own lockfile, and because it reverses a version 2 decision: Cutover X dropped OpenSpec. The agent workflow works without this section. It was written on 2026-12-25 and held until the owner asked for it; "Deploy scope", its amendment and "Sprint records" merged in between, and it is brought up to date with them.

### What it adds

| Part | Where | What it does |
| --- | --- | --- |
| Project configuration | `openspec/config.yaml` | The context and the rules every change follows. Rendered from `.agents/kit.json`, like the rest of the agent guidance |
| Specs and changes | `openspec/specs/`, `openspec/changes/` | Both start empty. A change holds its proposal, requirements, design and tasks; archiving it moves its requirements into the specs |
| Pinned CLI | `tools/openspec/`, the `openspec` script in `package.json` | `@fission-ai/openspec` 2.4.2 with its own `yarn.lock`, outside the workspaces and the app's dependencies. `yarn -s openspec <command>` runs that copy with telemetry and the update check off, and nothing installs OpenSpec globally |
| Generated skills | `.agents/skills/openspec*`, `.agents/skills/.openspec-target` | Seven skills that `openspec init --tools codex` wrote. They are generated: change project rules in the profile, never in these files |
| Agent type | `.claude/agents/spec-writer.md` | Writes and revises a change. It never edits code |
| CI job | "Validate OpenSpec" in `.github/workflows/ci.yml` | When a pull request or a push changes `openspec/`, `tools/openspec/`, `.agents/skills/` or the CI workflow, it installs the pinned CLI from its lockfile and runs `yarn test` in `tools/openspec`. Otherwise its steps are skipped and the job passes, as "Native crash guards" does |
| Updates | `.github/dependabot.yml` | A monthly entry for `/tools/openspec`. The manifest names one dependency, so a version update proposes only OpenSpec. The entry has no `allow` list, because one would also narrow security updates for what the lockfile holds below it |

A change that alters what users see on more than one platform, or the `/api/v2` contract, starts as an OpenSpec change. Routine fixes do not.

### The `tar` override

- OpenSpec depends on `skills` 1.10.1, which declares `tar ^7.5.22`, and every `tar` 7 release is inside recorded advisories: `yarn audit` in `tools/openspec` reported 22 before the override and none after it, over 61 packages.
- `tools/openspec/package.json` forces `tar` 8.1.9, the version `tools/eas-cli` already forces. The new `openspec` section of `scripts/security-overrides.json` records it with the 22 advisories and the consumer it forces, and `yarn check:pins` now reads `tools/openspec/package.json` as well.
- `tools/openspec/archive.test.mjs` runs the forced pair: it serves a skill archive from `127.0.0.1` and has `skills` download and extract it through `tar` 8.1.9, checks that a symbolic link in the archive is left out, and checks the file-count and size limits. OpenSpec itself hands `skills` a local folder and never reaches that path.
- `tests/scripts/security-overrides.test.mts` reads `tools/openspec/yarn.lock` without installing it: no locked version is inside a recorded advisory, and the dependencies that the lockfile resolves outside their declared range are exactly the recorded forces, whatever package they are.

### How the generated skills stay current

- `tools/openspec/generated.test.mjs` runs the pinned CLI with a throwaway home folder and a bare environment: `PATH`, the temporary folder and the few variables the test sets, so no token of the caller reaches the CLI. It checks that the CLI reports the pinned version, that every spec and change passes `validate --all --strict`, and that `update --force` leaves every tracked and untracked file of the working tree as it was. In the home folder the CLI writes its own settings and its list of projects, under `.config/openspec` and `.local/share/openspec`; the test fails on anything else there, and on any skill.
- OpenSpec 2.4.2 installs its skills in the home folder unless told otherwise. `openspec/config.yaml` ends with `skillsScope: project`, which keeps them in `.agents/skills/`.
- A Dependabot pull request moves only the pin and the lockfile. When the new release generates different skills, "Validate OpenSpec" fails until someone runs `yarn -s openspec update` on that branch and commits the result. When it moves `skills`, or changes what asks for `tar`, the `openspec` section of `scripts/security-overrides.json` changes in the same pull request, or "Typecheck and tests" fails.
- `tools/openspec/package.json` is where the version is pinned. The kit wrote it once and keeps only its `scripts` and `resolutions` in step with the profile, so a version change there needs no change to `.agents/kit.json` or to the lock, and `openspec.version` in the profile is only the version first written.

### Earlier notes this section changes

- **SPEC decision 12 and C6.8 item 3:** OpenSpec is back and starts empty. Version 1's `openspec/` stays in history at `v1-final`; nothing was restored from it.
- **Cutover X, "X: main-only paths":** `openspec/` exists again, as a new folder.
- **"Agent workflow (2026-12-25)":** its statement that OpenSpec is not part of the change ends here. Sprint planning now lists open changes from `openspec/changes/`.
- **CLAUDE.md, "Delivery":** CI has a sixth job. The deploy verifier accepts only a CI run that succeeded as a whole, so a failing "Validate OpenSpec" on `main` holds the production deploy. The job reaches the package registry only when a push changes an OpenSpec path, so it cannot hold a merge that touches none.
- **"Deploy scope (2026-12-26)":** `openspec/` and `tools/openspec/` are not on the list of paths that need no deploy. A merge of an OpenSpec change alone therefore deploys, although it changes no file that the site serves. The line about deploys that `openspec/config.yaml` gives every change as context says so. The owner added `openspec/` to the list on the day this merged, and that line now says that such a merge does not deploy (the [second amendment](#amendment-2026-12-28-the-openspec-folder-joins-the-list) to "Deploy scope").
- **"TS: what stays JavaScript":** the table gains `tools/openspec/*.test.mjs`, for the reason `tools/eas-cli/*.test.mjs` is there.

### Notes for later stages

- Branch protection still requires two checks by name. Adding "Validate OpenSpec" to them is a console change for the owner. Until then a pull request can merge while that job fails, and the push to `main` then holds its own deploy.
- A change to `.github/dependabot.yml` makes Dependabot evaluate every entry again, so updates that are not ignored and are past their cooldown are proposed again when this merges.
- Whether `openspec/` joins the paths that need no deploy was the owner's decision, as "Deploy scope" says of any addition. The owner made it on 2026-12-28, and the scan there covers the folder (the second amendment to "Deploy scope"). `tools/openspec/` is tooling with a lockfile, like `tools/eas-cli`, and stays off the list.
- `docs/v2/SPEC.md`, as amended by this file, stays the record of how version 2 was built. A change that contradicts it still adds a dated section here.
- The OpenSpec CLI keeps its settings and a list of the projects it has run in, in the home folder of the machine. The list holds paths only.

## Dependencies (2026-12-28): Sentry React Native 8.41.0 and purchases-js 1.84.2

Dependabot's #1219, finished on its own branch. Its CI failed only on the records that follow a package: the Expo dependency policy still named 8.40.2, and `public/licenses.html` was stale.

### Packages

| Package | From | To | Review |
| --- | --- | --- | --- |
| `@sentry/react-native` | 8.40.2 | 8.41.0 | The JavaScript SDK stays 10.78.2, which `@sentry/browser` matches on the web, so one `@sentry/core` is installed. sentry-android moves from 8.69.0 to 8.69.1 and the Android Gradle plugin from 6.29.0 to 6.30.0, whose auto-installation stays off. Its two features are options that are off unless the app sets them: Performance API spans, and WebView tracing (below). It also marks a JavaScript hard crash of an Android release build as a crash in the offline cache, so a startup crash is sent first on the next launch. |
| `@revenuecat/purchases-js` | 1.84.1 | 1.84.2 | Same dependencies, peers and entry points. The type declarations gain one internal field and a comment, so web checkout's calls keep their types. The lazy `Purchases` chunk of the web export grows by 490 bytes. |

- **Lockfile:** the entries of the two packages, `@sentry/expo-upload-sourcemaps` 8.41.0, which Sentry React Native pins, and the range of the `sentry` CLI, which was already 4.9.0. Each integrity value matches the registry's.
- **Version 2.0.3, version code 121,** because Sentry React Native carries native code. `yarn prebuild` under JDK 17 changes four lines of `android/`: `versionCode`, `versionName`, `expo_runtime_version` and the Sentry Android Gradle plugin, now 6.30.0.

### WebView tracing stays off

- From 8.41.0, Sentry's Metro configuration resolves every `react-native-webview` import on Android and iOS to a wrapper (`dist/js/tracing/reactNativeWebViewShim.js`), unless the configuration passes `includeWebViewTracing: false`. The wrapper renders the library's own WebView until `Sentry.init` receives `webViewTracing`, which the app never passes.
- `metro.config.cts` passes `includeWebViewTracing: false` all the same. The app's only WebView is the YouTube player, so its modules stay what they were, and no option set later can put a script into the player without a change to the Metro configuration as well.
- A test in `tests/plugins/metro-server-bundles.test.mts` resolves `react-native-webview` for Android and iOS and fails when the wrapper comes back: with Sentry's default restored it fails, and with the option it passes. The source map of the Android release bundle lists no `reactNativeWebViewShim` module.
- `docs/telemetry.md` records the setting. No data flow changes, so the privacy policy and the processing register stay as they are.

### Checks

- **Web export:** against an export of `main` (`2aed65e`), 82 of the 179 files without maps are byte-identical, and 94 more are identical once the build identifier, the version, three renamed chunks and Sentry's debug identifiers are set aside. Three differ: the two copies of the licenses page, and the `Purchases` chunk. The fixture export gives the same counts. Served locally, `/`, a movie page, `/plus` and `/settings/about` load in a headless browser with no failed request, exception or console error, and About shows 2.0.3.
- **Release APK:** `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` under JDK 17 with no `keystore.properties`, `SENTRY_DISABLE_AUTO_UPLOAD=true` and `EXPO_PUBLIC_ADMOB_MODE=test`. The debug key signs it (certificate SHA-1 `5e8f16062ea3cd2c4a0d547876baa6f38cabf625`), and the mapping task ends with "skipping upload". 42,298,136 bytes, 2.0.3 (121), target SDK 36. The other three ABIs were not built.
- **Merged manifest:** it differs from that of the release build of #1218's branch, which carries Sentry React Native 8.40.2, only in the version code and name. No build of `main` was made.
- **Offline emulators,** booted and cut off as in K4, both arm64-v8a. On each, with its data cleared, the app cold-starts with MainActivity focused and shows the 18+ welcome. After the welcome is confirmed, Home shows its offline state, and Search, Library, You and Home open in turn in the same process. Logcat has no `FATAL EXCEPTION` and no `ReactNativeJS` error, and the crash buffer is empty.
  - `Yify_V2_INT_API37`: cold starts of 1,024 to 1,116 ms over three boots, each the first app started after the boot.
  - `Yify_V2_INT_API25`: 609 to 888 ms.
  - The YouTube player was not opened, because the emulators are offline.

### Earlier notes this section changes

- **K4, packages:** `@sentry/react-native` is 8.41.0 (8.40.2 since #1211) and `@revenuecat/purchases-js` is 1.84.2.
- **K4, release build:** the Sentry Android Gradle plugin is 6.30.0.
- **SPEC C1.6 and C4.9:** `@sentry/react-native` is 8.41.0 and `@revenuecat/purchases-js` is 1.84.2.
- **"Dependencies (2026-12-24)", held:** Sentry React Native 8.41.0 is installed. It still pins the JavaScript SDK at 10.78.2, so `@sentry/browser` 11 stays held.

## Dependencies (2026-12-28): Gesture Handler 3.5.2 and Worklets 0.14.3; Reanimated 4.9 waits for Expo SDK 59

Dependabot's #1218 offered react-native-gesture-handler 3.5.2, react-native-reanimated 4.9.0 and react-native-worklets 0.15.0. Its install stopped at the Expo native patch guard, which requires Reanimated 4.8.1. The pull request, finished on Dependabot's branch, takes what Expo SDK 58 can build and holds the rest.

### Held: Reanimated 4.9 and Worklets 0.15, until Expo SDK 59

- **The two come together.** Reanimated 4.9.0 declares the peer `react-native-worklets` 0.15.x, where 4.8.1 declares 0.14.x.
- **Worklets 0.15 does not compile with SDK 58's native core.** Its `Common/cpp/worklets/Compat/StableApi.h` stops the compile of any library that includes it without declaring `WORKLETS_STABLE_API_TARGET`. In 0.14 the header asks nothing of the library. `expo-modules-core` 58.2.4 includes the header in `android/src/main/cpp/worklets/WorkletRuntimeInstaller.cpp` whenever Worklets is installed, and declares no target: `android/cmake/worklets.cmake` has no compile definition. SDK 59's core (59.0.6) declares `WORKLETS_STABLE_API_TARGET="0.14.0"` in that file and in its iOS adapter.
- **Demonstrated.** With Dependabot's three versions installed (its commit `5cc9f70`, without the install scripts), `./gradlew :expo-modules-core:buildCMakeRelWithDebInfo -PreactNativeArchitectures=arm64-v8a` under JDK 17 compiles Worklets 0.15.0 and then fails: all seven sources of Expo's `expo-modules-worklets` library stop at that `#error`, the only compiler error in the log. The same task passes with Worklets 0.14.3.
- **Upstream says the same.** The Reanimated 4.9.0 release notes: it "pairs with Worklets 0.15.x, which needs Gesture Handler 3.5.2 or newer (if you use version 3) and Expo SDK 59 or newer (if you use Expo)".
- **CI cannot show it.** No CI job compiles the app's native code. `NodesManager.kt` is byte-identical in 4.8.1 and 4.9.0, so the patch guard, which stopped the install, would accept 4.9.0 once its manifest named that version.
- **The hold.** `.github/dependabot.yml` ignores `react-native-reanimated` from 4.9.0 and `react-native-worklets` from 0.15.0, and `CLAUDE.md` names both. Lift them in the pull request that takes Expo SDK 59.

### Packages

| Package | From | To | Review |
| --- | --- | --- | --- |
| react-native-gesture-handler | 3.5.1 | 3.5.2 | Its `lib/` is byte-identical to 3.5.1's. Only its build files change: they declare the Worklets API target 0.14.0 that Worklets 0.15 demands, which no file of Worklets 0.14 reads. |
| react-native-worklets | 0.14.2 | 0.14.3 | The latest 0.14 release, so the group has nothing left to offer. It tightens how a worklet function is recognised: one C++ file (`Serializable.cpp`), three source files and the Oxc plugin's binaries, which the app does not load. Its `android/` folder, which the Reanimated lifecycle fixture compiles, its `StableApi.h`, its peers and its Babel plugin are byte-identical to 0.14.2's, so the tooling patch keeps its hashes and its six replacements. |

- **Lockfile:** two entries move, and each integrity value matches the registry's. Reanimated's entry does not change.
- **Version 2.0.4, version code 122,** because both packages carry native code. `yarn prebuild` under JDK 17 changes only `versionCode`, `versionName` and `expo_runtime_version`. 2.0.3 (121) is #1219's, the Sentry React Native update.

### Checks

- **Lifecycle fixture:** `node scripts/check-reanimated-lifecycle.mts` under JDK 17 passes its 23 installed cases and 10 upstream controls.
- **Web export,** the comparison that "Integration decisions" asks of a Gesture Handler or Worklets bump: against an export of `main` (`2aed65e`) with the same fixture data, 82 of the 179 files without maps are byte-identical, and 95 more are identical once the build identifier, the version, the renamed entry chunk and Sentry's debug identifiers are set aside. The two that differ are the two copies of the licenses page, so every prerendered page matches the base's. The export without fixture data gives the same counts. Served locally, `/`, a movie page, `/plus` and `/settings/about` load in a headless browser with no failed request, exception or console error, and About shows 2.0.4.
- **Release APK:** `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` under JDK 17 with no `keystore.properties`, `SENTRY_DISABLE_AUTO_UPLOAD=true` and `EXPO_PUBLIC_ADMOB_MODE=test`. The debug key signs it (certificate SHA-1 `5e8f16062ea3cd2c4a0d547876baa6f38cabf625`), and the mapping task ends with "skipping upload". 42,288,524 bytes, 2.0.4 (122), target SDK 36, with `libworklets.so`, `libreanimated.so`, `libgesturehandler.so` and Expo's `libexpo-modules-worklets.so`. The other three ABIs were not built.
- **Merged manifest:** it differs from that of the release build of #1219's branch, which carries Gesture Handler 3.5.1 and Worklets 0.14.2, only in the version code and name. No build of `main` was made.
- **Offline emulators,** booted and cut off as in K4, both arm64-v8a. On each, with its data cleared, the app cold-starts with MainActivity focused and shows the 18+ welcome. After the welcome is confirmed, Home shows its offline state, and Search, Library, You and Home open in turn in the same process. Logcat has no `FATAL EXCEPTION` and no `ReactNativeJS` error, and the crash buffer is empty.
  - `Yify_V2_INT_API37`: cold starts of 487 to 916 ms.
  - `Yify_V2_INT_API25`: 505 to 688 ms.
- **After #1219 merged,** the branch was rebased onto it (`e35213d`). The conflicts were the version lines and the end of this file, and `yarn prebuild` changes nothing after the resolution. The checks were repeated on that tree, which carries Sentry React Native 8.41.0 as well:
  - `yarn verify` passes with 2,906 tests, and the lifecycle fixture passes the same cases.
  - Against an export of `main` (`e35213d`), 82 of the 179 files without maps are byte-identical, and 95 more are identical once the build identifier, the version, the renamed entry chunk and Sentry's debug identifiers are set aside. The two that differ are the two copies of the licenses page, and the fixture export gives the same counts. Served locally, the same four pages load with no failed request, exception or console error, and About shows 2.0.4.
  - The release APK builds with the same command: 42,298,072 bytes, 2.0.4 (122), the same certificate. The source map of its JavaScript bundle lists no `reactNativeWebViewShim` module among 2,986.
  - On both offline emulators it cold-starts with MainActivity focused, shows the 18+ welcome and opens the four tabs in the same process, with no `FATAL EXCEPTION`, no `ReactNativeJS` error and an empty crash buffer.
  - Started in turn with the release build of #1219, whose tree is `main`'s, on a settled emulator, four times each, it takes 445 to 749 ms on `Yify_V2_INT_API37` against 374 to 536 ms, and 470 to 510 ms on `Yify_V2_INT_API25` against 494 to 680 ms. The walk's own first start on API 37 took 2,129 ms, while the host was also exporting the web build.

### Earlier notes this section changes

- **K4, packages:** react-native-gesture-handler is 3.5.2.
- **"Dependencies (2026-12-24)", packages:** react-native-worklets is 0.14.3.
- **SPEC A0 and B3.7:** react-native-worklets is 0.14.3 and react-native-gesture-handler 3.5.2.
