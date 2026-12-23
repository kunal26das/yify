# Releases

[Back to README](../README.md)

Google Play publishing has ended. Yify v2 ships web first: the website and its API on EAS Hosting, the desktop app, and an Android build for testers. Every merge into `main`, deployment, alias switch and upload needs the owner's go-ahead; agents never deploy.

## Versions

- `package.json` `version` is also the native runtime (`runtimeVersion`), and `versionCode` is the Android version code. Bump both whenever native code changes: dependencies, `app.json`, `app.config.js`, `plugins/`, `patches/` or `android/`.
- v2 is version 2.0.0 with runtime exactly `2.0.0` and version code 118, above main's 117. An update is never published onto a 1.8.x runtime.

## Order

1. **Gates** pass on the final commit: `yarn check:pins`, `yarn typecheck`, `yarn lint`, `yarn test`, `yarn check:expo`, `yarn check:release`, `yarn export:web && yarn check:web`, and the browser checks.
2. **Firestore rules** deploy first when a release changes sync. The rules stay additive over v1's: every v1 path is unchanged.
3. **Web and API:** `redesign/v2` merges into `main`, the web export and the API deploy to EAS Hosting through `scripts/eas.sh`, and the deployment is loaded in a browser before it is called live. `yarn deploy:web:preview` deploys the unlisted preview alias (`yify--v2.expo.app`).
4. **Android tester build:** a release APK sent to the Firebase App Distribution group by the lead (decision 4 in the handoff's "Rebuild on the original sources"). Its signature differs from the Google Play builds of v1, so testers uninstall v1 first; data that was not synced to an account stays on the old install.

## Over-the-air updates

`yarn update:android` publishes to binaries of the same runtime only. `scripts/eas.sh` runs `scripts/check-ota-compat.mjs` first and refuses when native inputs changed since the binary was built.

## Checks built into `scripts/eas.sh`

`scripts/eas.sh` runs the EAS CLI locked in `tools/eas-cli` (install it once with `yarn --cwd tools/eas-cli install --frozen-lockfile`) and takes `EXPO_TOKEN` from the environment or from `~/.yify-release.json`.

Production Android builds and submissions first check that the privacy policy and its folder twin are publicly reachable (`scripts/check-live-privacy.mjs`). `node scripts/check-live-privacy.mjs --url <URL>` checks any deployed privacy page the same way.

## Rollback

- Website and API: point the production alias back at the previous deployment with `yarn eas deploy:alias --prod --id=<deploymentId>`.
- Updates: `yarn eas update:rollback`.
