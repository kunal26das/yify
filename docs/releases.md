# Releases

[Back to README](../README.md)

Google Play publishing has ended, so there is no store publishing. The web ships by pushing to
`main`. Installed Android apps keep reading catalog data from EAS Hosting, and an over-the-air
update reaches them only when it is built from source on their runtime.

## Web

A push to `main` deploys the canonical site at [yify.expo.app](https://yify.expo.app/) on EAS
Hosting and the [GitHub Pages mirror](https://kunal26das.github.io/yify/) once CI passes on that
commit. Their workflows check the exported pages with `scripts/check-web-export.mjs` before
deployment. To deploy the Hosting site manually, run `yarn deploy:hosting:prod`.

| Command | Result |
| --- | --- |
| `yarn export:hosting` | Export the root-path site to `dist-hosting/` |
| `yarn deploy:hosting` | Export and create an EAS Hosting deployment |
| `yarn deploy:hosting:prod` | Export and deploy to the production alias |
| `yarn export:web` | Export the `/yify` mirror to `dist/` |

EAS commands run through the [EAS wrapper](../scripts/eas.sh), which uses the EAS CLI locked in
`tools/eas-cli`. Install it once with `yarn --cwd tools/eas-cli install --frozen-lockfile`. The
wrapper takes `EXPO_TOKEN` from the environment, or the `token` saved in `~/.yify-release.json`.
The Hosting workflow installs EAS CLI from the same lockfile.

For manual deployments, check the export with `node scripts/check-web-export.mjs dist-hosting --server`.
New web origins also need Firebase Auth and Google OAuth configuration for sign-in.

The web catalog API projects public metadata before responding. Browser exports must pass the
provider-data check; never promote or restore a deployment built before that boundary was added.
Old EAS deployments retain public URLs until deleted, even after production moves to a newer build.

Current clients request `v=2`, which includes the torrent list, format, size, seeds and peers for
everyone. The existing torrent panels and notice remain available without sign-in. Public JSON
omits hashes, torrent URLs and magnets; those remain in the verified subscriber's `raw.responses`.
Requests without `v` retain the earlier response shape for already-open clients. Deploy the API
with `v=2` support before publishing an updated Pages client.

Signed-in accounts use `/api/subscriber-catalog/[operation]`. Every request verifies the Firebase
ID token, then requires either the configured owner's exact UID or a RevenueCat-verified current
production monthly subscription before fetching the catalog. Its response contains `metadata`
for the UI and `raw.responses` with the original upstream JSON, visible in the browser's Network
panel. Raw responses are never cached, saved in app storage,
or included in diagnostics. Subscribers can still copy or share data they receive.

Set these **sensitive**, server-only variables in the EAS `production` environment before deploying:
`YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID`, `YIFY_SUBSCRIBER_REVENUECAT_API_KEY`, and
`YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS`. The key requires only
`customer_information:subscriptions:read`; `.env.example` lists the project and approved product IDs.
Do not prefix these with `EXPO_PUBLIC_`. Missing configuration fails closed and the browser falls
back to public metadata. Both API bundles are required by the Hosting export check and excluded
from Pages assets. See [Expo's Hosting environment-variable rules](https://docs.expo.dev/eas/environment-variables/usage/#using-environment-variables-with-eas-hosting).

Set the optional sensitive `YIFY_SUBSCRIBER_OWNER_UID` to the owner's Firebase UID to grant that
account access without a subscription. Leave it blank to disable the exception. This value stays
on the server; email addresses, browser flags and RevenueCat test purchases do not grant owner access.

Legacy lifetime, promotional and sandbox access does not qualify for this endpoint. Canceled
subscriptions retain access through their paid period; RevenueCat-approved grace periods also
qualify. Subscription checks are not cached. JWT verification caches only Google's public signing
keys and does not perform Firebase token-revocation checks; a revoked ID token can remain valid
until its normal expiry. Signing out stops further subscriber requests in that browser, but cannot
erase responses already received or invalidate a copied token immediately.

Open the browser Network panel before reloading, enable Keep log, and filter by `catalog`
to see both public and subscriber requests. Select a fetch request and its Response tab.
A `403` means the account is neither the configured owner nor a qualifying subscriber. The app's “supporter access”
message also covers legacy lifetime and sandbox purchases, so it does not confirm eligibility
for raw responses. Inspect the customer's production subscriptions in RevenueCat before changing access.

Catalog requests have a 25-second deadline that cancels upstream fetches and further pagination.
For each API, a worker limits upstream work to 60 units per client per minute and 240 units overall, with bursts
of the same size and at most 24/48 concurrent units. An episode request reserves six units for its
possible six upstream pages; other operations reserve one. Excess requests receive uncached `429`
responses with `Retry-After`. Client identity uses EAS Hosting's `X-Real-IP`; absent or invalid values
share one fallback bucket. The bounded, transient client table is not persisted or logged.

These counters protect each warm worker independently. They reset on worker replacement and are
not a distributed quota across regions or deployments. A strict service-wide quota requires a
shared rate-limit store or an edge gateway; never expose such a store's credential in the web bundle.

## Installed Android apps

Installed Android apps run runtime 1.8.33 or older. They keep reading catalog data from EAS
Hosting, so every Hosting deployment must keep answering the catalog requests those versions make.

## Over-the-air updates

OTA updates can change JavaScript and assets supported by an installed binary. Native dependency,
plugin or native code changes require a new binary and a new runtime version. The runtime defaults
to `package.json`'s `version`; **bump that version whenever native compatibility changes**.

Main is runtime 1.8.34, which no installed app runs, so an OTA built from main reaches no
installed app. An OTA for installed apps needs source on their runtime, limited to changes their
native modules support, and the owner's explicit approval before it is published. Do not publish
current code under an older runtime label; backport the change onto that runtime's source instead.

The Android consent SDK crash guard requires **1.8.9 (91)**. Earlier native dependencies
shipped in **1.8.8 (90)**, but OTA updates cannot add the guard to that binary.

`EXPO_UPDATE_CHANNEL` sets the binary's channel (`Production` or `Staging`). With the owner's
approval, publish an Android production update from the tested source revision for that runtime:

```bash
EXPO_RUNTIME_VERSION="<INSTALLED_RUNTIME>" EXPO_UPDATE_CHANNEL=Production \
  yarn eas update --channel Production --platform android \
  --environment production --message "Describe the update" --clear-cache
```

For a Staging binary, use its runtime, set both channel values to `Staging`, and use the `preview`
environment. Overriding the runtime does not make an incompatible bundle safe. Verify the published
update's platform, channel and runtime; the app checks on launch/foreground and prompts for restart.

## Native builds

Native builds remain available for development and testing; nothing submits them to a store.

| Command | Result |
| --- | --- |
| `yarn android:debug` / `yarn android:release` | Local scripted Android builds |
| `yarn build:preview:android` | Internal APK on the `Staging` update channel |
| `yarn build:production:android` | Production AAB on the `Production` update channel |

EAS Android production builds use the existing upload keystore stored in Expo. Check it with
`yarn eas credentials --platform android`, and do not generate a replacement upload key. Before a
production Android build, the EAS wrapper checks that both live privacy URLs return the policy.

Explicit local signing remains supported. Set `build.production.android.credentialsSource`
to `local` in [eas.json](../eas.json) to use `~/.config/yify/signing.env` (override with
`YIFY_SIGNING_ENV`). [setup-eas-credentials.sh](../scripts/setup-eas-credentials.sh) validates
that upload key and generates the gitignored `credentials.json`. Keep local credentials outside
source control.

## Android native crash symbols

React Native Firebase includes Crashlytics NDK capture by default. The
`withCrashlyticsNdk` Expo plugin enables Firebase symbol generation and makes both
`assembleRelease` and `bundleRelease` depend on `uploadCrashlyticsSymbolFileRelease`.
This covers local, preview and production builds; an upload failure fails the build.
Debug builds do not trigger this upload, and requesting both release tasks uploads once.

Crashlytics reads Gradle's merged native-library artifact, including app and dependency
libraries, before packaging strips it. Sentry's native symbol upload remains separate.
Function and source-line coverage depends on the symbols each library provides; already
stripped third-party libraries may need matching unstripped symbols from their publisher.

After a failed Firebase upload, retry `./gradlew :app:uploadCrashlyticsSymbolFileRelease`
from `android/` with the same build inputs. For a shipped build, recover its original
symbols and verify their GNU build IDs against that exact APK/AAB before uploading;
matching version names alone are insufficient. OTA updates do not replace native libraries
or supply their symbols. See [Firebase's NDK guidance](https://firebase.google.com/docs/crashlytics/ndk-reports).

## Dependabot updates

[Dependency automation](dependency-automation.md) covers monthly app, EAS CLI and GitHub Actions updates, including major releases. The Expo SDK, other native SDKs and tooling each update as one group, and security updates still arrive when alerts are raised; exact version pins and Expo compatibility checks remain required.

Root and EAS CLI PRs receive separate clean reinstalls. A trusted job commits only the corresponding regenerated lockfile after validating its source commit and successful checks, then reruns CI on the committed result. Verified EAS CLI updates and the narrowly reviewed same-major ESLint/RevenueCat web updates can merge automatically after their required checks pass. Other app and Actions updates require review; see the exact eligibility and lockfile restrictions in the dependency automation guide. Like any other push to `main`, a merged EAS CLI update deploys the site again once CI passes, using the updated tool.

Native dependency updates require a compatible new binary and runtime version. The weekly dependency report tracks exact resolution pins and the metadata verifier that Dependabot cannot reliably update.
