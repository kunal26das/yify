# Evidence

## Proposals and alerts, 2026-12-16

All eight proposals are based on `3c6d6c1`. Required CI at proposal time:

| PR | Change | Result |
| --- | --- | --- |
| #1121 | Expo SDK group, 12 updates to the Expo 58.1.0 cohort | Postinstall: `Expo compatibility requires expo@58.0.26; installed 58.1.0` |
| #1122 | React Native Firebase 27.1.1 → 27.2.0 (five modules), `firebase` 13.1.0 → 13.4.0 | `package.json dependencies.@react-native-firebase/app: expected "27.1.1", received "27.2.0".` |
| #1123 | `@sentry/react-native` 8.36.0 → 8.37.0, `@revenuecat/purchases-js` 1.78.0 → 1.79.0, `react-native-purchases` 11.0.4 → 12.0.0 | Doctor: `Unreviewed installed Expo dependency: @sentry/react-native@8.37.0; reviewed 8.36.0.` |
| #1124 | Babel 8.1.3 → 8.1.4 (root and `tooling/`), Electron 45.4.1 → 45.5.0, ESLint 10.16.0, expo-doctor 1.21.9 | Doctor: `Unreviewed installed Expo dependency: @babel/core@8.1.4; reviewed 8.1.3.` |
| #1125 | release `@types/react` 19.3.0 → 19.3.3 | Doctor: `Unreviewed Expo dependency: @sentry/react-native@8.36.0; expected ~8.28.1.` |
| #1126 | release `@types/node` 26.6.11, Electron 45.5.0 | Same as #1125 |
| #1127 | release cross-spawn 7.0.6 → 7.1.2 | Doctor (2026-12-05): `Unreviewed Expo dependency: @expo/ui@58.0.29; expected ~58.1.0.` |
| #1128 | root cross-spawn 7.0.6 → 7.1.2 | Same as #1127 |

GitHub reported 64 open Dependabot alerts from 38 advisories: tar (19 root, 23 release), websocket-driver (8), cross-spawn (2 per lockfile), ws (2 root, 1 release), glob, minimatch and node-forge (1 per lockfile) and terser (1 root). A re-fetch at 2026-12-15T21:26Z returned the same 64 alert numbers.

## Upstream review

- Expo's SDK 58 recommendations are Expo 58.1.3 and React Native 0.88.2, with modules core 58.2.2, CLI 58.1.25, Metro config 58.0.27 on Metro 0.88.2, Router 58.1.0, UI 58.1.2 and Screens 4.31.0. The guard review is in [the native-source guard notes](../../../patches/expo-native/README.md).
- React Native Firebase 27.2.0 moves the Android BoM to 35.2.0 and Firebase JavaScript to 13.3.0, both as exact dependencies; the Apple SDK stays 13.1.1. Its fixes cover Firestore and Functions error mapping, a Performance listener leak and Messaging and Analytics under Swift Package Manager.
- Sentry React Native 8.37.0 moves Android to 8.66.0 and Cocoa to 9.36.0, keeps the JavaScript SDK at 10.78.0 and still writes Gradle plugin 6.27.0.
- React Native Purchases 12.0.0 drops CocoaPods, requires PurchasesHybridCommon 21.0.0, which the CocoaPods trunk does not have, and tells CocoaPods projects to stay on 11.x. 11.1.1 carries purchases-hybrid-common 20.16.0. 11.0.5 stopped sending `DISABLED` for an unset entitlement verification mode, so the native default, `INFORMATIONAL`, would have applied.
- eas-cli 28.4.1, the newest release, still pins tar 7.5.22 and minimatch 5.1.9 exactly.

## Integration

The pins in `package.json`, `tooling/package.json` and `release/package.json` are exact. Postinstall reported `Expo RN 0.88.2 compatibility: 2 applied, 105 verified.`, verified the tooling compatibility layer and matched the Firebase policy. After deleting both `node_modules` directories, `yarn install --frozen-lockfile` in the root and in `release/` left `yarn.lock` at SHA-256 `2cac49bdf881f529d46663eb661a3c7623a4fc9fb8d5835859fc2e1f51014b7d` and `release/yarn.lock` at `e3c873b84c72ae0204e63264afad65c87ae1a01f476245efe0959f0ae006f4cf`.

All 103 guarded sources were compared with the published tarballs: 78 move to a new package version, 21 of them changed and were reviewed, and the rest are byte-identical. The modules-v2 compiler plugin JAR in 0.3.0 has the same SHA-256 as 0.2.7's.

`CI=1 EXPO_NO_GIT_STATUS=1 EXPO_UPDATE_CHANNEL=Production expo prebuild --platform android --no-install --clean` changed only `versionCode` 116, `versionName` 1.8.34 and `expo_runtime_version` 1.8.34, now written with `translatable="false"`. The iOS plists take only the generated version fields, as in earlier integrations.

## Security fixes

The branch lockfiles contain no version inside any alert's vulnerable range: recomputing each live alert's range against them gives 0 of 64, against `3c6d6c1` 64 of 64. Two independent lockfile scanners report 0 vulnerable entries on the branch and 15 on main. The per-advisory table and API review are in the [pin review](../../../docs/dependency-pin-review.md#16-december-2026-security-and-pin-review).

The overrides were exercised at runtime:

- Electron Builder 26.18.0 built the macOS arm64 DMG and zip with empty Electron and builder caches, downloading and extracting its icon, 7-Zip and dmgbuild bundles through tar 8.1.9. `hdiutil verify` accepted the DMG; the packaged Electron 45.5.0 read `app.asar`, whose six desktop files match the sources byte for byte, and `@electron/asar` 4.3.4 listed, stat-ed and extracted all 55,799 entries.
- Electron Rebuild 4.2.1 drove node-gyp 13.2.0 to download Electron 45.5.0's headers and build an N-API addon, which the packaged Electron loaded.
- EAS CLI 27.11.0's archive function packed a standalone clone of the branch through tar 8.1.9. The system `tar` extracted the same tree as EAS CLI's shallow project copy, apart from the copy's own Git metadata, and the same 1,416 entries, modes and contents as an archive of the same clone made with tar 7.5.23. The metadata lists the 1,162 tracked files. `eas build:inspect --stage archive` was not run: its archive stage only writes that shallow copy without `tar`, and from a worktree it would toggle `core.ignorecase` in the main checkout's shared Git configuration.
- faye-websocket 0.11.4 with websocket-driver 0.8.3, and ws 7.5.15 and 8.23.2 under React Native, Metro and Expo CLI, round-tripped text and binary frames; the release tests do the same for EAS CLI's ws 8.23.2 and load EAS logging, whose rimraf runs with `disableGlob`.
- terser 5.51.4 produced the same code, mappings, names and sources as 5.51.2 and dropped the input `sourcesContent`, which is the advisory fix. node-forge 1.4.5 computed the same certificate fingerprint as 1.4.3.

## Local checks

Exact pins, typecheck, `yarn test` (2,481 of 2,482 app tests with the existing artifact-dependent skip, plus 51 workspace tests), the update channel, the reviewed Expo doctor (eight reviewed deviations), both web export checks, the release console's frozen install, typecheck, 155 tests and build, and `openspec validate --all --strict` (22 of 22) pass. The Hosting export served by `expo serve` passed `check-web-preview.mjs`, and headless Edge with every non-local host blocked loaded Home, Movies and Shows through the local server's catalog routes with no page errors and no external deliveries.

## Android

A local release build (`assembleRelease` and `bundleRelease` for arm64-v8a, JDK 17, debug signing, compile-only init script with uploads disabled) passed. The APK (SHA-256 `3961f709d75eb56680aaf6a7ea710446a14ae7d8566b351843019b22048421ea`) and AAB (`22342ca6f73c4e0fbb18e599b59e0aba4994d74d5e52a4ff8cc3bc7dedd32f44`) report 1.8.34/116, runtime 1.8.34, the Production channel, an embedded bundle and the Android Debug certificate; `check-android-native-libs.mjs` passed with 37 compressed libraries and `extractNativeLibs=true`, and the R8 artifact test passed for both.

Read-only API 37 (16 KB pages) and API 25 emulators installed the APK, logged `Expo Modules v2 installed 3 module(s)` and showed MainActivity in 424 ms and 884 ms. Both passed the adult gate with analytics off, showed the offline state with networking disabled and kept consent across a cold start, with no crash or ANR. On API 37, Home loaded catalog data and artwork once Wi-Fi was on.

The emulator's HTTP proxy option did not carry Wi-Fi traffic, so the API 37 emulator was online without the intended host filter for about a minute, and the API 25 emulator for about a minute before the adult gate because `svc wifi disable` needs root on that image. In those windows the app checked for an update for runtime 1.8.34 (none exists), loaded the catalog and, on API 37, uploaded a batch of Firebase transport events. Sentry has no events or release for 1.8.34, and the API 25 Sentry outbox was empty with one Firebase transport event still queued.

## Not done here

No store build, submission, OTA update or deployment. iOS needs a CocoaPods regeneration and simulator builds before any iOS build or update for runtime 1.8.34.
