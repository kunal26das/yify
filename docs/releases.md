# Releases

[Back to README](../README.md)

Google Play publishing has ended. Yify ships web first: the website and its API on EAS Hosting, the desktop app, and an Android build for testers. A merge into `main` deploys production unless only documentation or the Dependabot settings changed since the last production deploy. Merges into `main`, deployments, alias switches and uploads need the owner's go-ahead. Agents never deploy.

## Versions

- `package.json` `version` is also the native runtime (`runtimeVersion`), and `versionCode` is the Android version code. Bump both whenever native code changes: dependencies, `app.json`, `app.config.js`, `plugins/`, `patches/` or `android/`.
- Version 2 is at 2.0.1 with runtime exactly `2.0.1` and version code 119; 2.0.0 with version code 118 was the cutover release. By owner decision, no update from this tree is published onto a 1.8.x runtime. Version 1's procedure for an update to installed 1.8.x apps, which needs source on their runtime and the owner's explicit approval, is in `git show v1-final:docs/releases.md`.

## Web and API deploys

The workflow "Deploy web to EAS Hosting" (`.github/workflows/deploy-hosting.yml`) is the only way the website and its API reach production.

**Production.** Every push to `main` runs CI (`.github/workflows/ci.yml`). When that run succeeds, the deploy:

1. verifies the exact CI run attempt with `scripts/main-ci.mts validate`: a push or dispatch on `main` in this repository, successful, with "Typecheck and tests", "Web exports render and isolate catalog data" and "Test locked EAS CLI" each passed exactly once. A run that `main` has since moved past is skipped, because the newer commit's own run deploys;
2. compares the commit with the one that the last production deploy put on the site (`scripts/deploy-scope.mts`), and ends there without a deploy when only documentation or the Dependabot settings differ ([When a merge does not deploy](#when-a-merge-does-not-deploy));
3. runs `yarn check:release`, exports with `yarn export:web` and runs `yarn check:web`;
4. checks again that `main` still points at the exported commit (`scripts/main-ci.mts current`);
5. uploads the client source maps to Sentry and removes every map from the export (`scripts/web-deploy.mts upload-maps` and `strip-maps`), so no source map is ever public;
6. deploys `dist` with `scripts/eas.sh deploy --environment production --prod`, so the server reads the EAS production environment;
7. waits until `https://yify.expo.app` serves the deployment's entry script and its build identifier on four reads in a row (`scripts/web-deploy.mts wait`), checks that the entry bundle's map answers 404, and runs `check-live-web.mts`, `check-legacy-contract.mts` and `check-live-privacy.mts` against the site. `check-legacy-contract.mts` retries a 502 from the EZTV-backed `/api/catalog/shows` and `/api/catalog/episodes` routes after 2, 4, 8, 16 and 30 s, waiting at most 60 s in a run, and prints a `RETRY` line for each; any other status, body or header mismatch fails at once. The 502s that led to this retry were EZTV challenging the server's requests from US colos, not a cold edge cache ([fix](v2/handoff.md#fix-2026-12-24-eztv-answers-us-colos-again)). `check-live-web.mts` requests no EZTV-backed route. The build identifier is `/build.json`, which `scripts/finalize-web-export.mts` writes into every export: a hash of its client and server files, source maps aside. A change to server code alone leaves the entry script as it was but names a new build, so the wait holds until the alias has switched, which can take about 5.5 minutes after promotion ([fix](v2/handoff.md#fix-2026-12-24-the-deploy-waits-for-the-new-server-too)).

Deploys queue one at a time and never cancel each other. A failed step fails the run and alerts the lead; nothing rolls back on its own.

### When a merge does not deploy

A push to `main` skips the deploy when every file that differs between its commit and the commit on the site is on this list: the documentation, which is `docs/`, the OpenSpec records in `openspec/`, Markdown at the root of the repository, `.agents/`, `.claude/`, `.codex/` and `.github/pull_request_template.md`, and the Dependabot settings, `.github/dependabot.yml`, which GitHub alone reads.

The commit on the site is read from this workflow's own runs on `main`. It is the commit of the newest earlier run in which the steps "Deploy and promote to production" and "Wait for the site to serve the deployment, with no public source map" both passed. A live check that failed afterwards does not change which commit the site serves, so such a run still counts. The script looks past a run that never reached the promotion: one that `main` had moved past, a preview, or a run that skipped its deploy by this rule.

The two commits are compared as whole trees, so the answer covers every merge since that deploy and not the last one alone: documentation merged after code that never reached production still deploys that code. A changed mode counts, and a moved file counts as removed from its old path.

Everything else deploys, and so does any doubt: another deploy run that has not finished, a run that promoted without seeing the site serve the deployment, a run that does not show whether it promoted (one cancelled during the deploy, for example), and a comparison that fails or takes more than two minutes. Tooling that the site never loads, such as `scripts/agents/`, `tests/` and the pinned OpenSpec CLI in `tools/openspec/`, counts as code, and so does every file under `.github/` apart from the two on the list. `tests/scripts/deploy-scope.test.mts` fails when a file that the export or the deploy loads, copies or runs names a path on the list, or when a path alias in `tsconfig.json` points into one, because the path would then be an input of the deploy. The OpenSpec CLI shares its name with the `openspec/` folder, so the test lists each line that names the CLI, in `package.json`, `scripts/check-dependency-pins.mts` and `scripts/security-overrides.json`, and fails on any other mention. The scan reads names, so it cannot see code that walks the whole repository: nothing that a deploy runs does so today, and a change that adds such a walk must leave the list's paths out of it.

A skipped run ends green with the job "Export, check and deploy" skipped, and its summary gives the reason and the commit it compared with. From a checkout, `GH_TOKEN=$(gh auth token) HEAD_SHA=<commit> node scripts/deploy-scope.mts` gives the same answer for any commit and changes nothing.

The workflow knows only its own deploys: it sees neither a changed secret or EAS environment variable nor an alias switched by hand. Run it by hand with `production` on, which always deploys, to publish `main` again when no file changed: after a secret or an EAS environment variable changed, to repeat the live checks after a run failed, or after an alias switch that no revert followed. Until then a merge that does not deploy leaves production on the deployment that the alias was pointed at.

**Preview.** Running the workflow by hand with `production` off deploys the chosen branch's noindex preview build (`yarn export:web:preview` into `dist-preview`, checked against `dist`) to the alias `v2`, `https://yify--v2.expo.app`, and runs `check-live-web.mts --preview`, `check-web-preview.mts` and `check-legacy-contract.mts` there. Only the lead runs it: any branch can be deployed this way, and each run replaces what the alias served. `yarn deploy:web:preview` deploys the same alias from a local checkout, without the Sentry upload. With `production` ticked, the workflow refuses to run anywhere but current `main`.

**GitHub Pages** keeps its last version 1 deployment. No workflow deploys it.

## Production configuration

The website is exported with the repository secrets below, and the server reads the EAS production environment through `--environment production`. Nothing else is set for a deploy.

| Variable | Read by | Source for production |
| --- | --- | --- |
| `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`, `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `EXPO_PUBLIC_FIREBASE_APP_ID`, `EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID` | the web Firebase app, analytics | repository secrets, at export; each has a built-in fallback |
| `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` | the web Firebase app, on hosts outside `AUTH_PROXY_HOSTS` (`src/core/config/app.ts`) | not passed: `yify--v2.expo.app` uses its own host, which proxies `/__/auth` and `/__/firebase`, and `yify.expo.app` uses the built-in `yify-2da67.firebaseapp.com` until O-3 ([handoff](v2/handoff.md#open-owner-actions-2026-12-23)) |
| `EXPO_PUBLIC_REVENUECAT_WEB_KEY` | web checkout | repository secret, the live Web Billing key; checkout runs only on the production host |
| `EXPO_PUBLIC_REVENUECAT_WEB_SANDBOX_KEY`, `EXPO_PUBLIC_DIAGNOSTICS`, `EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL` | test builds | never set for a deploy |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`, `EXPO_PUBLIC_ADMOB_MODE`, `EXPO_PUBLIC_ADMOB_TEST_DEVICES`, `EXPO_PUBLIC_API_ORIGIN` | Android and desktop builds | not used by the website, which calls its own origin |
| `YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID`, `YIFY_SUBSCRIBER_REVENUECAT_API_KEY`, `YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS`, `YIFY_SUBSCRIBER_OWNER_UID` | the subscriber routes, v1's and `/api/v2/anime` | EAS production environment |
| `YIFY_API_FIXTURES`, `YIFY_EXPORT_FIXTURES` | fixture mode | never set for a deploy |
| `YIFY_CATALOG_YTS_BASE_URL`, `YIFY_CATALOG_EZTV_BASE_URL`, `TMDB_API_BASE_URL`, `FIREBASE_AUTH_HOST` | the server's source adapters and auth proxy | unset: the defaults are v1's hosts and `yify-2da67.firebaseapp.com` |
| `AVAILABILITY_ALERTS_PILOT_ENABLED`, `TMDB_COMMERCIAL_LICENSE_CONFIRMED`, `AVAILABILITY_ALERTS_PILOT_UIDS` | v1's availability alerts status route | unset, so it answers `enabled: false` |
| `EXPO_TOKEN`, `SENTRY_AUTH_TOKEN` | the deploy and the source-map upload | repository secrets, given only to those steps |

## Order

1. **Gates** pass on the final commit: `yarn check:pins`, `yarn typecheck`, `yarn lint`, `yarn test`, `yarn check:expo`, `yarn check:release`, `yarn export:web && yarn check:web`, and the browser checks.
2. **Firestore rules** deploy first when a release changes sync. The rules stay additive over v1's: every v1 path is unchanged. A deploy never ships the rules.
3. **Web and API:** the pull request merges into `main` once every check on it has passed, and the deploy above publishes it. The deployment is loaded in a browser before it is called live.
4. **Android tester build:** a release APK sent to the Firebase App Distribution group by the lead (decision 4 in the handoff's "Rebuild on the original sources"). Its signature differs from the Google Play builds of v1, so testers uninstall v1 first; data that was not synced to an account stays on the old install.

## Over-the-air updates

`yarn update:android` publishes to binaries of the same runtime only. `scripts/eas.sh` runs `scripts/check-ota-compat.mts` first and refuses when native inputs changed since the binary was built.

## Checks built into `scripts/eas.sh`

`scripts/eas.sh` runs the EAS CLI locked in `tools/eas-cli` (install it once with `yarn --cwd tools/eas-cli install --frozen-lockfile`) and takes `EXPO_TOKEN` from the environment or from `~/.yify-release.json`.

Production Android builds and submissions first check that the privacy policy and its folder twin are publicly reachable (`scripts/check-live-privacy.mts`). `node scripts/check-live-privacy.mts --url <URL>` checks any deployed privacy page the same way.

## Rollback

- **Website and API:** point production back at the previous deployment with `yarn eas deploy:alias --prod --id=<deploymentId>`. Run it from a checkout with the root dependencies installed: the command loads the Expo config. Then open a pull request whose tree equals the last good commit (`git commit-tree <good commit>^{tree} -p origin/main`), so its merge deploys that tree again, and merge it only once every check has passed. Merge nothing else until the revert has merged: any merge that deploys publishes `main` as it is, the bad commit included. A merge that would not deploy, one of documentation alone for example, leaves the alias where the rollback put it only when the run of the bad commit saw the site serve its deployment; in any doubt it deploys too ([When a merge does not deploy](#when-a-merge-does-not-deploy)). If the commit that was rolled back proves sound and no revert follows, run the workflow by hand with `production` on: merges that do not deploy do not bring production back to `main`. After a revert, `firestore.rules` on `main` can lag the live rules: never deploy the rules from a reverted tree.
- **Updates:** `yarn eas update:rollback`.
