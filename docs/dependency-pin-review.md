# Dependency pin review — 6 October 2026

[Issue #921](https://github.com/kunal26das/yify/issues/921) tracks versions outside ordinary Dependabot updates. The Expo findings in its previous report were resolved in [PR #941](https://github.com/kunal26das/yify/pull/941). The two remaining older majors are required compatibility pins, reviewed again against the installed dependencies below. Automatic-merge rules remain unchanged.

## Updated pins

| Scope | Package | Previous | Reviewed replacement |
| --- | --- | --- | --- |
| App build tools | Xcode's UUID | 11.1.1 | 14.0.2 |
| Release console | UUID | 11.1.1 | 14.0.2 |
| Release console | Nano ID | 3.3.19 | 6.0.1 |
| Release console | Joi | 17.13.8 | 18.2.9 |
| Release console | diff | 8.0.4 | 9.0.0 |
| Release console | protobufjs | 7.6.6 | 8.8.0 |

Both installations use Node 24.19.0. UUID and Nano ID now publish ES modules, which this Node version can load from the existing synchronous CommonJS callers. Retaining their old majors solely because the callers use `require()` is unnecessary. The Xcode consumer uses `v4()` without arguments; EAS uses Nano ID for generated credential and artifact names. See [Node's module interoperability](https://nodejs.org/api/modules.html#loading-ecmascript-modules-using-require) and [UUID's migration notes](https://github.com/uuidjs/uuid/blob/main/CHANGELOG.md).

Joi's major update raises its Node requirement. Compatibility checks exercise the actual EAS configuration, credentials, environment and build-job schemas, including rejected input and coercion. diff checks exercise EAS's readable source diff. See [Joi 18 release notes](https://github.com/hapijs/joi/issues/2926) and [diff release notes](https://github.com/kpdecker/jsdiff/blob/master/release-notes.md).

protobufjs 8 changes proto3 default-scalar encoding. It is not byte-for-byte interchangeable with 7. The sole declared consumer in the release installation is Centrifuge 5.7.1, whose published protobuf runtime is bundled; EAS loads its JSON entry point. Updating the installed override does not replace that bundled codec or change the protocol EAS uses. A future consumer or transport change needs another protocol review.

Both lockfiles are regenerated from clean installations and committed. The root lockfile changes only UUID, a host tool used to generate Xcode project identifiers. It introduces no native library change and does not advance the app's runtime version.

Validation includes the app and crash-reporting tests, typechecks, exact-pin checks, the online Expo doctor with existing reviewed deviations, and all release-console tests and its build. Regression coverage exercises actual EAS consumers and Xcode project parse/write round trips. Android and iOS project generation succeeds with UUID 14. The installed EAS CLI also resolves the real Android production configuration. No store build or OTA is required for these host-tool changes.

## Required compatibility pins

| Pin | Why it remains | When to revisit |
| --- | --- | --- |
| `release/package.json`: `eas-cli/minimatch` 5.1.9 | EAS 24.9.0 calls the default export as a function when matching an iOS provisioning profile's bundle identifier. Minimatch 10 exports an object with a named function. Replacing 5 with 10 makes a valid profile fail validation. | EAS changes this caller, or a separately reviewed adapter passes exact and wildcard provisioning-profile checks. |
| `tooling/package.json`: `babel7` 7.29.7 | Worklets 0.13.0 uses Babel 7 presets that assert a Babel 7 compiler. A Babel 8 replacement fails the actual transform with `Requires Babel "^7.0.0-0"`. Expo's Babel 7 syntax plugin also rejects Babel 8. The root tools already use Babel 8.0.7. | The upstream presets/plugins support Babel 8, and Worklets transforms, web exports and native builds pass together. |

The reviewed registry candidates are minimatch 10.2.6 and Babel 8.0.7; the retained compatible-major pins are 5.1.9 and 7.29.7 respectively. Nine release compatibility tests and ten tooling tests pass against the installed 1.8.14 dependencies. Replacing the Worklets compiler with Babel 8 in an isolated in-memory probe still reproduces the Babel 7 version assertion. Later Babel 7 releases require a separate pin review.

The watcher reads `scripts/dependency-pin-reviews.json`. A review applies only when the manifest, selector, package, pinned version, all three reported registry versions and every recorded consumer version match exactly. Matching rows remain visible as `compatible-reviewed`, with the reason and this evidence. A new release, a compatible-major patch, a changed consumer or a changed pin requires another review. Missing or malformed review data and failed registry lookups keep the issue open. This is not a range exclusion or a claim that an older major is universally safe.

## Resolved Expo findings

The 1.8.14 upgrade in PR #941 resolved all eleven Expo findings from the previous issue report:

| Package | Previous pin | Validated replacement |
| --- | --- | --- |
| `@expo/cli` | 58.0.7 | 58.1.2 |
| `@expo/log-box` | 58.0.5 | 58.0.9 |
| `@expo/metro-config` | 58.0.5 | 58.0.8 |
| `@expo/metro-runtime` | 58.0.7 | 58.0.11 |
| `expo-asset` | 58.0.7 | 58.0.11 |
| `expo-constants` | 58.0.7 | 58.0.9 |
| `expo-dev-launcher` | 58.0.8 | 58.0.11 |
| `expo-font` | 58.0.2 | 58.0.6 |
| `expo-modules-autolinking` | 58.0.5 | 58.0.8 |
| `expo-modules-core` | 58.0.8 | 58.0.12 |
| `expo-task-manager` | 58.0.8 | 58.0.11 |

Direct dependencies, resolution pins and source guards advanced together, both lockfiles were regenerated and committed, and native projects were regenerated. Validation covered 1,999 tests, the exact-pin checker, Expo doctor, both web exports, a signed Android build with device smoke checks, and an unsigned iOS simulator build. Runtime 1.8.14 / Android build 96 was submitted to Google Play. The obsolete query-string override was removed because the updated Expo Router no longer uses it.

## Expo 58.0.5 tooling review

Runtime 1.8.16 updates Expo to 58.0.5 while retaining Worklets 0.13.0 and the Babel 7 compatibility alias. The installed tooling compatibility test passes an actual native Worklets transform through Babel 7 and confirms Babel 8 still compiles the mocked TypeScript and JSX fixtures. The dependency-watch tests also accept the updated, exact Expo consumer version. This evidence supports the tooling alias only; Android and iOS native builds remain separate release gates for the new runtime.

## Babel 8.0.7 review — 12 October 2026

[Babel's 8.0.7 release notes](https://github.com/babel/babel/releases/tag/v8.0.7) list compiler core, parser, helper and transform fixes, with no listed change to the TypeScript preset. This app retains the separate Babel 7 compiler for Expo and Worklets; Babel 8.0.7 compiles mocked TypeScript, TSX and CommonJS fixtures. On the exact PR dependency tree, a frozen install, app and crash-reporting typechecks, full tests and the online Expo doctor pass with the reviewed 8.0.7 deviation. The tooling test also verifies the native Worklets transform still runs through Babel 7. This is a build-tool update and does not change the app's native runtime.

The tracking issue can close when a fresh scan has no unreviewed findings or incomplete checks. Future findings reopen the same issue; registry version checks remain enabled for every pin.

## EAS 24.13.0 review — 16 October 2026

PR #1003 updates the release console to EAS CLI 24.13.0, Nano ID 6.0.2, protobufjs 8.8.1 and UUID 14.0.3. A frozen install, typecheck, all 150 release-console tests, build and exact-pin checks pass. The nine EAS compatibility tests exercise the installed consumers, including provisioning-profile matching and configuration schemas.

EAS 24.13.0 still calls the default minimatch export as a function. Keep the exact 5.1.9 override; version 10.2.6 exports an object and is not a compatible replacement. The watcher review now records the actual EAS consumer version, so subsequent consumer or registry changes trigger another review. These release-tool changes do not alter the mobile runtime.

## 16 October 2026 coordinated review

The fresh registry scan found 40 unreviewed pins, including newer Expo patches beyond the old issue snapshot. Runtime 1.8.24 aligns Expo 58.0.12 and its current SDK 58 modules with stable React Native 0.88.0 and Screens 4.30.0. Three React Native guarded files are byte-identical to rc.4; the published React Native runtime changes are version metadata and AssetRegistry type declarations. The matching Metro, polyfill, codegen and Gradle plugin packages change metadata only.

The Expo audit checks 61 source guards against integrity-verified npm archives: 13 changed and 48 identical or absent. Metro now resolves the public setup entry before native-host and legacy fallbacks; regression coverage exercises all three. Expo Core and JSI coordinate Swift noncopyable JavaScript values and ownership. Android UI advances Compose and Material3 while retaining old DatePicker color aliases. These native changes require fresh binaries and build verification; the Reanimated lifecycle patch remains unchanged.

Root override patches include UUID 14.0.3 (package metadata only), Material Symbols 0.4.50 (existing font updates plus additive filled fonts), Electron/Chromium mapping data 1.5.458, regexpu-core 6.5.3 and regjsparser 0.13.4. The Babel regexp helper remains on its current compatible major at 7.29.10: 8.0.7 requires Babel 8 and its ESM/peer dependency changes are incompatible with the shared Babel 7 path. Expo 58.0.12 and Worklets 0.13.0 still use the pinned Babel 7 adapter. Eleven installed tooling/Xcode tests and two Babel 7 Unicode-regex equivalence probes pass. Exact candidate and consumer records remain in the watcher policy. Native builds and full export results are recorded with the October 16 integration change.

## 21 October 2026 Expo and native dependency review

PR #1023 proposes Expo 58.0.14, UI 58.0.20, Blur 58.0.4, Build Properties 58.0.11, Dev Client 58.0.14, Haptics 58.0.7, Location 58.0.17, Notifications 58.1.5, Router 58.0.23 and Splash Screen 58.0.10. PR #1024 proposes Gesture Handler 3.4.0 and Google Mobile Ads 17.3.0. Their original CI failures were concrete version-review gates: Expo's postinstall guard required 58.0.12, and the doctor policy had reviewed Gesture Handler 3.3.0. The coordinated candidate pins all dependency versions exactly and advances the package-derived native runtime to 1.8.27 and Android build 109.

Published npm archives were compared file by file against the previous pinned archives. Expo changes its bundled module recommendations and Android Gradle version; its nested native template changes only `package.json` version and Expo pin, with its other 59 files byte-identical. Five of Expo's six previously guarded sources are byte-identical. UI adds SwiftUI Host alignment with right-to-left mirroring; six of seven previously guarded sources are unchanged and its guarded Gradle file changes version strings. Blur adjusts Android blur-target TypeScript refs. Location switches Android's last-location fallback from a completion callback to explicit success and failure handlers. Router changes incoming-link pop behavior, dynamic route matching and iOS link-zoom transition lifetime. Splash Screen moves its Android exit listener into activity registration and updates animation duration without replacing the listener. Notifications and Haptics change package metadata and Gradle version strings but no published source files; their versioned precompiled Android artifacts still need native build verification. Dev Client changes Gradle version strings and requires Dev Launcher 58.0.14. Build Properties updates its optional Android app precompiled-header and ccache template; this app does not set `android.usePrecompiledHeaders` or the enabling environment variable, so current prebuilds do not exercise that template.

Expo 58.0.14 requires CLI 58.1.11, Babel preset 58.0.17 and Modules Core 58.0.22. Dev Client requires Dev Launcher 58.0.14, and the SDK bundle recommends Application 58.1.2. Modules Core 58.0.22 additionally requires Modules JSI 58.0.15. The new CLI's guarded Metro fallback is byte-identical; its other source changes are version-bearing telemetry and user-agent strings. Babel preset's executable source is byte-identical. Dev Launcher and Application change Gradle version strings but no published source code. Core changes Android and iOS Worklets includes/calls and caches its C++ constructor factory once per runtime; JSI makes the equivalent Swift factory change and adds upstream tests that preserve distinct class names, prototypes and constructors. These Core and JSI changes, and the Router/Splash/Location/UI native changes, require fresh Android and iOS binaries and startup checks before an OTA can target runtime 1.8.27.

The compatibility manifest retains the Reanimated lifecycle patch and all existing source guards. It advances the six coordinated package versions, updates the four changed original digests, and adds thirteen guards for Core C++/Worklets, Build Properties' PCH output, UI Host, Router linking/navigation/zoom, Android Splash Screen and Android Location; 84 sources and patch targets are now checked. The installed tree passed `node scripts/expo-native-compat.mjs --check` with zero patches pending and 84 verified targets. The two focused compatibility test files passed 49 tests, and the online Expo doctor passed with its exact reviewed deviations, including Expo's newer patch recommendations. Completed native compilation and regenerated-project comparisons are recorded in the October 21 OpenSpec evidence. Device startup and connected journeys remain separate release gates.

## Expo 58.0.16 native integration review — 25 October 2026

PRs #1032 and #1034 are coordinated under version/runtime 1.8.28/build 110. Expo 58.0.16 requires CLI 58.1.13, Metro 58.0.15, Modules Core 58.0.23, Modules JSI 58.0.16, assets 58.0.17, filesystem 58.0.10, font 58.0.9, Babel preset 58.0.18 and router server 58.0.15. The fresh graph otherwise installs Glass Effect twice through Router; an exact 58.0.4 resolution satisfies its ^58.0.4 range and preserves the SDK's reviewed native module.

Registry tarballs were checked against published SHA-512 integrity and embedded versions. Forty-four existing guard entries advance versions: 37 sources are byte-identical and seven change. Core changes prototype lookup and symbol property descriptors; JSI moves execution/liveness handling into a scheduler and protects callbacks/retained values during teardown. Twelve companion guards cover scheduling, handles, callback/promise lifetime, class registration and matching C++ contracts. The existing Reanimated lifecycle patch remains intact. The Babel 7 compatibility adapter is still required by Worklets and Expo; Babel 8 remains the test compiler. Native builds and startup coverage are separate from these source checks; current completion evidence is in the October 25 OpenSpec change.

Firebase PR #1033 remains blocked. [RNFirebase 27's migration requirements](https://rnfirebase.io/migrating-to-v27) require Kotlin 2.4+ and SPM/dynamic Apple frameworks; the app retains Kotlin 2.2, Firebase 26.4 and its working static/CocoaPods configuration. GoogleSignIn iOS 10.1 supports AppCheck 12, but the published React Native wrapper 16.1.5 pins GoogleSignIn ~>9.0. Upgrade the wrapper through a supported release, migrate the toolchain and validate both native platforms before accepting Firebase 27. Do not suppress metadata checks or force an unvalidated native SDK override to satisfy CI.

AdMob 17.3.1 removes automatic initialization only from its Next-Gen Android backend. The app preserves classic mode and existing consent gates. Purchases 10.15.0 retains hybrid dependencies 19.12.0 and adds optional adapter identification; no automatic AdMob adapter is enabled. Existing manual revenue events remain analytics-gated and are not duplicated. Automatic merge eligibility still excludes native updates; the native PR's regenerated lockfile and follow-up CI succeeded, so its manual review is intentional.

## 24 November 2026 security and pin review

GitHub reported seven Dependabot security alerts on transitive packages, and [issue #921](https://github.com/kunal26das/yify/issues/921) listed ten pins needing review against main after the November 24 dependency integration. None of the advisories has a backport for the installed majors, so each vulnerable copy moves to the first fixed major through an exact override scoped to its consumers. Unscoped overrides would also replace the minimatch 3 copies used by ESLint 9 and glob 7, and the EAS compatibility pin, which call the default export as a function.

| Advisory | Package | Vulnerable | Installed before | Override |
| --- | --- | --- | --- | --- |
| [GHSA-m9gg-hp2v-232j](https://github.com/advisories/GHSA-m9gg-hp2v-232j), [GHSA-f596-whhp-79r4](https://github.com/advisories/GHSA-f596-whhp-79r4) | `@grpc/grpc-js` | < 1.13.6; 1.14.0–1.14.4 | 1.9.16 under Firestore 4.19.0 | 1.14.7 |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | `minimatch` | 7.0.0–11.0.0 | 9.0.9 and 10.2.6 in both installations | 11.0.9 for `@electron/universal`, `@expo/fingerprint`, `@typescript-eslint/typescript-estree`, `app-builder-lib` and `@oclif/core` |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | `glob` | 9.0.0–14.0.1 | 13.0.6; release 10.5.0 and 13.0.7 | 14.0.6 for `@sentry/bundler-plugins`, `@expo/config-plugins`, `@expo/config` and `sucrase` |
| [GHSA-4528-x5fx-h6hg](https://github.com/advisories/GHSA-4528-x5fx-h6hg) | `joi` | 18.0.0–18.3.0 | release override 18.2.9 | 18.3.2 |

Minimatch 11 removes `makeRe()`, `Minimatch#regexp`, the `AST` class, the `debug` option and internal matching helpers. Glob 14 adopts minimatch 11 and changes walker internals and leading-slash `ignore` handling. Every overridden consumer calls only retained entry points: `minimatch()` with `dot` or `matchBase`, `new Minimatch()` with `match`, `negate`, `pattern` and `set`, and `glob()`, `globSync()` or `sync()`. Electron Builder's `hasMagic` treats non-string `set` entries as magic, which remain non-strings in 11. `@grpc/grpc-js` stays within major 1 and is used only by Firestore's Node build; the app talks to Firestore over REST.

EAS CLI 27.11.0 still validates provisioning-profile bundle identifiers with `__importDefault(require('minimatch')).default`. Minimatch 11's CommonJS build sets `__esModule` without a `default` export, so the exact `eas-cli/minimatch` 5.1.9 compatibility pin stays; it is below the vulnerable range.

Issue #921 pins advance within their compatible majors: the Babel 7 regexp helper 7.29.14 with regexpu-core 6.5.4 and regjsparser 0.14.1, which the helper and regexpu-core require; Material Symbols 0.4.54; Electron-to-Chromium data 1.5.493; the private Babel 7 alias 7.29.13; and release-console parse-duration 2.1.11 and tar 7.5.23. Newer majors stay excluded for recorded reasons: Babel 8 for the helper and alias, regjsparser 1.0 outside regexpu-core's `^0.14.0`, and minimatch above 5 for EAS. Exact candidate and consumer records are in the watcher policy, so any newer release or consumer change reopens review.

Both lockfiles are regenerated; frozen installs are fixed points, postinstall verifies 105 native guards and the tooling and Firebase policies, and neither lockfile contains a version inside any of the four advisories' ranges.

## 16 December 2026 security and pin review

GitHub reported 64 open Dependabot alerts from 38 advisories against eight transitive packages in the two lockfiles, and two more on 16 December for a semver advisory: 66 alerts from 39 advisories against nine packages. Where a consumer's declared range admits a fixed release, the stale lock entry is removed and Yarn resolves the fix inside that range. Where it does not, an exact override scoped to that consumer moves the copy to the first fixed line. Cross-spawn's [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), which had no open alert, is fixed by the same version.

| Advisory | Package | Vulnerable | Installed before | Fix |
| --- | --- | --- | --- | --- |
| [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh), [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f) | `cross-spawn` | 7.0.0 to before 7.1.1 | 7.0.6 in both installations | 7.1.2 inside the declared `^7` ranges |
| [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) | `glob` | up to 14.0.5; 14.0.0 to 14.0.5 since 21 December | 7.2.3 under `@electron/asar` 3.4.1; release 6.0.4 under rimraf 2.4.5 | `@electron/asar` 4.3.4 for `app-builder-lib`, which brings glob 14.0.9; release `**/mv/rimraf/glob` 15.0.5 |
| [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w) | `minimatch` | 11.0.6 to 11.0.9 | the 11.0.9 overrides in both installations | 11.0.13 for the same consumers; `@electron/universal` 3.0.6 needs no override |
| [GHSA-w73w-hhm4-q25p](https://github.com/advisories/GHSA-w73w-hhm4-q25p) | `node-forge` | up to 1.4.3 | 1.4.3 under Expo CLI and EAS CLI | 1.4.5, inside `^1.4.0` and through a release override |
| [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) | `semver` | before 5.7.3; 6.0.0 to before 6.3.2; 7.0.0 to before 7.8.6 | 5.7.2 under tiny-async-pool 1.3.0; 6.3.1 for the `^6` ranges of the Babel 7 packages, `@electron/get` 3.1.0 and ESLint plugins; 7.8.5 for the `^7` ranges; 7.7.4 for `app-builder-lib`'s `~7.7.3`; release 7.5.2 and 7.5.4, exact dependencies of `@expo/eas-json` and EAS CLI 27.11.0 | 5.7.3, 6.3.2 and 7.8.6 inside the declared ranges; 7.8.6 through `**/app-builder-lib/semver` and the release `**/@expo/eas-json/semver` and `**/eas-cli/semver` overrides |
| 23 advisories listed below | `tar` | before 8.0.0, 8.0.2 or 7.5.24 | 7.5.22 for `app-builder-lib` and node-gyp 12; release 7.5.23 for EAS CLI | 8.1.9 through `**/app-builder-lib/tar`, node-gyp 13.2.0 for `@electron/rebuild`, and the release `tar` override |
| [GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44) | `terser` | 5.0.0 to before 5.51.3 | 5.51.2 under Metro's minifier | 5.51.4 inside `^5.15.0` |
| [GHSA-7487-9gcw-9w8w](https://github.com/advisories/GHSA-7487-9gcw-9w8w), [GHSA-9g4r-f5gq-qjrr](https://github.com/advisories/GHSA-9g4r-f5gq-qjrr), [GHSA-c4gv-fww2-jp3r](https://github.com/advisories/GHSA-c4gv-fww2-jp3r), [GHSA-j7r2-xppq-m353](https://github.com/advisories/GHSA-j7r2-xppq-m353), [GHSA-mxfr-rg9v-vp3c](https://github.com/advisories/GHSA-mxfr-rg9v-vp3c), [GHSA-pgmr-8h6h-x8vv](https://github.com/advisories/GHSA-pgmr-8h6h-x8vv), [GHSA-v36f-rjg3-3v46](https://github.com/advisories/GHSA-v36f-rjg3-3v46), [GHSA-v674-7268-hvqh](https://github.com/advisories/GHSA-v674-7268-hvqh) | `websocket-driver` | before 0.8.3 | 0.7.5 under faye-websocket 0.11.4 for Firebase Realtime Database's Node client | 0.8.3 inside `>=0.5.1`, with websocket-extensions 0.3.0 |
| [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) | `ws` | 7.0.0 to before 7.5.14; 8.0.0 to before 8.23.0 | 7.5.13 and 8.22.0; release 8.21.1 for EAS CLI | 7.5.15 and 8.23.2 inside the declared ranges; release override 8.23.2 |

The tar advisories are [GHSA-25mm-r35j-6hgm](https://github.com/advisories/GHSA-25mm-r35j-6hgm), [GHSA-343g-5v7x-x325](https://github.com/advisories/GHSA-343g-5v7x-x325), [GHSA-3wwj-8j6r-q339](https://github.com/advisories/GHSA-3wwj-8j6r-q339), [GHSA-4pf9-5fpx-xmr6](https://github.com/advisories/GHSA-4pf9-5fpx-xmr6), [GHSA-5qxq-cgm8-6j7r](https://github.com/advisories/GHSA-5qxq-cgm8-6j7r), [GHSA-6wwr-g865-f46r](https://github.com/advisories/GHSA-6wwr-g865-f46r), [GHSA-72fp-85cc-g945](https://github.com/advisories/GHSA-72fp-85cc-g945), [GHSA-7c32-79xj-j3jp](https://github.com/advisories/GHSA-7c32-79xj-j3jp), [GHSA-9239-v992-p74f](https://github.com/advisories/GHSA-9239-v992-p74f), [GHSA-98v3-7xjr-fg83](https://github.com/advisories/GHSA-98v3-7xjr-fg83), [GHSA-9hmx-4f52-v64x](https://github.com/advisories/GHSA-9hmx-4f52-v64x), [GHSA-ffhw-4r4q-5cwv](https://github.com/advisories/GHSA-ffhw-4r4q-5cwv), [GHSA-gvrf-jx37-rjv5](https://github.com/advisories/GHSA-gvrf-jx37-rjv5), [GHSA-hqgx-p3r3-2cfg](https://github.com/advisories/GHSA-hqgx-p3r3-2cfg), [GHSA-jmj2-9c5q-vw73](https://github.com/advisories/GHSA-jmj2-9c5q-vw73), [GHSA-mhqm-9wj8-w7r4](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4), [GHSA-mpg7-vg3p-wc3m](https://github.com/advisories/GHSA-mpg7-vg3p-wc3m), [GHSA-p96f-8xj2-g85p](https://github.com/advisories/GHSA-p96f-8xj2-g85p), [GHSA-ph3c-p786-j4rp](https://github.com/advisories/GHSA-ph3c-p786-j4rp), [GHSA-qv2w-fc3h-pm27](https://github.com/advisories/GHSA-qv2w-fc3h-pm27), [GHSA-rgjp-p5j7-w36x](https://github.com/advisories/GHSA-rgjp-p5j7-w36x), [GHSA-wpwg-r92p-fjjh](https://github.com/advisories/GHSA-wpwg-r92p-fjjh), [GHSA-xm6h-2993-3ch9](https://github.com/advisories/GHSA-xm6h-2993-3ch9). None has a 7.x fix except GHSA-ph3c-p786-j4rp, so every copy moves to tar 8, a new API: no callbacks, `extract()` without an input returns a promise instead of a writable stream, and entries are `Response`-shaped instead of async-iterable streams. The calls that Electron Builder and EAS builds make are `create()` and `extract()` with a `file`, `list()` with `onentry`, and `onWriteEntry`, which version 8 keeps. Version 8's write entries carry no `stat`, so EAS CLI's `onWriteEntry` hook, which sets the owner write bit on directories through `entry.stat`, no longer does anything; `portable: true` in the same call sets that bit instead. A release test packs a project with a read-only directory through EAS CLI's own archive function and checks the prefix, links, metadata and that the directory is archived with mode 0755. EAS CLI's archive function also packed this repository from a standalone clone of this branch: the system `tar` extracts the same tree as EAS CLI's shallow project copy, which is what `eas build:inspect --stage archive` writes, and the archive has the same entries, modes and contents as one made with tar 7.5.23. EAS CLI 28.4.1 still pins tar 7.5.22 exactly, so there is no upstream release to wait for.

Two EAS commands that this repository does not run stop working under tar 8: `eas new` pipes the template download into `extract()`, and `eas upload` reads a fingerprint by iterating a tar entry. Both fail with tar 8.1.9 and work with tar 7.5.23. Use a separate EAS CLI installation if either is ever needed.

`app-builder-lib` 26.18.0 pins `@electron/asar` 3.4.1 and `@electron/universal` 2.0.3; the overrides move them to the majors that drop glob 7 and minimatch 9. Both are ES modules that require Node.js 22.12 or later, and they export the `createPackageFromStreams`, `statFile` and `makeUniversalApp` functions that Electron Builder already loads with a dynamic `import()`. `@electron/rebuild` gets node-gyp 13.2.0, which depends on tar 8 natively. Release-console logging still loads bunyan, whose log rotation calls rimraf 2.4.5 through mv 2.1.1 only with `disableGlob: true`, so glob 15 is loaded but never called; a release test removes a path containing glob characters while a lookalike path survives. The override is scoped to rimraf under mv, so any other rimraf 2 or 3 keeps the glob it declares.

On 21 December GitHub narrowed GHSA-c6wh-w8c3-cv3g to glob 14.0.0 to 14.0.5 and withdrew its two alerts, because glob 7.2.3 and 6.0.4 are outside the new range. Both glob overrides stay: they were exercised at runtime and keep Electron Builder's ASAR packaging and the release console's rimraf off glob majors that are no longer maintained.

The other fixes stay inside their consumers' declared ranges. A faye-websocket 0.11.4 client round-trips text, large and binary frames and a clean close through websocket-driver 0.8.3; each installed ws copy round-trips compressed frames; node-forge 1.4.5 produces the same PKCS #12 fingerprint as 1.4.3; and terser 5.51.4 emits the same code and mappings as 5.51.2, dropping only the input `sourcesContent` that the advisory concerns, which Metro does not read. Release tests also exercise ws frames and node-forge certificate parsing through EAS CLI.

semver 7.8.6 replaces the regular expression that removes whitespace between a comparator and its version with a scanner that keeps the expression's match boundaries, so long runs of `v` or `=` no longer take quadratic time; 6.3.2 and 5.7.3 backport only that change. The 7.x overrides also bring every release between the replaced copies and 7.8.6. Their notes change range parsing in 7.5.4 (each range set is trimmed), 7.6.3 (parse and format optimizations), 7.7.3 and 7.8.1 (build metadata in x-ranges and comparators), 7.8.3 and 7.8.5 (caret and tilde lower bounds, only with `includePrerelease`) and 7.8.4, which rejects a number after an x-range: `1.x.3` meant `>=1.0.0 <2.0.0-0` and is now invalid. Version parsing changes in 7.5.3 (identifier length limits) and 7.7.2 (prerelease identifiers that start with digits), and 7.6.1 drops the lru-cache dependency. Electron Builder parses the dependency ranges of the packaged tree with `validRange()` and `satisfies()`, `>=4.0.0` for electron-updater, and app, Electron, macOS and actool versions. EAS CLI checks its own version against `cli.version` in `eas.json` (`>= 24.7.0`), checks Expo SDK versions against fixed ranges such as `>= 41.0.0` and `< 53.0.0`, and reads SDK, expo-updates, Xcode and app versions. `@expo/eas-json` only validates build-profile tool versions, here `node` 24.19.0. None of them sets `includePrerelease`. For each replaced copy (5.7.2, 6.3.1, 7.5.2, 7.5.4, 7.7.4 and 7.8.5) and its replacement, 3,309 distinct range strings, which are every range in the installed root and release manifests, both lockfiles' patterns and the literals above, give the same `validRange()` result, strict and loose, the same formatted range and the same `satisfies()` result over 667 versions, and 671 versions give the same `valid()`, `clean()`, `prerelease()`, `coerce()`, `inc()`, `gte()`, `lt()` and `major()` results. The same comparison flags `1.x.3`, which no consumer parses.

[GHSA-rwwr-mcmf-whxp](https://github.com/advisories/GHSA-rwwr-mcmf-whxp), revised on 21 December, lists plist before 5.0.1. That range matches plist 3.1.0 and 3.1.1 under Electron Builder, `@electron/osx-sign`, `@electron/universal` and simple-plist, and 3.1.1 under the release console's app-info-parser and simple-plist. GitHub opened one alert, for the root lockfile's development dependency, and dismissed it automatically. The flaw is in `parseBinary()`, which plist added in 5.0.0 and fixed in 5.0.1; plist 3.x parses only XML and has no binary parser, so these copies are not affected. plist 4 and later are ES-module-only, and every consumer loads it through CommonJS `require()` or a default import, including simple-plist, which xcode loads for every iOS prebuild, so the copies stay on 3.x.

node-gyp 13 and its `nopt` and `abbrev` dependencies require Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`, and Yarn 1 enforces engines during install. CI uses Node.js 24, the compile-only Android QA and EAS profiles pin 24.19.0, and tar 8 requires Node.js 22, so a local install now needs one of those Node.js lines.

The watcher's `eas-cli/minimatch` record moves to minimatch 11.0.13: its CommonJS build still sets `__esModule` without a default export, so EAS CLI's bundle-identifier check keeps the 5.1.9 compatibility pin, which is outside both minimatch advisories. The Babel compatibility records are unchanged and still reopen review when the registry moves.

Both lockfiles are regenerated; frozen installs are fixed points, postinstall verifies 105 native guards and the tooling and Firebase policies, and a scan of each lockfile against the full GitHub advisory records of the 39 advisories finds no version inside any advisory range. The same scan against every npm advisory updated since 1 December matches only the unaffected plist copies.

## 22 December 2026 EAS CLI installation review

Google Play publishing has ended, so the release console and its `release/` installation are removed. EAS CLI still deploys yify.expo.app, which serves catalog data to installed Android apps, so it moves to `tools/eas-cli`: a standalone manifest with its own lockfile, outside the Yarn workspaces, that declares only `eas-cli` 27.11.0. The Hosting deployment holds Expo and Sentry credentials, so it keeps installing EAS CLI from that frozen lockfile instead of resolving one with `npx`.

Of the console's 22 overrides, the 19 that match a package under EAS CLI 27.11.0 move unchanged: protobufjs, uuid, tar, ws, node-forge, joi, yaml, ajv, nanoid, diff and ts-deepmerge, and the scoped `eas-cli/minimatch`, `**/@expo/config-plugins/glob`, `**/@expo/config/glob`, `**/sucrase/glob`, `**/@oclif/core/minimatch`, `**/mv/rimraf/glob`, `**/@expo/eas-json/semver` and `**/eas-cli/semver`. The esbuild override served only tsx, a console development dependency. The adm-zip and parse-duration overrides matched no dependency in the console's lockfile either; their lock entries were unreferenced. All three leave with Ink, React, Electron, tsx, TypeScript and app-info-parser.

The new lockfile is the console lockfile pruned by an offline install. Its 449 entries, covering 388 packages, are each identical to an entry in `release/yarn.lock` at the reviewed revision, so no installed version moves and the 16 December advisory scan still covers them. A frozen install is a fixed point.

The watcher's `eas-cli/minimatch` record moves to `tools/eas-cli/package.json` with the same candidates, consumer and reason: EAS CLI 27.11.0 still loads minimatch through `__importDefault` for provisioning-profile validation, and the installed copy under it is 5.1.9.

The console's EAS compatibility tests move with it as plain JavaScript files in `tools/eas-cli`, which call the installed EAS CLI and the packages it loads. `yarn test` there runs every `*.test.mjs` file in the "Test locked EAS CLI" CI job and in Dependabot's clean reinstall of this directory, which both also check that `scripts/eas.sh` runs the locked version. Every consumer that an override moves outside its declared range is exercised by one of them, including the iOS-only paths, or shown to load the overridden package only from code that this repository does not run:

| Override | Consumers moved outside their declared range | Test in `tools/eas-cli` |
| --- | --- | --- |
| tar 8.1.9 | EAS CLI | `archive.test.mjs`: project archives |
| uuid 14.0.3 | EAS CLI, xcode 3.0.1, `@expo/steps`, `@expo/bunyan` and `@expo/rudder-sdk-node` | `archive.test.mjs`, whose archive and metadata names come from EAS CLI's `v4()`; `projects.test.mjs`: Xcode project identifiers; `configuration.test.mjs`: custom-step script names; `logs.test.mjs`: analytics log record and event identifiers |
| nanoid 6.0.2 | EAS CLI | `credentials.test.mjs`: App Store API key names |
| node-forge 1.4.5 | EAS CLI | `credentials.test.mjs`: provisioning-profile validation, which also covers the `eas-cli/minimatch` pin |
| joi 18.3.2 | EAS CLI, `@expo/eas-json`, `@expo/steps` and `@expo/eas-build-job` | `configuration.test.mjs`: the committed profiles and the build-profile, submission, credentials, custom-step and build-job schemas |
| `**/@expo/eas-json/semver` and `**/eas-cli/semver` 7.8.6 | `@expo/eas-json` and EAS CLI | `configuration.test.mjs`: build-profile tool versions and the committed `cli.version` constraint |
| diff 9.0.0 | EAS CLI and ts-node | `projects.test.mjs`: fingerprint diff; `commands.test.mjs`: ts-node, under the help plugin's older `@oclif/core`, loads diff only in its REPL |
| `**/@expo/config-plugins/glob` 14.0.6 | config-plugins 55.0.7, 55.0.12 and 10.1.2 | `projects.test.mjs`: Xcode project, scheme, Info.plist, entitlements and Android activity lookup, with CocoaPods paths ignored |
| `**/@expo/config/glob` 14.0.6 | `@expo/config` 55.0.10 and 11.0.13 | `projects.test.mjs`: native project detection |
| `**/sucrase/glob` 14.0.6 | sucrase 3.35.0 | `projects.test.mjs`: only sucrase's command line loads glob, and EAS's fallback for iOS entitlements evaluates a TypeScript app config through sucrase |
| `**/mv/rimraf/glob` 15.0.5 | rimraf 2.4.5 under bunyan's mv | `logs.test.mjs`: log rotation removes a path literally |
| ws 8.23.2 | EAS CLI | `logs.test.mjs`: realtime log frames |
| protobufjs 8.8.1 | Centrifuge 5.7.1 | `logs.test.mjs`: EAS loads Centrifuge's JSON client, and protobufjs is never loaded |
| `**/@oclif/core/minimatch` 11.0.13 | `@oclif/core` 4.14.0 under EAS CLI and under its autocomplete plugin | `commands.test.mjs`: both copies load EAS's core plugins |
| ts-deepmerge 8.0.0 | EAS CLI | `commands.test.mjs`: only `eas new` imports it |

yaml 2.9.1, ajv 8.20.0 and `eas-cli/minimatch` 5.1.9 are the exact versions EAS CLI 27.11.0 declares, and the other declared ranges, `^2.9.1` in `@expo/steps` and `^8.0.0` in ajv-formats, admit them, so they move no consumer.

ts-deepmerge 8 exports only a named `merge`, and EAS CLI's one import of it reads a default export, so the app config that `eas new` writes gets no merge function. `eas new` also fails with tar 8, and this repository does not run it. The test fails if any other EAS module imports ts-deepmerge, or if its default export returns.
