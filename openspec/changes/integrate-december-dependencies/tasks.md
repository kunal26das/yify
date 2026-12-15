# Tasks

## 1. Integration

- [x] 1.1 Apply exact pins for #1121–#1128 on main, with Expo at SDK 58's current recommendations (58.1.3, React Native 0.88.2), Firebase JavaScript 13.3.0 and React Native Purchases 11.1.1, and regenerate both lockfiles; frozen installs are fixed points and installation verifies 105 guarded targets and applies 2 patches.
- [x] 1.2 Review the 21 changed guarded sources, the modules-v2 0.3.0 runtime and the reviewed Expo, Firebase and pin-review policies; the reviewed doctor and the exact-pin check pass.
- [x] 1.3 Keep RevenueCat entitlement verification disabled and test that the installed bridge forwards it; test that the installed Sentry integration leaves fatal errors to the crash bridge.
- [x] 1.4 Read the runtime version from untranslatable native strings in the release console, with tests for both forms.
- [x] 1.5 Advance runtime and build to 1.8.34/116 and regenerate the native projects; the Android diff holds only the version fields and the runtime string, and the iOS plists take only the generated version fields.

## 2. Security

- [x] 2.1 Remove every version inside the 64 open alerts' ranges from both lockfiles with in-range re-resolution or exact consumer-scoped overrides; recomputing each live alert gives 0 of 64 on the branch and 64 of 64 on main.
- [x] 2.2 Exercise each override at runtime: Electron Builder packaging and the packaged ASAR, a node-gyp 13 addon loaded in Electron, an EAS project archive of the repository through tar 8, websocket round trips and EAS logging through rimraf.
- [x] 2.3 Record the advisories, API review and proofs in the pin review, and keep the EAS minimatch 5.1.9 watcher record current.

## 3. Verification

- [x] 3.1 Pass local gates: frozen installs, exact pins, typecheck, app and workspace tests, update channel, reviewed Expo doctor, both web exports and a blocked-network browser check, the release console and strict specs.
- [x] 3.2 Build a debug-signed Android release APK and AAB locally, pass the R8 and native-library checks and launch it on API 37 and API 25 emulators.
- [ ] 3.3 Pass the required checks and compile-only Android QA on the final PR head.
- [ ] 3.4 Merge, confirm each proposal's pin on main and close #1121–#1128 as superseded.

## 4. Remaining gates

- [ ] 4.1 Regenerate the iOS Podfile.lock on macOS and pass iOS simulator builds before any iOS build or update for runtime 1.8.34.
- [ ] 4.2 Move React Native Purchases to 12.x after migrating iOS to Swift Package Manager.
