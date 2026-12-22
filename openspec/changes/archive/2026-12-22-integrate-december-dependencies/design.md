# Design

## Context

Main is `3c6d6c17f7866b1360c7c155d8aceb76833cd86f` at runtime 1.8.33/code 115, and Android 1.8.33/115 is the latest Play submission. Dependabot now proposes monthly groups (#1111). The eight open proposals share both lockfiles, and none passes required CI on its own; the evidence lists each failure.

## Decisions

Integrate in one branch and supersede #1121–#1128, as #1053, #1090 and #1106 did.

Expo moves to SDK 58's current recommendations rather than the 58.1.0 cohort #1121 proposed: Expo 58.1.3 with React Native 0.88.2, modules core 58.2.2, CLI 58.1.25, Metro config 58.0.27 on Metro 0.88.2, Router 58.1.0 and Screens 4.31.0, with the coordinated resolutions moving together. Expo 58.1.4, published after the integration, recommends UI 58.2.0 and Worklets 0.13.3. UI moves to 58.2.0, whose only changed guard adds `androidx.activity:activity-compose` 1.10.1. Worklets moves to 0.14.2 as a reviewed deviation, because Reanimated 4.8 requires the 0.14 line and 0.14.2 carries the native fixes of 0.13.1 to 0.13.3. The patch releases Expo 58.1.4 recommends for installed minors are left for the next coordinated update. All 103 guarded sources were checked against the published tarballs: 78 move to a new package version, 21 of them changed and were reviewed, and the rest are byte-identical, including React Native's three guards. Modules core changes the modules-v2 runtime to 0.3.0, and its compiler plugin JAR is byte-identical to 0.2.7's, so the compile-only toolchain keeps its reviewed hash. Config plugins 58.0.14 marks `expo_runtime_version` untranslatable, so the release console reads the runtime string with or without that attribute, with a test for both forms.

React Native Firebase 27.2.0 declares exactly Firebase JavaScript 13.3.0 and Android BoM 35.2.0, so Firebase JavaScript moves to 13.3.0 instead of #1122's 13.4.0, which would install a second SDK that the Firebase policy rejects.

React Native Purchases stays on the 11.x line at 11.1.1 instead of #1123's 12.0.0. Version 12 drops CocoaPods, its iOS pod depends on PurchasesHybridCommon 21.0.0, which the CocoaPods trunk does not have, and RevenueCat's notes say to migrate to Swift Package Manager first or stay on 11.x. 11.1.1 carries purchases-hybrid-common 20.16.0. Since 11.0.5 the SDK no longer sends `DISABLED` for an unset `entitlementVerificationMode` and the native default, `INFORMATIONAL`, applies; the app now passes `DISABLED` so entitlement handling is unchanged from 1.8.33. Tests check the configured value and that the installed bridge forwards it to native setup.

Sentry React Native 8.37.0 moves the native SDKs (Android 8.66.0, Cocoa 9.36.0) and keeps the JavaScript SDK 10.78.0; its Gradle plugin stays 6.27.0. The app keeps `onerror` disabled on native so fatal JavaScript errors reach the crash bridge once, and a test exercises the installed integration to show that `onerror: false` leaves the global handler and React Native's exception manager untouched.

Security alerts are fixed per consumer. Cross-spawn, node-forge in the root, semver's 5.x, 6.x and caret 7.x copies, terser, websocket-driver and ws resolve to fixed releases inside their declared ranges once the stale lock entries are removed. The rest use exact overrides scoped to the consumer: `app-builder-lib`'s tar, semver, `@electron/asar` and `@electron/universal`; node-gyp 13.2.0 for `@electron/rebuild`; minimatch 11.0.13 for the existing scoped consumers; and in the release console tar, ws, node-forge, the semver of `@expo/eas-json` and EAS CLI, and the glob of the rimraf under mv. `docs/dependency-pin-review.md` records each advisory, the compatibility review and the runtime proofs. Tar 8 is a new API; Electron Builder and EAS builds use only calls that version 8 keeps, but `eas new` and `eas upload` do not work with it, and neither is used here.

Advance runtime/build to 1.8.34/116 because native modules change. Android prebuild with `--clean` changes only the version fields and the new runtime-string attribute. As before, the iOS plists take only the generated version fields; a prebuild without `pod install` deletes the committed CocoaPods output, workspace, `Package.resolved` and privacy manifest, so those are kept. The redesign branch also plans code 116; whichever build is made first keeps it, and the other must move to 117.

## Risks / Trade-offs

Native changes can compile and still fail at runtime. Local Android release builds were launched on API 37 and API 25 emulators, and compile-only Android QA covers all four ABIs; a production candidate still needs its own signed-bundle and device checks. iOS needs a CocoaPods regeneration and simulator builds before any iOS release.

Node.js installs now need `^22.22.2 || ^24.15.0 || >=26.0.0` because node-gyp 13 declares it and Yarn 1 enforces engines; CI and EAS already use Node.js 24.19 or later.

## Migration Plan

Merge after required CI and compile-only Android QA pass on the final head, verify web delivery from main CI, confirm every pin on main and close #1121–#1128 as superseded. Roll back by reverting the squash commit. Never send this native graph as an OTA to runtime 1.8.33 or older.
