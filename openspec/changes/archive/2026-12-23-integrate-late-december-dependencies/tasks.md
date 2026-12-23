# Tasks

## 1. Integration

- [x] 1.1 Apply #1146's four action updates verbatim and check each pinned SHA against the tag it names.
- [x] 1.2 Move EAS CLI to 28.5.0, review its breaking change and the Hosting deployment's options, and pass `yarn --cwd tools/eas-cli test` (31 tests) and `scripts/eas.sh --version`.
- [x] 1.3 Apply exact pins for #1148, #1150, #1151 and #1152 with Expo at SDK 58's current recommendations (58.1.5), React Native 0.88.2, React Native Web 0.21.4, Firebase JavaScript 13.3.0 and React Native Purchases 11.1.1, and regenerate the root lockfile; frozen installs leave both lockfiles unchanged and installation verifies 105 guarded targets.
- [x] 1.4 Compare all 105 guarded targets with the published tarballs and review the 9 that changed; the reviewed doctor and the exact-pin check pass.
- [x] 1.5 Rebase the Reanimated NodesManager patch onto 4.8.1, extend the lifecycle fixture for the draw-pass observer and pass its 23 installed cases and 10 unpatched controls.
- [x] 1.6 Mock the span constant that Sentry 8.40.1's profiling integration imports, align the audited Expo version in the Android QA toolchain and update the EAS minimatch watcher record and its fixture.
- [x] 1.7 Advance runtime and build to 1.8.35/117 and regenerate the native projects; the Android diff holds only the version fields, the runtime string and the Sentry Gradle plugin, and the iOS plists take only the generated version fields.

## 2. Security

- [x] 2.1 Confirm that no Dependabot alert is open and that neither branch lockfile holds a version inside any npm or reviewed GitHub advisory apart from plist 3.x, which matches by range only, as on main.
- [x] 2.2 Record the EAS CLI 28.5.0 override review, the minimatch record and the clean-reinstall cause in the pin review.

## 3. Verification

- [x] 3.1 Pass local gates: exact pins, typecheck, app and workspace tests, the update channel, the online Expo doctor, both web export checks, the locked EAS CLI tests and strict specs.
- [x] 3.2 Build a debug-signed arm64-v8a release APK and AAB, check version, runtime, channel and signer in both, pass the native-library check on the APK and the bundletool split APKs, and cold-launch the APK and the split set on API 37 and API 25 emulators with their network blocked.
- [x] 3.3 Serve the Hosting export with `expo serve`, pass the preview preflight with the shows routes sent through a same-origin proxy (the local server cannot reach the EZTV host from this network), and load Home, Movies and Shows in headless Edge at 1280 and 390 px with every outside host blocked.
- [x] 3.4 Pass the required checks and compile-only Android QA on the final PR head: on `ddc43b9`, CI run 51262094602 passed every required check, and compile-only Android QA 51262094517 and the HSDP dependency check 51262094490 passed.
- [x] 3.5 Merge, confirm each proposal's pin on main and close #1146–#1152 as superseded: #1166 merged as `f6247e3`, and main CI 51275866977, Pages deployment 51276444060 and Hosting deployment 51276444074 passed. Each proposal's pin is on main as proposed, or at the newer or held version this change records. Dependabot closed #1146–#1148 and #1150–#1152 after the merge, and #1149 was closed as superseded at 07:47 UTC. Both sites served the new bundles and rendered at 1280 and 390 px in a headless browser with outside hosts blocked, and `node scripts/check-web-preview.mjs https://yify.expo.app/` passes.

## 4. Remaining gates

- Open follow-up: 4.1 Regenerate the iOS Podfile.lock on macOS and pass iOS simulator builds before any iOS build or update for runtime 1.8.35.
- Open follow-up: 4.2 Move React Native Purchases to 12.x after migrating iOS to Swift Package Manager.
- Open follow-up: 4.3 Review minimatch 11.0.22 for the root overrides' consumers so Dependabot's root clean reinstall passes again.
