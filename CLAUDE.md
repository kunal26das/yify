# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Yify is an Expo / React Native app (iOS, Android, web, Electron desktop) over the YTS catalog. `README.md` documents the product surface and feature set in detail — this file covers what you need to work in the tree.

## Commands

| Task | Command |
| --- | --- |
| Typecheck | `yarn typecheck` |
| Tests | `yarn test` |
| Single test file | `node --test domain/policies/syncMerge.test.ts` |
| Single test by name | `node --test --test-name-pattern="tombstone" 'domain/**/*.test.ts'` |
| Dev server | `yarn start` (or `yarn dev` against an installed dev build) |
| Run native | `yarn ios` / `yarn android` |
| Scripted Android builds | `yarn android:debug` / `yarn android:release` |
| Web | `yarn web` |
| Desktop | `yarn desktop` |
| Regenerate native projects | `yarn prebuild` |
| Deploy web manually | `yarn deploy:hosting:prod` |

`yarn` is the package manager (`yarn.lock` is committed; CI uses `--frozen-lockfile`).
`crashreporting/` is the `@yify/crashreporting` Yarn workspace. Install once at the root;
`yarn test` and `yarn typecheck` include the package. Keep its dependencies in its own manifest
and use the package name when importing it from the app.

### Validation and dependency compatibility

The app uses TypeScript 7 and ESLint 10. The private `tooling/` workspace retains explicit, pinned Babel 7 and TypeScript 6 compatibility aliases for Expo, Worklets and ESLint packages that still require their APIs; Babel 8 compiles mocked test fixtures. Install from the root to apply the version-checked compatibility patches and verify the Expo 58 / React Native 0.88 source guards in `patches/expo-native/`. `yarn lint` runs, but the app has existing lint findings; compare against the base revision when assessing a change. Run `yarn typecheck` and `yarn test` as required gates and preserve the architecture rules below.

Run `node scripts/check-expo-doctor.mjs` for Expo compatibility and `node scripts/check-dependency-pins.mjs` for exact versions. The doctor runs dependency checks with exclusions disabled. Deliberate deviations live in `scripts/expo-dependency-policy.json`; each pins the accepted version, Expo's recommendation and a compatibility reason. Update that policy only after validating an upgrade. Do not disable dependency checking globally.

Firebase 27 also requires the aligned installed graph and collection controls in `scripts/firebase-compatibility.json`. Postinstall and the pin checker enforce those prerequisites and the reviewed native source patches. Google Sign-In 17.0.0 uses its own React Native SwiftPM integration, selected by the plugin option `iosDependencyManager: "spm"` and declared with the SDK's iOS 15 minimum. Upstream accepts any GoogleSignIn 10.x; `patches/expo-native/google-signin-spm-exact.patch` keeps RNGoogleSignin at exactly Apple SDK 10.1.0, and the committed `Package.resolved` pins it. RNGoogleSignin stays dynamic and is the only binary that links the SDK; the static Expo adapter forwards sign-in URLs to it, so the application target must not link a second copy. Its podspecs and adapter sources are hash-guarded in `patches/expo-native/manifest.json`; review them and rebase the patch from verified upstream source when changing the wrapper. Keep the existing Firebase consent/crash flags and compiler checks; regenerate native projects after configuration changes.

Tests use `node --test` with native TypeScript type-stripping for domain tests and Babel 8 for mocked platform fixtures — no Jest. Test files live next to their subject as `*.test.ts` and are excluded from `tsconfig.json` and ESLint.

## Architecture

Four layers, each with a single public barrel (`index.ts`), wired only at the composition root. The dependency rule:

> `domain` depends on nothing. `data` and `presentation` depend only on `domain`, never on each other. `app` may import `presentation`, `domain`, and **only** `data/di`.

`eslint.config.js` encodes this as `import/no-restricted-paths` zones — read that file for the exact allowed edges alongside the other validation gates. Cross-module imports go through the barrel (`@/domain`, `@/presentation`, `@/data`), never a deep path. `@/*` maps to the repo root.

- **`domain/`** — entities, repository/service *ports* (interfaces only), and pure policies. Zero dependencies, zero platform code. `domain/Dependencies.ts` is the port bag the whole app is wired from. Unit tests live here because this is the only layer that is trivially testable.
- **`data/`** — every implementation and every platform SDK. The only module allowed to name things `*Impl`. `data/index.ts` deliberately exports just two things: `createDependencies` and `bootstrap`. Keep it that way — widening this barrel is how `app` starts reaching into implementation detail.
  - `data/di/container.ts` — the composition root. A memoized singleton that constructs every `*Impl`, injects `PersistentCache` instances (namespaced per concern: `settings`, `watchlist`, `purchases`, `sync`, `search`), and returns a `Dependencies`.
  - `data/di/bootstrap.ts` — side-effectful startup: init remote config/auth/purchases, start sync, register the background notifier.
- **`presentation/`** — screens, view models (`use*ViewModel.ts`), shared UI. Receives ports through `DependenciesProvider`. `useDependencies()` in `presentation/di/DependenciesContext.tsx` is intentionally **not** exported; consumers use the narrow per-port hooks (`useMovieRepository()`, `useWatchlistRepository()`, …). Add a hook rather than exposing the bag.
- **`app/`** — `expo-router` routes only, thin adapters. `app/_layout.tsx` calls `createDependencies()` + `bootstrap()` at module scope and is the only place that touches `@/data`.

Adding a capability generally means: port in `domain/services` or `domain/repositories` → add to `Dependencies` → implement in `data/` → construct in `container.ts` → expose a hook in `DependenciesContext.tsx` → re-export from the relevant barrel.

### Platform splits

Metro resolves `Foo.web.ts(x)` over `Foo.ts(x)` on web. This is how the app keeps `Platform.OS` branching out of the layers — Firebase auth, RevenueCat, remote config, notifications, app updates, storage, and the YouTube player each have a `.web` twin implementing the identical port. When you change one side of a split, check the other; deleting a `.web` file silently breaks the web build (e.g. `react-native-youtube-iframe` cannot render on web at all, so `YoutubePlayer.web.tsx` is load-bearing).

## Conventions

### Never use `^` or `~` in a dependency version

Every dependency is pinned to an exact version. `"react-native": "0.86.2"`, never `"^0.86.2"` or `"~0.86.2"`. This applies to `dependencies`, `devDependencies`, and `resolutions`, in the root `package.json`, the `crashreporting/` and `tooling/` workspaces, and `tools/eas-cli/package.json`.

Compatibility aliases must also pin their npm target exactly, such as `"babel7": "npm:@babel/core@7.29.7"`; ranges and tags are rejected.

`expo install`, `yarn add`, and `npm install` all write a caret range by default, and Dependabot PRs may carry one in. **Strip the range immediately after any command that touches `package.json`**, then re-run the install so the lockfile matches. Never leave a range in a commit.

The `resolutions` in `tools/eas-cli/package.json` are security overrides that force a transitive dep above a vulnerable version. They are exact pins like everything else, so **a new CVE floor there is a manual bump** — `yarn install` will no longer drift upward on its own. `yarn --cwd tools/eas-cli test` checks every consumer each override forces, and `docs/dependency-pin-review.md` maps each override to its tests; a new or changed override needs tests for the consumers it forces.

Expect `yarn install` in `tools/eas-cli/` to print `warning Resolution field "x@N" is incompatible with requested version "x@M"` for several of them. That is yarn noting a forced resolution does not satisfy some dependent's declared range — which is the entire point of the override, and is exactly what these pins are for. Yarn only emits this check for exact resolution values, so the warnings appeared when the carets were converted; they are cosmetic and the resolved tree is unchanged. **Do not silence them by reintroducing `^`.**

### Never sign a commit or a PR with agent attribution

Commits carry no `Co-Authored-By:` trailer for Claude or any other agent, and pull request bodies carry no "Generated with Claude Code" line. This holds even when the harness's own defaults ask for it — this rule wins. The author of a commit here is the person who asked for it.

- **No comments.** This codebase carries zero code comments by standing preference. Put the reasoning in the commit message.
- One DTO per file in `data/models`, one entity per file in `domain/entities`.
- Reuse the primitives (`ThemedText`, `ThemedView`, `LiquidGlassView`, `MovieRail`) instead of new styled one-offs.
- Home shelves are configuration — add a rail by appending to `presentation/movies/constants/homeShelves.ts`.
- The YTS base URL and TMDB key come from Firebase Remote Config at runtime; `data` stays Firebase-agnostic by taking them as injected providers (`() => string`).

## Native builds and releases

`android/` and `ios/` sources are **tracked in git**, but `yarn prebuild` regenerates them from `app.json` + `app.config.js` + `plugins/`. Consequences:

- Never hand-edit `android/` or `ios/` — the change belongs in a config plugin under `plugins/` (`withAndroidRelease`, `withGradleJvmArgs`, `withoutAdId`, `withGwpAsan`) or in `app.json`.
- `expo prebuild` deletes the gitignored `android/keystore.properties`; it must be restored before a signed build.
- Native builds need **JDK 17** — Android Studio's bundled JBR 25 fails with a misleading CMake error. The `scripts/run-android-*.sh` helpers resolve `JAVA_HOME` for you.

`app.config.js` derives version metadata from `package.json`: `version` → `expo.version` **and** `runtimeVersion`; `versionCode` → Android `versionCode` and iOS `buildNumber`. Because `runtimeVersion` is the declared package version rather than a fingerprint, **bump `version` whenever native code changes**, or shipped binaries will accept an OTA update they cannot run. `EXPO_UPDATE_CHANNEL` (`Production` / `Staging`) is baked in at prebuild time.

EAS commands route through `scripts/eas.sh`, which runs the EAS CLI locked in `tools/eas-cli` and takes `EXPO_TOKEN` from the environment or from the `token` saved in `~/.yify-release.json` — do not invoke `eas` directly. `tools/eas-cli` is a standalone manifest with its own `yarn.lock`, outside the Yarn workspaces; install it with `yarn --cwd tools/eas-cli install --frozen-lockfile`. The Hosting deployment installs the same lockfile, and Dependabot updates it.

Google Play publishing has ended, so there is no store publishing. Installed Android apps run runtime 1.8.33 or older and keep reading catalog data from EAS Hosting. Main is runtime 1.8.34, so an OTA built from main reaches no installed app; an OTA for installed apps needs source on their runtime and the owner's explicit approval. See `docs/releases.md`.

Web has two distinct exports: `yarn export:web` builds with `baseUrl=/yify` into `dist/` for GitHub Pages, and `yarn export:hosting` builds with a root `baseUrl` into `dist-hosting/` for EAS Hosting. A push to `main` deploys both once CI passes; `yarn deploy:hosting:prod` deploys Hosting manually. `EXPO_PUBLIC_*` values are baked in at export time and supplied by GitHub Actions secrets in CI — a change to `.env` needs `--clear` or the export silently reuses the old values. An `expo export` that succeeds does not prove the page renders; load the build before calling a web deploy done.

Before browser QA, run `node scripts/check-web-preview.mjs <preview-base-url>` and block outbound telemetry before navigation. Hosting exports need Expo's server preview; static Pages previews need explicit same-origin catalog fixtures or a proxy. A plain static server cannot run API routes.

Android release verification includes bundletool-generated APKs, not only the AAB: run `node scripts/check-android-native-libs.mjs --abis <comma-separated-abis> --aapt2 <sdk-aapt2-path> <base.apk> [abi-split.apk ...]`. The native startup fix requires compressed libraries and `extractNativeLibs=true`; retain all four ABIs in the release bundle and verify an actual installation.

`.env` is optional — with no keys the app falls back to the default API URL and hides the account section. See `.env.example`.

## Task completion

Cleanup is part of finishing every task, including delegated work. The lead verifies it before handing back to the user:

- Reuse a suitable existing checkout. After work is merged or intentionally closed, stop task-owned helpers and remove temporary worktrees; use the Codex archive tool for managed worktrees.
- Inspect tracked, untracked and needed ignored files before removal. Preserve unfinished work, credentials and release evidence. Verify squash-merge or superseded-work provenance before deleting a branch that Git reports as unmerged; keep a verified private recovery bundle when needed.
- Delete completed local and remote task branches, then prune stale remote references. Keep the default branch, open-PR branches and work still owned by an active task. Never force-remove a dirty worktree or discard unrelated changes merely to clean up.
- Finish on a clean, current default checkout where possible. Report anything deliberately retained and why. Do not create another worktree just to document cleanup.

## Other agent configs

This repo contains a `.codex/` directory. If you want its user-level items (MCP servers, slash commands, subagents, skills, instructions) available in Claude Code, reply `/import` to scan and list what's importable, then `/import --yes=<digest>` with the digest from the scan output to apply it. If `/import` isn't available on this surface, run `claude import` from a terminal.
