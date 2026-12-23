# Proposal

## Why

Seven Dependabot PRs are open, all based on `1ab29b3`: the GitHub Actions group (#1146), EAS CLI 28.5.0 (#1147), the Expo SDK group (#1148), Firebase JavaScript (#1149), the native SDK group (#1150), the tooling group (#1151) and jose (#1152). The Actions and EAS CLI updates pass every check and the jose update passes the required ones, but the Expo, Firebase, native SDK and tooling groups fail required checks on their own: the native-source guards reject React Native 0.89.1, the Firebase policy rejects Firebase JavaScript 13.5.1, React Native Purchases 12.4.0 fails the monitoring tests, and the reviewed Expo doctor rejects the new Babel version. Expo 58.1.5, published on 22 December, also moved SDK 58's recommendations, so main's online doctor now fails (`@expo/ui@58.2.0; expected ~58.2.1`). Dependabot's root clean reinstall fails on every root proposal.

## What Changes

Integrate all seven proposals in one branch, with the deviations that SDK 58, the Firebase policy and CocoaPods require:

- #1146 and #1147 as proposed: the four action updates, each SHA checked against its tag, and EAS CLI 28.5.0, with every override's consumers still tested.
- #1148: Expo moves to SDK 58's current recommendations, Expo 58.1.5, instead of the proposed 58.1.4 cohort, with UI, Router, Linking, Notifications, Splash Screen, SQLite, Background Task, Task Manager, Blur and Updates at the 58.1.5 versions and the coordinated resolutions moving together. Gesture Handler 3.5.1, Reanimated 4.8.1 and `@types/react` 19.3.4 land as proposed; React Native, its Metro config and JS polyfills stay 0.88.2 and React Native Web stays 0.21.4, which SDK 58 requires and recommends. Reanimated's NodesManager lifecycle patch is rebased onto 4.8.1 and its fixture extended.
- #1149: Firebase JavaScript stays 13.3.0, the exact version React Native Firebase 27.2.0 declares; nothing lands from it.
- #1150: Sentry React Native 8.40.1, RevenueCat web 1.84.1, expo-in-app-updates 0.14.0 and Google Mobile Ads 17.6.1 as proposed; React Native Purchases stays 11.1.1.
- #1151 and #1152 as proposed: Babel 8.1.9 and its presets and plugins, Electron 45.8.2, ESLint 10.17.0, eslint-import-resolver-typescript 4.4.6, TypeScript 7.1.2 (with the tooling workspace's `typescript7` alias) and jose 6.3.1.
- Advance runtime and build to 1.8.35/117 because Expo modules, Reanimated, Gesture Handler, Google Mobile Ads and Sentry change native code.

Non-goals: Expo SDK 59, React Native 0.89, React Native Web 0.22, React Native Purchases 12 and the root minimatch overrides, each recorded with its reason.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This is dependency maintenance; product, privacy and entitlement requirements are unchanged. The change declares `skip_specs: true`.

## Impact

Workflow pins, dependency manifests and lockfiles, the native-source guard manifest and the Reanimated lifecycle patch and fixture, the reviewed Expo doctor and pin-review records, one test mock and the watcher fixture, and the generated native version fields and Sentry Gradle plugin. Merging deploys both web sites from main CI. Runtime 1.8.35 has no store build or OTA in this change, and no installed app runs it.
