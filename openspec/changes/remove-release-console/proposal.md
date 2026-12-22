# Proposal

## Why

Google Play publishing has ended, and on 2026-12-22 the owner asked to remove the release console. The console under `release/` drove Android store releases, kept the `release/releases.json` ledger of shipped binaries and refused OTA updates for runtimes without a ledger entry; it has no remaining job. Several workflows and scripts existed only to run it or to publish to Google Play. EAS CLI, installed from the console's lockfile, is still needed: `deploy-hosting.yml` deploys yify.expo.app after every green main CI, and that deployment also serves catalog data to installed Android apps.

## What Changes

- Install EAS CLI 27.11.0 from `tools/eas-cli`, a standalone manifest outside the Yarn workspaces with its own lockfile, carrying only the console overrides that still match a package under EAS CLI. Point `scripts/eas.sh` and the Hosting deployment at it, port the console's EAS dependency compatibility tests, and add a CI job that installs it frozen, runs those tests and checks the locked version through `scripts/eas.sh`.
- Retarget Dependabot, the clean reinstall, the lockfile automation, the exact-pin checker, the dependency watch and the pin-review record from `release/` to `tools/eas-cli`, with the same merge eligibility.
- **BREAKING** for maintainers: remove the release console (`release/`, `yarn release`, its CI job and tsconfig exclude), the one-off 1.8.14 OTA workflow and its controller, the production AAB verification workflow with its candidate file and verifier, `scripts/play-upload.sh`, the `submit:android` and `submit:android:play` scripts, the eas.json submit profiles and the live privacy preflight's hardcoded `play-production` name.
- Update the living docs to say that the web ships by pushing to `main` or with `yarn deploy:hosting:prod`, that there is no store publishing, and when an OTA can reach installed apps.
- Archive the OpenSpec changes for the Android 1.8.25 and 1.8.26 releases and the Android crash release without merging spec deltas. 1.8.25 had completed; Google Play publishing ended before the other two could, so their remaining store steps are recorded as not completed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. No canonical spec covers the release console, store publishing or OTA delivery, and app behaviour is unchanged. The change declares `skip_specs: true`.

## Impact

Success means: no living doc, workflow or script refers to `release/`, `yarn release`, the ledger or Play uploads, apart from tests that reject the removed scope or the retired `play-production` profile name, or guard compile-only QA; `scripts/eas.sh --version` reports the locked EAS CLI 27.11.0 without the console; the Hosting deployment, Dependabot and the dependency checks use `tools/eas-cli`; and the required checks keep their names. Other active OpenSpec changes keep their historical references, and the three archived changes keep their records unchanged apart from a closure note and the marking of unfinished tasks as not completed.

Verified current behaviour: installed Android apps run runtime 1.8.33 or older and read catalog data from EAS Hosting. After #1143 main is runtime 1.8.34, so an OTA built from main reaches no installed app; an OTA for installed apps needs source on their runtime and the owner's explicit approval.

Non-goals: no change to the app, the web export, the catalog API, local Android builds, compile-only QA, the native library check, the R8 artifact test, crash reporting or Sentry. Nothing is built, deployed or published by this change. Archived OpenSpec changes, dated incident documents and past evidence stay as written.
