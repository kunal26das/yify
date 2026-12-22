# Proposal

## Why

Eight Dependabot PRs are open, all based on `3c6d6c1`: the Expo, Firebase, native SDK and tooling groups (#1121–#1124), two release-console groups (#1125, #1126) and cross-spawn 7.1.2 for each lockfile (#1127, #1128). None passes required CI on its own: the native-source guards reject the Expo group, the Firebase policy rejects React Native Firebase 27.2.0, and the reviewed Expo doctor rejects the rest because a reviewed deviation names the previous version or Expo's SDK 58 recommendations have moved (`Unreviewed Expo dependency: @expo/ui@58.0.29; expected ~58.1.0.`). GitHub has also opened 66 Dependabot alerts from 39 advisories against nine transitive packages, the last two, for semver, on 16 December, and the two cross-spawn proposals clear only two of them.

## What Changes

Integrate all eight proposals in one branch and fix every alert:

- #1121: Expo moves to SDK 58's current recommendations, Expo 58.1.3 with React Native 0.88.2, instead of the proposed 58.1.0 cohort; the Expo package pins, coordinated resolutions, native-source guards and reviewed doctor entries move with it. Following Expo 58.1.4's recommendations, `@expo/ui` moves to 58.2.0 and Worklets to 0.14.2, the 0.14 line that Reanimated 4.8 requires.
- #1122: React Native Firebase 27.2.0 with Firebase JavaScript 13.3.0, the exact version it requires, instead of the proposed 13.4.0.
- #1123: Sentry React Native 8.37.0 and RevenueCat web 1.79.0 as proposed; React Native Purchases 11.1.1 instead of 12.0.0, with entitlement verification kept disabled as in 1.8.33.
- #1124–#1128 as proposed: Babel 8.1.4, Electron 45.5.0, ESLint 10.16.0, expo-doctor 1.21.9, release-console `@types/react` 19.3.3 and `@types/node` 26.6.11, and cross-spawn 7.1.2.
- Security fixes for cross-spawn, glob, minimatch, node-forge, semver, tar, terser, websocket-driver and ws, by re-resolving inside declared ranges or with exact consumer-scoped overrides, each exercised at runtime.
- Advance runtime and build to 1.8.34/116 because Expo, React Native, Firebase, Sentry and Purchases change native code.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This is dependency maintenance; product, privacy and entitlement requirements are unchanged. The change declares `skip_specs: true`.

## Impact

Dependency manifests and lockfiles, the native-source guard manifest, the reviewed Expo, Firebase and pin-review policies, the release console's runtime-string reader, regression tests, and the generated native version fields. Merging deploys both web sites from main CI. Runtime 1.8.34 has no store build or OTA in this change; Android 1.8.33/115 remains the latest submission.
