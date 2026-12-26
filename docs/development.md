# Development

[Back to README](../README.md)

`CLAUDE.md` lists every command, the source layout and the rules; `docs/v2/SPEC.md`, as amended by `docs/v2/handoff.md`, is the contract. This page covers setup.

## Setup

- Node.js 24, Yarn Classic (`yarn install --frozen-lockfile`). In a parallel worktree add `--cache-folder "$HOME/.cache/yify-yarn/<branch>"` so concurrent installs never share Yarn's cache.
- For Android: JDK 17 (`export JAVA_HOME=$(/usr/libexec/java_home -v 17)`; Android Studio's bundled JBR 25 fails with a misleading CMake error) and the Android SDK.
- Copy `.env.example` to `.env` for the Firebase, Google sign-in and RevenueCat values. Without them the app still runs: sign-in and Plus stay unavailable.
- For EAS commands: `yarn --cwd tools/eas-cli install --frozen-lockfile` installs the locked EAS CLI that `scripts/eas.sh` runs. It has its own `yarn.lock`, outside the workspaces.
- For OpenSpec commands: `yarn --cwd tools/openspec install --frozen-lockfile` installs the pinned OpenSpec CLI, which `yarn -s openspec <command>` runs with telemetry and the update check off. It has its own `yarn.lock` too.
- `node scripts/agents/doctor.mts` says what this machine is missing and repairs nothing; `--target web`, `--target android`, `--target eas` or `--target openspec` adds the checks for that work.

## Local servers

- `yarn web` runs the website and its API routes. `YIFY_API_FIXTURES=1 yarn web` answers the API from the committed fixtures instead of YTS, EZTV, Nyaa and TMDB; fixture mode covers every title that Home, the lists, Search and the Shows pages link to.
- `yarn export:web && yarn serve:web` serves the production build, prerendered pages and API routes, on port 8790. `yarn export:web` also writes the fixture export to `dist-fixtures` (`YIFY_EXPORT_FIXTURES=1`); only that export carries fixture data, so serve fixture mode from it: `YIFY_API_FIXTURES=1 npx expo serve dist-fixtures --port 8790`.
- `node scripts/dev/serve-api.mts [--fixtures]` serves the `/api` routes of `dist/server`, or of `dist-fixtures/server` with `--fixtures`, on port 18790 with each route's own `OPTIONS` handler, for the desktop app: `YIFY_DESKTOP_API_ORIGIN=http://127.0.0.1:18790 yarn desktop:dev`.
- A native development build reads the API and opens Plus checkout on `EXPO_PUBLIC_API_ORIGIN`. Without that line in `.env.local`, a development build reads the production API and its Plus button opens the production `https://yify.expo.app/plus`. To use a local server, put `EXPO_PUBLIC_API_ORIGIN=http://<LAN IP>:8081` and `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=yify-2da67.firebaseapp.com` in `.env.local`.
- Launch an installed build with `adb shell am start -n io.github.kunal26das.yify/.MainActivity`, never with `adb shell monkey`.

## Testing purchases and ads

- Plus checkout takes real payments only on the production host with the production Web Billing key. Previews, local builds and test builds sell only when `EXPO_PUBLIC_REVENUECAT_WEB_SANDBOX_KEY` holds a Web Billing sandbox key (`rcb_sb_…`); otherwise checkout stays off.
- Development and preview builds use Google's test ad unit IDs (`EXPO_PUBLIC_ADMOB_MODE=test` in the EAS profiles). `EXPO_PUBLIC_ADMOB_TEST_DEVICES` registers test devices for the consent form.
- `EXPO_PUBLIC_DIAGNOSTICS=1` adds Sentry test buttons to About, including a native crash.
- [`monetization.md`](monetization.md) describes the Plus modes, the RevenueCat identifiers the code relies on and the ad pacing.

## Checks

`yarn verify` runs `yarn check:pins`, `yarn typecheck`, `yarn lint`, `yarn test`, `yarn check:expo` and `yarn check:release`; for web changes also run `yarn export:web && yarn check:web`. `node scripts/check-web-export.mts dist --browser <Chromium-based browser>` adds the rendering checks in a headless browser; block outbound requests when you run it. After a dependency change, run `node scripts/licenses/build-licenses.mts` so `public/licenses.html` matches the installed packages.
