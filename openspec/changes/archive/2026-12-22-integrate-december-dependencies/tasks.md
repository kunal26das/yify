# Tasks

## 1. Integration

- [x] 1.1 Apply exact pins for #1121–#1128 on main, with Expo at SDK 58's current recommendations (58.1.3, React Native 0.88.2), Firebase JavaScript 13.3.0 and React Native Purchases 11.1.1, and regenerate both lockfiles; frozen installs are fixed points and installation verifies 105 guarded targets and applies 2 patches.
- [x] 1.2 Review the 21 changed guarded sources, the modules-v2 0.3.0 runtime and the reviewed Expo, Firebase and pin-review policies; the reviewed doctor and the exact-pin check pass.
- [x] 1.3 Keep RevenueCat entitlement verification disabled and test that the installed bridge forwards it; test that the installed Sentry integration leaves fatal errors to the crash bridge.
- [x] 1.4 Read the runtime version from untranslatable native strings in the release console, with tests for both forms.
- [x] 1.5 Advance runtime and build to 1.8.34/116 and regenerate the native projects; the Android diff holds only the version fields and the runtime string, and the iOS plists take only the generated version fields.

## 2. Security

- [x] 2.1 Remove every version inside the ranges of the 66 alerts from 39 advisories from both lockfiles with in-range re-resolution or exact consumer-scoped overrides; recomputing the 64 alerts still open gives 0 of 64 on the branch and 64 of 64 on main, and GitHub withdrew the two glob alerts.
- [x] 2.2 Exercise each override at runtime: Electron Builder packaging and the packaged ASAR, a node-gyp 13 addon loaded in Electron, an EAS project archive of the repository through tar 8, websocket round trips and EAS logging through rimraf.
- [x] 2.3 Record the advisories, API review and proofs in the pin review, and update the EAS minimatch 5.1.9 watcher record to the registry of 16 December.
- [x] 2.4 Move every semver copy to a release fixed for GHSA-rfgr-cjwv-66j6: 5.7.3, 6.3.2 and 7.8.6 inside the declared ranges, and 7.8.6 for `app-builder-lib`, `@expo/eas-json` and EAS CLI through exact scoped overrides, after comparing range and version parsing across the replaced releases.
- [x] 2.5 Scope the release glob override to the rimraf under mv with an unchanged lockfile, and test the writable archive directory through EAS CLI's own tar call.

## 3. Verification

- [x] 3.1 On 16 December, pass local gates: frozen installs, exact pins, typecheck, app and workspace tests, update channel, reviewed Expo doctor, both web exports and a blocked-network browser check, the release console and strict specs.
- [x] 3.2 Build a debug-signed Android release APK and AAB locally, pass the R8 and native-library checks and launch it on API 37 and API 25 emulators.
- [x] 3.3 Pass the required checks and compile-only Android QA on the final PR head: on `ed165ac`, CI run 50934848749 passed every required check, and compile-only Android QA 50934848763 and the HSDP dependency check 50934848748 passed.
- [x] 3.4 Merge, confirm each proposal's pin on main and close #1121–#1128 as superseded: #1143 merged as `51bb9f1`, and main CI 50941628707, Pages deployment 50942407061 and Hosting deployment 50942407084 passed. Each proposal's pin is on main as proposed, or at the newer or held version this change records, and #1121–#1128 were closed as superseded at 01:08 UTC. On 22 December, after the next deployment from `1ab29b3`, both sites rendered at 1280 and 390 px in a headless browser with outside hosts blocked.
- [x] 3.5 On 22 December, pass frozen installs that leave both lockfiles unchanged, exact pins, typecheck, app and workspace tests, the update channel, the online Expo doctor, both web export checks, the release console and strict specs.
- [x] 3.6 Align with Expo 58.1.4's SDK 58 recommendations: `@expo/ui` 58.2.0 with its reviewed Gradle guard, and Worklets 0.14.2 as a reviewed deviation from 0.13.3 because Reanimated 4.8 requires the 0.14 line, with the Worklets guards, the Babel adapter and the lifecycle fixture checked again; the patch releases stay for the next coordinated update.
- [x] 3.7 Rebuild the debug-signed arm64-v8a APK and AAB, pass the R8 and native-library checks on the APK and the bundletool split APKs, and cold-launch the APK on API 37 and API 25 emulators that are offline from first boot.

## 4. Remaining gates

- Open follow-up: 4.1 Regenerate the iOS Podfile.lock on macOS and pass iOS simulator builds before any iOS build or update for runtime 1.8.34.
- Open follow-up: 4.2 Move React Native Purchases to 12.x after migrating iOS to Swift Package Manager.

## Closure

Tasks 3.3 and 3.4 were reconciled on 22 December from the pull request and deployment receipts. Tasks 4.1 and 4.2 do not block this integration: 4.1 applies before any iOS build or update for runtime 1.8.34, and 4.2 waits for an iOS Swift Package Manager migration. Both are recorded as open follow-ups in `docs/agents/state.md`. The change was archived on 22 December 2026 without spec changes.
