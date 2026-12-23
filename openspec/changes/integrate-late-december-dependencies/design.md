# Design

## Context

Main is `48e9393` at runtime 1.8.34/code 116. Google Play publishing has ended, installed Android apps run runtime 1.8.33 or older, and no installed app runs main's runtime. The seven open proposals share the root lockfile, apart from #1146 (workflows) and #1147 (`tools/eas-cli`); the evidence lists each proposal's CI result.

## Decisions

Integrate in one branch and supersede #1146–#1152, as #1053, #1090, #1106 and #1143 did.

The four action updates are applied verbatim, keeping every pin a full commit SHA. Each SHA is the commit of the tag its comment names; `google-github-actions/auth`'s `v3` tag points at v3.1.0.

EAS CLI 28.5.0 changes only its own packages and `@expo/apple-utils` 2.4.0. Its only breaking change makes `eas whoami` and `eas account:view` reject unknown flags, and `eas deploy` keeps every option the Hosting deployment passes. No override consumer changes its declared range, so the 22 December override tests still cover them. EAS CLI still calls minimatch's CommonJS default export, so the `eas-cli/minimatch` 5.1.9 pin stays and its watcher record moves to minimatch 11.0.22 and EAS CLI 28.5.0.

Expo moves to SDK 58's current recommendations rather than the 58.1.4 cohort #1148 proposed: Expo 58.1.5, modules core 58.2.4, autolinking 58.1.1, CLI 58.1.27, Metro config 58.0.29, UI 58.2.1, Router 58.1.2 and Updates 58.0.25, with the coordinated resolutions moving together. All 105 guarded targets were compared with the published tarballs: 61 move to a new package version, 9 changed and were reviewed, and the rest are byte-identical. React Native stays 0.88.2 because SDK 58 and the guard manifest require it; #1148's 0.89.1 fails the postinstall guard. React Native Web stays 0.21.4: SDK 58 recommends `~0.21.4`, and 0.22.0 is a breaking, ESM-only release that requires React 19, raises its browser targets and removes APIs.

Reanimated 4.8.1 applies an event's non-layout operations at once and defers the layout work to the next draw pass or frame through a new draw-pass observer. NodesManager still keeps callbacks and events across native teardown, and a deferral during teardown still requests a draw pass, so the lifecycle patch is rebased: the same transformation as the 4.8.0 patch, with the new `deferLayoutOperations` and `performDeferredLayoutOperations` entry points behind the same lifecycle gate. The fixture stubs the observer and extracts the new flush, defer and backend members of NativeProxy; it passes 23 installed cases and 10 unpatched controls, and the unpatched control shows the teardown draw request.

Firebase JavaScript stays 13.3.0: React Native Firebase 27.2.0, the latest release, declares exactly that version, and a second SDK would fail the Firebase policy.

React Native Purchases stays 11.1.1. Version 12 drops CocoaPods, the RNPurchases 12.4.0 pod requires PurchasesHybridCommon 21.12.0 while the CocoaPods trunk's newest is 20.16.0, and its TypeScript layer documents a new RevenueCat error code, 43, that the monitoring allowlist drops, so the privacy tests fail.

Sentry React Native 8.40.1 moves Android to 8.69.0, Cocoa to 9.37.0, the JavaScript SDK to 10.78.2 and the Gradle plugin to 6.29.0, and keeps CLI 3.8.2; the optional CLI v4 package runs only with `SENTRY_CLI_V4`. The profiling integration now imports a span constant, which the consent test mocks. The reviewed doctor entries for Sentry, Gesture Handler, Reanimated, Babel and TypeScript move to the installed versions with their reasons.

Advance runtime/build to 1.8.35/117 because native modules change. The Production-channel Android prebuild changes only the version fields, the runtime string and the Sentry Gradle plugin. As before, the iOS plists take only the generated version fields; a prebuild without `pod install` deletes the committed CocoaPods output, workspace, `Package.resolved` and privacy manifest, so those are kept. The redesign branch plans code 116, which is now below main's.

## Risks / Trade-offs

Native changes can compile and still fail at runtime. Local Android release builds were launched on API 37 and API 25 emulators with their network blocked, and compile-only Android QA covers all four ABIs; a production candidate still needs its own signed-bundle and device checks. iOS needs a CocoaPods regeneration and simulator builds before any iOS release.

Dependabot's root clean reinstall keeps failing until the root minimatch overrides move past 11.0.13; that needs a consumer review of minimatch 11.0.22 and is left out of this change.

## Migration Plan

Merge after required CI and compile-only Android QA pass on the final head, verify web delivery from main CI, confirm every pin on main and close #1146–#1152 as superseded. Roll back by reverting the squash commit. Never send this native graph as an OTA to runtime 1.8.34 or older.
