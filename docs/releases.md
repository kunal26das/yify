# Releases

[Back to README](../README.md)

Yify ships three ways: an Android binary on Google Play (`io.github.kunal26das.yify`), JavaScript updates over the air (EAS Update) for that binary, and one web deployment on EAS Hosting at `https://yify.expo.app`, which also serves the `/api/v2` routes the Android app calls. Every step that touches a store, a console or a deployment needs the owner's approval: the production build, the submission, the listing and rollout edit, each rollout expansion or halt, and every production deployment.

Run EAS only through `scripts/eas.sh` (the `yarn eas`, `yarn build:*`, `yarn submit:*` and `yarn update:*` scripts call it). It takes `EXPO_TOKEN` from the environment, or from `~/.yify-release.json` when that file exists, or uses an `eas login` session, and pins `eas-cli` 27.11.0.

## What ships how

| Change | Ships as | Reaches |
| --- | --- | --- |
| Native: the dependency sections of `package.json`, a native package in `yarn.lock`, `app.json`, `app.config.js`, `plugins/`, `patches/` or tracked `android/` | a store binary with a new `version` | Play users, through a staged rollout |
| JavaScript and assets only | an OTA update for the current runtime, or the next binary | installed binaries whose runtime equals `version` |
| Web pages, the `/api/v2` routes, the legal pages | a merge to `main` | everyone at once |

Aim for at most two store releases a month: batch native changes, including native Dependabot updates, into one binary.

## Versions

- `package.json` `version` is both the marketing version and the runtime: `app.config.js` copies it into `runtimeVersion`. An OTA update reaches only binaries with the same runtime, so **bump `version` whenever native code changes**. `APP_VERSION` in `src/core/config/app.ts` must equal it; `tests/plugins/app-config.test.cjs` fails otherwise.
- `package.json` `versionCode` is the highest code Play has ever accepted plus one; `app.config.js` copies it into the Android `versionCode`. A failed upload consumes nothing. An accepted upload consumes its code even if it never rolls out, and Play refuses a code it already has, so a code is never reused. 2.0.0 is 116.
- Before a version's first production rollout, a native fix may bump only `versionCode` and keep `version`, because no OTA update can exist yet for that runtime. Check it: `yarn eas update:list` (or the EAS dashboard) must show no update on the Production channel's branch for runtime `<version>`.

## Store release

Before the first build of a release:

- The gates are green on the release commit: `yarn check:pins`, `yarn typecheck`, `yarn lint`, `yarn test`, `yarn check:expo`, `yarn export:web && yarn check:web`, `yarn check:release`, plus the `Firestore rules` and `Native crash guards` CI jobs when their inputs changed.
- A release that changes sync has its `firestore.rules` deployed and verified first ([Firestore rules](#firestore-rules)).
- Play Console: the privacy policy URL is `https://yify.expo.app/privacy.html` and the Data safety deletion URL is `https://yify.expo.app/delete-account.html` (the folder form once caused a rejection); Data safety covers every version Play still distributes; the target audience is 13+ with a current IARC rating; the app-level trader status points at `https://yify.expo.app/terms.html`.
- EAS: `SENTRY_AUTH_TOKEN` exists as a secret, so builds upload source maps and native symbols.

Steps:

1. **Bump** `version` (if native code changed) and `versionCode` in `package.json`, and `APP_VERSION`.
2. **Build:** `yarn build:android:production`. `scripts/eas.sh` first runs `scripts/check-live-privacy.mjs`, which requires `/privacy.html` and `/privacy/` on `yify.expo.app` to return the policy. The production profile sets `EXPO_UPDATE_CHANNEL=Production`, `SENTRY_ENVIRONMENT=production` and `EXPO_PUBLIC_ADMOB_MODE=live`, and signs with the upload key stored in EAS (`credentialsSource: remote`); never let EAS generate a new key for the published app.
3. **Verify without any Play upload.** Download the AAB and the previous version's production AAB and build device APKs from both with the upload keystore, so both carry the same signature: `bundletool build-apks --bundle <aab> --output v2.apks --ks <upload keystore> --ks-key-alias <alias>`, then `bundletool install-apks --apks <apks>`. A Play-installed build carries the Play App Signing certificate and would refuse the upload-key candidate. Then:
   - run the [release checklist](#release-checklist);
   - install the previous version, seed it with real data (watchlist, diary, lists, region, services, theme, consent, signed in), install the candidate over it, and check that everything carried over, offline first and then online;
   - crash it on purpose: `adb shell am crash io.github.kunal26das.yify` must produce a Sentry event with environment `production`, release `<version> (<versionCode>)`, symbolicated Java frames and the `installer` and `split_count` tags.
4. **Tag** the built commit and push the tag, which the OTA guard compares against: `git tag android-v<version> <sha> && git push origin android-v<version>`.
5. **Submit:** `yarn submit:android:production --id <buildId>`. EAS Submit uploads the build once, to the production track, as a `draft`; it starts no rollout. There is no internal-track upload: Play refuses a version code it already has, so the code goes up exactly once.
6. **Publish:** `yarn release:play --version-code <n> --user-fraction 0.2 --images <dir> --dry-run` validates the edit and deletes it; then run the same command without `--dry-run`. One Play edit carries every listing language in `store-listing/`, the phone and tablet screenshots, feature graphic and icon from `<dir>`, the release notes from `store-listing/release-notes/`, and the production release at 20 % `inProgress`; it is validated, then committed. `scripts/play-release.mjs` runs the privacy preflight first, reads the service-account key path from `PLAY_SERVICE_ACCOUNT_JSON`, refuses to run when Play lists a language that has no file, and deletes the edit on any failure. `--list-languages` prints the listing languages Play has.
7. **Watch for 48 hours** against the [halt criteria](#halt-criteria), plus the 7-day `player.start` metric for trailer playback. Then expand with `yarn release:play --track-only --user-fraction 0.5`, and later `--user-fraction 1`.

### Halt criteria

Count only events from Play installs: Sentry `installer:com.android.vending` with a `split_count` other than `0` (the saved query `installer:com.android.vending !split_count:0`). Emulator farms install base-only APKs outside Play and produce startup crashes that no real device shows; their signatures are in [telemetry](telemetry.md#emulator-farms).

Halt with `yarn release:play --track-only --halt` on any of:

- a new Sentry crash issue with 3 or more users;
- a `SoLoader`, `UnsatisfiedLinkError` or `couldn't find DSO` crash on a retail-plausible device;
- a Play vitals user-perceived crash rate above 1.09 % or ANR rate above 0.47 % (Play's bad-behaviour thresholds);
- purchase failures: `purchases.purchase` operations ending in `unknown`, a rise in `purchase_result` `failed` or `not_granted`, or user reports.

A halted release needs a fixed binary with a new `versionCode`.

### Release checklist

- [ ] Permissions: `aapt2 dump permissions` on the arm64 base APK lists none of `ACCESS_COARSE_LOCATION`, `POST_NOTIFICATIONS`, `com.google.android.c2dm.permission.RECEIVE`, `READ_APP_BADGE` or the launcher-badge permissions.
- [ ] Crash capture: the preview-build test crashes reach Sentry ([development](development.md#sentry-test-crashes)), and the production crash of step 3 does.
- [ ] No RevenueCat web code in the Android bundle: `unzip -p base.apk assets/index.android.bundle | strings | grep -c rcb-pricing-table` prints `0`.
- [ ] NIO desugaring is in the DEX (Android 7.x crashes at launch without it, YIFY-2Z): `bundletool build-apks --mode=universal --bundle app-release.aab --output universal.apks --ks <upload keystore> --ks-key-alias <alias>`, unzip `universal.apk`, then `apkanalyzer dex packages universal.apk | grep -E '^C .* j\$\.nio\.file\.Path$'` prints at least one line.
- [ ] App Links: `adb shell pm get-app-links io.github.kunal26das.yify` reports `yify.expo.app: verified` on the upload-key build.
- [ ] Size: `bundletool get-size total --apks v2.apks` shows an arm64 download of at most 21 MB; the installed size (Settings › Apps › Yify › Storage) is at most 55 MB.
- [ ] Cold start: `adb shell am start -W -n io.github.kunal26das.yify/.MainActivity` five times on a mid-range device; record the TTID p50 in the release notes; target at most 1.5 s.
- [ ] The build installs and launches on an API 25 (Android 7.1) and an API 36 emulator.
- [ ] Play's pre-launch report shows no new crash cluster on real-device models.

## Over-the-air updates

`yarn update:android --message "<what changed>"` publishes the current source to the Production channel for the runtime in `package.json`. Then upload its source maps: `npx sentry-expo-upload-sourcemaps dist`.

- An update reaches only binaries whose runtime equals `version`. Never publish current code under an older runtime label: backport the fix onto that binary's source (its `android-v<version>` tag) instead.
- `scripts/eas.sh` runs `scripts/check-ota-compat.mjs` before any `update` command. It requires the tag `android-v<version>` and refuses, printing the differing paths, when `yarn.lock`, `app.json`, `app.config.js`, `plugins/`, `patches/` or tracked `android/` differ from the tag, or when the `dependencies`, `devDependencies`, `resolutions`, `workspaces` or `expo` fields of `package.json` do.
- The app checks for an update on every cold start, downloads it in the background and applies it on the next cold start. There is no prompt and no in-session reload.
- The emergency switch for ads is an OTA update that sets `ADS_ENABLED = false` in `src/features/monetization/ads/adPolicy.ts`. There is no remote flag.

## Web

- A push to `main` runs `.github/workflows/deploy-web.yml`: install, `yarn export:web` with the `EXPO_PUBLIC_*` repository secrets, `yarn check:web`, source-map upload to Sentry (the maps are then removed from the export), `eas deploy --prod`, and the live checks `scripts/check-live-web.mjs`, `scripts/check-live-privacy.mjs --url https://yify.expo.app/privacy.html` and `scripts/check-legacy-contract.mjs`. Pushes that change only Markdown, `docs/`, `store-artifacts/` or the Dependabot config do not deploy.
- A manual run of the workflow without "production" deploys to the fixed preview alias `https://yify--v2.expo.app` and runs the preview checks; the alias is `noindex`. `yarn deploy:web:preview` does the same from a workstation.
- Record the production deployment id before each merge to `main`, so a rollback is one command.
- The same deployment keeps the legacy `/api/catalog/*` route answering Yify 1.8 clients until `YIFY_LEGACY_CATALOG=gone` retires it.
- Repository secrets (environment `production`): `EXPO_TOKEN`, `SENTRY_AUTH_TOKEN`, `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`, `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `EXPO_PUBLIC_FIREBASE_APP_ID`, `EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID` and `EXPO_PUBLIC_REVENUECAT_WEB_KEY`.
- EAS environments: `TMDB_API_KEY` in `production` and `preview` with **sensitive** visibility (EAS Hosting does not deploy secret-visibility variables); `curl -s https://yify.expo.app/api/v2/health` reports `"tmdbKey":"env"` when the deployment has it. The `production` environment never defines `EXPO_PUBLIC_API_ORIGIN` or `YIFY_API_FIXTURES`.
- A new web origin also needs Firebase Auth's authorized domains and the Google OAuth web client's redirect URI `https://<host>/__/auth/handler` before sign-in works there.

## Firestore rules

Deploy `firestore.rules` **before** any build or web deploy that depends on it, and confirm that the live ruleset equals the file (the Firebase console, or a REST `GET` of the released ruleset). The `Firestore rules` CI job must be green first; locally it is `npx --yes firebase-tools@15.36.0 emulators:exec --only firestore --project demo-yify-rules "node --test tests/firestore/rules.integration.cjs"` with JDK 21. Keep rule changes additive while older clients still write the older documents.

## Rollback

| What | How |
| --- | --- |
| Store rollout | `yarn release:play --track-only --halt`; ship the fix as a new binary with a new `versionCode` |
| OTA update | `yarn eas update:rollback` on the Production channel |
| Web and API | `yarn eas deploy:alias --prod --id=<deploymentId>` points production back at an earlier deployment at once |
| Native library packaging | 2.0 drops `useLegacyPackaging`. If Play installs show `SoLoader` crashes, restore it in a hotfix binary. |

## Store listing

The listing text lives in `store-listing/`: one `<language>.json` per Play listing language with `title` (at most 30 characters), `shortDescription` (80) and `fullDescription` (4,000); release notes in `release-notes/<language>.txt` (500); and, per language, the words the listing must never use in `banned-words.json`. `tests/scripts/store-listing.test.cjs` enforces the limits and the banned words. Play has one listing language today, `en-US`; when `--list-languages` reports another, add its translated files before the next edit. The owner approves the text and images before they ship, and only the one edit of step 6 publishes them.

Data safety and the privacy policy must cover every version Play still distributes. Keep the 1.8 declarations and the "Yify 1.8 and earlier" section of the policy until 2.0.0 is at 100 % and no track distributes 1.8.x, then remove them together, along with the matching subsection of the [processing register](privacy-processing-register.md).
