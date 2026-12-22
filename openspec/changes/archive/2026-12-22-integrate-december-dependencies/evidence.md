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

- Expo's SDK 58 recommendations are Expo 58.1.3 and React Native 0.88.2, with modules core 58.2.2, CLI 58.1.25, Metro config 58.0.27 on Metro 0.88.2, Router 58.1.0, UI 58.1.2 and Screens 4.31.0. The guard review is in [the native-source guard notes](../../../../patches/expo-native/README.md).
- React Native Firebase 27.2.0 moves the Android BoM to 35.2.0 and Firebase JavaScript to 13.3.0, both as exact dependencies; the Apple SDK stays 13.1.1. Its fixes cover Firestore and Functions error mapping, a Performance listener leak and Messaging and Analytics under Swift Package Manager.
- Sentry React Native 8.37.0 moves Android to 8.66.0 and Cocoa to 9.36.0, keeps the JavaScript SDK at 10.78.0 and still writes Gradle plugin 6.27.0.
- React Native Purchases 12.0.0 drops CocoaPods, requires PurchasesHybridCommon 21.0.0, which the CocoaPods trunk does not have, and tells CocoaPods projects to stay on 11.x. 11.1.1 carries purchases-hybrid-common 20.16.0. 11.0.5 stopped sending `DISABLED` for an unset entitlement verification mode, so the native default, `INFORMATIONAL`, would have applied.
- eas-cli 28.4.1, the newest release, still pins tar 7.5.22 and minimatch 5.1.9 exactly.

## Integration

The pins in `package.json`, `tooling/package.json` and `release/package.json` are exact. Postinstall reported `Expo RN 0.88.2 compatibility: 2 applied, 105 verified.`, verified the tooling compatibility layer and matched the Firebase policy. After deleting both `node_modules` directories, `yarn install --frozen-lockfile` in the root and in `release/` left `yarn.lock` at SHA-256 `2cac49bdf881f529d46663eb661a3c7623a4fc9fb8d5835859fc2e1f51014b7d` and `release/yarn.lock` at `e3c873b84c72ae0204e63264afad65c87ae1a01f476245efe0959f0ae006f4cf`.

All 103 guarded sources were compared with the published tarballs: 78 move to a new package version, 21 of them changed and were reviewed, and the rest are byte-identical. The modules-v2 compiler plugin JAR in 0.3.0 has the same SHA-256 as 0.2.7's.

`CI=1 EXPO_NO_GIT_STATUS=1 EXPO_UPDATE_CHANNEL=Production expo prebuild --platform android --no-install --clean` changed only `versionCode` 116, `versionName` 1.8.34 and `expo_runtime_version` 1.8.34, now written with `translatable="false"`. The iOS plists take only the generated version fields, as in earlier integrations.

## Security fixes

The branch lockfiles contain no version inside any alert's vulnerable range: recomputing each live alert's range against them gives 0 of 64, against `3c6d6c1` 64 of 64. Two independent lockfile scanners report 0 vulnerable entries on the branch and 15 on main. The per-advisory table and API review are in the [pin review](../../../../docs/dependency-pin-review.md#16-december-2026-security-and-pin-review).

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

## Follow-up, 2026-12-22

GitHub opened alerts #225 and #226 on 16 December for [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6), a ReDoS in semver's range parsing, so the change covers 66 alerts from 39 advisories against nine packages. On 21 December GitHub narrowed the glob advisory to 14.0.0 to 14.0.5 and withdrew its two alerts, which leaves 64 open. It also revised the plist advisory that day and dismissed its one root alert automatically.

| Lockfile | Copy | Declared by | Now | Through |
| --- | --- | --- | --- | --- |
| root | 5.7.2 | tiny-async-pool, `^5.5.0` | 5.7.3 | re-resolved lock entry |
| root | 6.3.1 | `^6.2.0` and `^6.3.1` | 6.3.2 | re-resolved lock entry |
| root | 7.8.5 | `^7.1.3` to `^7.7.4` | 7.8.6 | re-resolved lock entry |
| root | 7.7.4 | `app-builder-lib` 26.18.0, `~7.7.3` | 7.8.6 | `**/app-builder-lib/semver` |
| release | 7.5.2 | `@expo/eas-json` 27.11.0, exactly | 7.8.6 | `**/@expo/eas-json/semver` |
| release | 7.5.4 | EAS CLI 27.11.0, exactly | 7.8.6 | `**/eas-cli/semver` |

7.8.6 is the newest 7.x release. The root lockfile changes only those semver entries, and the release lockfile also drops lru-cache 6 and yallist 4. The pin review lists the release notes read between 7.5.2 and 7.8.6 and the ranges and versions the three consumers parse. None of them sets `includePrerelease`, and for each replaced copy and its replacement, 3,309 range strings and 671 versions give the same results; the only difference the comparison finds is `1.x.3`, which 7.8.4 rejects and no consumer parses.

The release glob override is now `**/mv/rimraf/glob`, so it applies only to the rimraf 2.4.5 under bunyan's mv. A reinstall from scratch leaves `release/yarn.lock` byte-identical, and that rimraf still gets glob 15.0.5.

The EAS archive test makes a fixture directory read-only (0555) before EAS CLI's `makeProjectTarballAsync` copies it, checks that the copy kept the mode, and asserts that the archive holds the directory as 0755; it no longer calls tar itself. Tar 8 write entries have no `stat`, so EAS CLI's `onWriteEntry` hook no longer sets the write bit, and `portable: true` in the same call does: with `portable: false`, tar 8.1.9 archives the directory as 0555.

The revised plist advisory lists plist before 5.0.1, which matches the 3.x copies by range only. The flaw is in the binary parser that plist added in 5.0.0, and 3.x parses only XML, so the copies stay on 3.x, as the pin review explains.

Recomputing each of the 64 open alerts against the committed lockfiles matches 0 on this head, 2 (the semver alerts) on `d92da44` and 64 on `3c6d6c1`. Neither lockfile has a version inside the full GitHub records of the 39 advisories, and of the 241 npm advisories updated since 1 December only the plist advisory matches.

### Expo 58.1.4's recommendations

Expo 58.1.4, published on 16 December after the last CI run, moved SDK 58's recommendations, and the online doctor rejected two of them: `Unreviewed Expo dependency: @expo/ui@58.1.2; expected ~58.2.0.` and `Unreviewed Expo dependency: react-native-worklets@0.14.0; expected 0.13.3.` The other moves are patch releases inside installed minors (Expo itself, expo-background-task, expo-blur, expo-notifications, Expo Router, expo-task-manager and expo-updates), which the reviewed doctor lists for the next coordinated update; they stay.

UI moves to 58.2.0, the newest 58.2 release. Nothing imports it; it stays for retained Compose work. It uses no new modules-core API, so Expo 58.1.3 and modules core 58.2.2 stay. Its only changed guard is `android/build.gradle`: the version strings and `androidx.activity:activity-compose` 1.10.1 for the new Compose `BackHandler` view. Between the release runtime classpaths before and after, the only change is `androidx.activity`, `activity-ktx` and `activity-compose` moving from 1.8.2 to 1.10.1; the [guard notes](../../../../patches/expo-native/README.md) summarise the Activity 1.9 and 1.10 changes, none of which the app calls directly.

Worklets moves to 0.14.2 rather than 0.13.3. Reanimated 4.8.0 declares `react-native-worklets` `0.14.x`, and every change Worklets shipped in 0.13.1 to 0.13.3 is in 0.14.0 or was cherry-picked into 0.14.1 and 0.14.2, apart from a CI runner change. The reviewed deviation now records 0.14.2 against Expo's 0.13.3. Both Worklets guards are byte-identical, Reanimated includes only the unchanged `worklets/Compat/StableApi.h`, and the lifecycle fixture passes its 23 installed cases and 10 upstream controls. The Babel plugin has a sixth Babel core import, so the reviewed adapter moves to before `e2049408…`, count 6 and after `a37a4968…`. The root lockfile changes only these two packages; Worklets now depends on `@jridgewell/trace-mapping` and `@jridgewell/sourcemap-codec`, which it already resolved, instead of `@jridgewell/remapping`.

`CI=1 EXPO_NO_GIT_STATUS=1 EXPO_UPDATE_CHANNEL=Production expo prebuild --platform android --no-install --clean` left `android/` unchanged, and the iOS project keeps only its version fields.

### Android

A new arm64-v8a release build (`assembleRelease` and `bundleRelease`, JDK 17, debug signing, compile-only init script with uploads disabled) passed with Kotlin 2.4.20 and R8 9.2.14. The APK (SHA-256 `6559d3f1d302d022bd0a9d58390f9e3323539cdbbe93036a5b59b413eb16e91b`) and AAB (`c667bdad38d1d3a4ba69aa3fbab414a2a25123b49c6072c331110a87310b42a8`) report 1.8.34/116, runtime 1.8.34, the Production channel, an embedded bundle, the Android Debug certificate and `androidx.activity` 1.10.1. The R8 artifact test passed for both. `check-android-native-libs.mjs` passed on the APK and on the base and arm64-v8a split APKs that bundletool 1.18.3 built from the AAB: 37 compressed libraries in the split, none in the base, and `extractNativeLibs=true`.

This time both emulators stayed offline from first boot. Both started with `-dns-server 127.0.0.1`, which answers no lookups. Before installing, API 37 (16 KB pages) turned on airplane mode, and API 25 turned off Wi-Fi and mobile data as root. On each, before the install, `ping 8.8.8.8` failed with `Network is unreachable`, lookups of `firebaseinstallations.googleapis.com` and `sentry.io` failed with `unknown host`, and the connectivity service had no default network. Each image still held an earlier install, which was removed first. The fresh install then cold-started MainActivity in 1,077 ms on API 37 and 591 ms on API 25 and logged `Expo Modules v2 installed 3 module(s)`; on API 37 it also loaded `libworklets.so` and `libreanimated.so`. It passed the adult gate with analytics off and showed the offline state, and after a force-stop it cold-started without the gate in 419 ms and 510 ms. Neither the main log nor the crash buffer has a FATAL, ANR or fatal signal. Apart from the expected offline failures of the update check, Crashlytics settings and Firebase Sessions, the app logged two non-fatal errors, both on API 25: a React Native soft exception for a window focus change before the React context was ready, and a `MissingAppScopeKey` failure of expo-background-task's worker. On Android 7, that package enqueues its periodic worker without the input data that holds the key. The scheduler source is the same in main's 58.0.13, this branch's 58.0.14 and Expo's 58.0.15.

### Local checks

After deleting both `node_modules` directories, frozen installs left `yarn.lock` at SHA-256 `0b9bb5a8b2edf995b695f2197e7e39c9912cf383dd799fb6482c1634a6439baf` and `release/yarn.lock` at `f62dc85e75e92d13a0e0767a21b6e6cc490066fd7db312cfc6d182972f1c2f5d`. Postinstall reported `Expo RN 0.88.2 compatibility: 2 applied, 105 verified.` The following pass: exact pins, typecheck, `yarn test` (2,481 of 2,482 app tests with the existing artifact-dependent skip, plus 51 workspace tests), the update channel, both web exports and their checks, the release console's typecheck, 155 tests and build, and `openspec validate --all --strict`. The online doctor passes with 15 reviewed dependency deviations: the eight reviewed policy deviations and the seven patch releases left for the next coordinated update. Repeating the alert recompute and the advisory scans on the final lockfiles gives the same results.

### Deferred

- The three Babel 7 compatibility records in `scripts/dependency-pin-reviews.json`, for the `babel7` alias (7.29.13), `@babel/helper-create-regexp-features-plugin` (7.29.14) and regjsparser (0.14.1), still name Expo 58.0.26, Babel 8.1.3 and the registry of 24 November. This branch has Expo 58.1.3 and Babel 8.1.4, and the registry now has Babel 7.29.21 and 8.1.9, the helper 7.29.20 and 8.1.9, and regjsparser 1.0.2, so the dependency watch reports all three for review. They are left as they are.
- The EAS CLI minimatch record names minimatch 11.0.13. Versions 11.0.14 to 11.0.21 were published from 17 to 21 December, so the watch reports it for review as well.
- plist 3.x, as above.

## Not done here

No store build, submission, OTA update or deployment. iOS needs a CocoaPods regeneration and simulator builds before any iOS build or update for runtime 1.8.34.
