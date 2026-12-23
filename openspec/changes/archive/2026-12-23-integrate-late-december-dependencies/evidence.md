# Evidence

## Proposals, 2026-12-23

All seven proposals are based on `1ab29b3`. CI at proposal time:

| PR | Change | Result |
| --- | --- | --- |
| #1146 | setup-node v7.2.0, create-github-app-token v3.5.0, upload-pages-artifact v5.0.1 and auth `v3` (v3.1.0) in eight workflows | All checks passed |
| #1147 | EAS CLI 27.11.0 → 28.5.0 in `tools/eas-cli` | All checks passed, including its clean reinstall |
| #1148 | Expo SDK group, 14 updates: the 58.1.4 cohort, Gesture Handler 3.5.1, Reanimated 4.8.1, `@types/react` 19.3.4, React Native, Metro config and JS polyfills 0.89.1, React Native Web 0.22.0 | Postinstall: `Expo compatibility requires react-native@0.88.2; installed 0.89.1` |
| #1149 | `firebase` 13.3.0 → 13.5.1 | `package.json dependencies.firebase: expected "13.3.0", received "13.5.1".` |
| #1150 | Sentry 8.40.1, RevenueCat web 1.84.1, expo-in-app-updates 0.14.0, Google Mobile Ads 17.6.1, React Native Purchases 12.4.0 | Tests: the Sentry consent fixture throws `SyntaxError: Unexpected token 'typeof'`, and `purchases_error_code: 43` is dropped from a monitoring payload; the HSDP check's prebuild changes `android/build.gradle` |
| #1151 | Babel 8.1.9 with four presets and plugins, Electron 45.8.2, ESLint 10.17.0, eslint-import-resolver-typescript 4.4.6, TypeScript 7.1.2 | Doctor: `Unreviewed installed Expo dependency: @babel/core@8.1.9; reviewed 8.1.4.` |
| #1152 | jose 6.2.18 → 6.3.1 | Required checks passed |

Dependabot's root clean reinstall failed on #1148–#1152 with `Invariant Violation: should have a resolved reference`; the [pin review](../../../docs/dependency-pin-review.md#23-december-2026-dependency-integration-review) explains the cause. GitHub reported no open Dependabot alerts.

## Upstream review

- Each action SHA is the commit of the tag its comment names; `google-github-actions/auth`'s `v3` tag points at v3.1.0. Two setup-node pins, in the compile-only QA and HSDP workflows, had no version comment before and keep none; they are the same v7.2.0 commit.
- EAS CLI 28.0.0's only breaking change makes `eas whoami` and `eas account:view` reject unknown flags and extra arguments, and 28.1.0 to 28.5.0 have none. `eas deploy` keeps `--export-dir`, `--environment`, `--non-interactive`, `--json` and `--prod`.
- Expo 58.1.5, published on 22 December, recommends UI ~58.2.1 and React Native Web ~0.21.4 and keeps React Native 0.88.2, Reanimated 4.7.1 and Worklets 0.13.3. Main's online doctor rejected `@expo/ui@58.2.0; expected ~58.2.1`. Expo SDK 59 is published under the `next` tag only.
- React Native Web 0.22.0 is a breaking release: it is ESM-only, requires React 19, raises its browser targets, changes `Text`, `onLayout` and `TextInput` behaviour and removes components and APIs.
- React Native Firebase 27.2.0, the latest release, declares exactly Firebase JavaScript 13.3.0.
- React Native Purchases 12.5.0 is now `latest`, and the package's `hotfix` tag points at 11.1.1. Version 12 drops CocoaPods, and the RNPurchases 12.4.0 podspec requires PurchasesHybridCommon 21.12.0, while the CocoaPods trunk's newest is 20.16.0. Its TypeScript layer, purchases-typescript-internal 21.12.0, adds error code 43.
- Sentry React Native 8.38.0 to 8.40.1 move Android to 8.69.0, Cocoa to 9.37.0, the JavaScript SDK to 10.78.2 and the Gradle plugin to 6.29.0, keep CLI 3.8.2 and add the optional CLI v4 package, which runs only with `SENTRY_CLI_V4=1`. Long-task warning events need `captureThresholdMs` and JS hang reports need `enableJsHangTracking`; the app sets neither. Errors with a linked cause and Hermes internal frames may group into new issues.
- Reanimated 4.8.1 fixes Android crashes and freezes when views change inside an event, a UI/JS thread race, event-handler registration and `scrollViewOffset` tracking, and adds missing files to `sideEffects`. Gesture Handler 3.5.1 fixes detached and recycled iOS recognizers, worklet callbacks after `enabled` turns off, the Android keyboard after a dropped press and web pointer cases, and declares `sideEffects`.
- Google Mobile Ads 17.5.0 to 17.6.1 add Picture-in-Picture, swipeable interstitial and next-gen icon ads, port the Android consent module to a TurboModule spec, handle missing consent purposes, restore iOS native ad taps, ship an iOS privacy manifest, support AGP 9's built-in Kotlin and build their committed codegen on React Native 0.89. iOS GMA moves from 13.10.0 to 13.13.0 and the next-gen Android SDK from 1.5.0 to 1.7.0, which the app's default classic backend does not use. Android GMA 25.5.0 and UMP 4.0.0 are unchanged, so the UMP metrics check in CI still covers the shipped UMP.
- expo-in-app-updates 0.14.0 adds an `autoComplete` option (default on), `completeUpdate()` and `readyToInstall`, without breaking changes.
- RevenueCat web 1.80.0 to 1.84.1 add paywall flow events and external checkouts, fix checkout strings and Stripe card declines, and from 1.84.0 require localized withdrawal consent in checkout. jose 6.2.19 rejects a boxed audience option, 6.3.0 adds raw public-key and seed imports and SHA-3 thumbprints, and 6.3.1 isolates key resolver inputs; the subscriber identity verifier passes its tests.

## Integration

The pins in `package.json`, `crashreporting/package.json`, `tooling/package.json` and `tools/eas-cli/package.json` are exact. Installing the branch reported `Expo RN 0.88.2 compatibility: 2 applied, 105 verified.`, verified the tooling compatibility layer and matched the Firebase policy. Later frozen installs reported `0 applied, 105 verified.` over the patched tree and leave `yarn.lock` at SHA-256 `359a0af93c8a079bc3bc9d4e1144fd11a8cb191a8d21867e029666f090dddcef` and `tools/eas-cli/yarn.lock` at `3e57ce1ebaaa68541d62f0867b7d2e5235df3a47f00aa8a6b82ae55ab8ee84af`. In the root lockfile 128 packages change version; `sentry` 4.9.0, `@sentry/cli-sqlite-wasm` and `node-sqlite3-wasm` 0.8.59 and TypeScript's optional Android binary are new, and the stale duplicate entries for `@types/react`, get-tsconfig, napi-postinstall and unrs-resolver are merged as in the proposals. In the EAS lockfile only EAS CLI's seven packages change.

All 105 guarded targets were compared with the published tarballs, whose integrity matched the registry and the lockfile: 44 keep their package version, 61 move, 52 of those are byte-identical and 9 changed. The changed ones are UI's and modules core's Gradle files (version strings), autolinking's precompiled-module script (keeps the build-configuration marker in `preserve_paths`), modules core's SwiftUI host (cancels touches of the scroll views above it), Expo's bundled recommendations, Reanimated's `NativeProxy.kt`, `NativeProxy.cpp` and `ReanimatedModuleProxy.cpp` (deferred layout operations, a flush entry point and the animation-backend switch, off by default) and the patched `NodesManager.kt`. The [guard notes](../../../patches/expo-native/README.md) describe them.

`reanimated-nodes-lifecycle.patch` applied to the pristine 4.8.1 NodesManager (`de8e3dcb…`) produces `9e6c32e0…`. On macOS with JDK 17, `scripts/check-reanimated-lifecycle.mjs` passes all 23 installed cases and all 10 unpatched-4.8.1 controls; in the direct-window control, unmodified 4.8.1 requests a draw pass during teardown and the patched source does not. Modules core 58.2.4 keeps the modules-v2 runtime and Gradle plugin at 0.3.0 and Pika at 1.1.0, so the compile-only toolchain keeps its Kotlin compiler plugin pins; its audited Expo version moves to 58.1.5.

`CI=1 EXPO_NO_GIT_STATUS=1 EXPO_UPDATE_CHANNEL=Production expo prebuild --platform android --no-install --clean` changed only `versionCode` 117, `versionName` 1.8.35, `expo_runtime_version` 1.8.35 and the Sentry Android Gradle plugin, 6.27.0 to 6.29.0. The iOS plists take only the generated version fields; the iOS prebuild also drops `RCTNewArchEnabled` from `Info.plist` and deletes the committed CocoaPods output, which is kept, as in earlier integrations.

## Security

No Dependabot alert was open before the integration. The 1,243 package names in both branch lockfiles, with every locked version, were checked against npm's bulk advisory endpoint and against the 327 reviewed npm advisories GitHub has updated since 20 November. The only match, on the branch and on main alike, is GHSA-rwwr-mcmf-whxp against plist 3.1.0 and 3.1.1, which matches by range only; its alerts are already closed. No override is added or changed.

## Local checks

On the final source: exact pins; typecheck; `yarn test` (2,463 of 2,464 app tests with the existing artifact-dependent skip, plus 51 workspace tests); the update channel; the online Expo doctor, which passes with its eight reviewed deviations (Sentry, React and React DOM, Gesture Handler, Reanimated, Worklets, Babel and TypeScript); both web exports and their checks; `yarn --cwd tools/eas-cli test` (31 tests) and `scripts/eas.sh --version` (`eas-cli/28.5.0`); and `openspec validate --all --strict`. The local dependency watch reports 50 findings, against 52 on main; none is new.

`yarn lint` still reports the existing findings; it is not a required gate.

## Android

A local release build (`assembleRelease` and `bundleRelease` for arm64-v8a, JDK 17, debug signing, compile-only init script with uploads disabled) passed with Kotlin 2.4.20 and R8 9.2.14; the Sentry and Crashlytics upload tasks were skipped. The APK (SHA-256 `35f920603baddf959d7ef9d98ce62b43542818bc09c8a4305a7bb51ecf4b8805`) and AAB (`48da1724d633e4c2f388dd3e77acdd456d3aacafb8d1bf52ded35be27d86c7ff`) report 1.8.35/117, runtime 1.8.35, the Production channel, an embedded bundle and the Android Debug certificate. The R8 artifact test passed for both. `check-android-native-libs.mjs` passed on the APK and on the base and arm64-v8a split APKs of each of the three variants that bundletool 1.18.3 built from the AAB: 37 compressed libraries in the split, none in the base, and `extractNativeLibs=true`.

Throwaway API 37 (16 KB pages) and API 25 emulators started with the required flags, including `-dns-server 127.0.0.1`. On API 37, `-feature -Wifi` and `restrict=on` did not stop Wi-Fi traffic: before anything was installed, raw-IP TCP connections and ICMP reached outside hosts, while name lookups failed. Airplane mode, Wi-Fi off and mobile data off then blocked all of it, and only then was the app installed. On API 25, outside and host connections failed with `No route to host` from boot, and lookups failed. On each emulator the APK and then the split set were installed fresh and cold-started with `am start`: MainActivity showed in 883 ms (APK) and 1,198 ms (split set) on API 37 and in 1,334 ms and 493 ms on API 25, logging `Expo Modules v2 installed 3 module(s)`. The APK passed the adult gate with analytics off, showed the offline state and, after a force-stop, cold-started without the gate. API 25 extracted the 37 libraries of the split set. Neither the main log nor the crash buffer has a FATAL, ANR or fatal signal. Apart from expected offline failures and system services, the app's only errors are the two non-fatal API 25 errors recorded on 22 December: a React Native soft exception for a window focus change before the React context is ready, and expo-background-task's `MissingAppScopeKey`; that package's Android sources are unchanged from 58.0.14 to 58.0.16 apart from new WorkManager keep rules.

## Web preview

`expo serve dist-hosting` served the Hosting export. `check-web-preview.mjs` against it failed all three runs at `/api/catalog/shows` with HTTP 502, after the HTML routes and the movies catalog passed, because this network's DNS resolver blocks the EZTV host, so the local server cannot reach it; the deployed Hosting API returns 200 for the same route. Through a same-origin proxy that sends only the shows and episodes routes to the deployed Hosting API, the preflight passed. Headless Edge, with a throwaway profile, every non-local host left unresolved from launch and every non-local request failed through DevTools before the first navigation, passed the adult gate with analytics off and rendered Home, Movies and Shows from the catalog routes at 1280 and 390 px, with no page exceptions and no failed local requests. Every outside request was blocked: catalog artwork, TMDB enrichment, and Sentry envelopes for the handled `api.tmdb.find failed (request_failed)` errors that the blocked TMDB requests caused. Nothing was delivered.

## Not done here

No store build, submission, OTA update or deployment. iOS needs a CocoaPods regeneration and simulator builds before any iOS build or update for runtime 1.8.35.
