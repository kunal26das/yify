# Yify

Find what to watch and where to stream it, watch the trailer, and keep a diary of what you watched. Yify is a movie and TV discovery app with a watch diary, for Android and the web.

[Open Yify](https://yify.expo.app/) · [Get it on Google Play](https://play.google.com/store/apps/details?id=io.github.kunal26das.yify)

## What it does

- **Home**: trending, popular and acclaimed movies and TV shows, what's in theaters and new episodes, with a featured title and "On your services" first.
- **Search**: live search across movies, TV shows and people, plus browsing by type, genre, year, rating and "On my services", with no hidden defaults.
- **Title pages** for movies and TV shows: tap-to-play official trailers, cast and crew, seasons and episodes, and **Where to watch** in your country, with your own streaming services first.
- **People pages** with filmographies.
- **Library**: a Watchlist, a Watched diary with dates, half-star ratings, notes and rewatches, your own lists (3 free, unlimited with Plus) and Recently viewed. It all works without an account; signing in with Google syncs it between Android and the web.
- **Share links** that unfurl with the title, poster and description.

Yify does not host, stream or sell movies or TV shows. Trailers play from YouTube, and Where to watch links to the services that carry a title.

## Yify Plus and ads

**Yify Plus** is an optional supporter subscription on Google Play, monthly or yearly: no Yify ads on Android, unlimited lists, your year in review and accent themes. It can be bought on Android without an account and unlocks on the web after signing in with the same account. The website shows the benefits and links to Google Play; it sells nothing itself.

The **Android app** shows one kind of ad: an occasional full-screen AdMob interstitial on the tap that opens a title, never in the first three titles of a session, at most one every four titles and three minutes, and never around a trailer. The website shows no Yify ads. [docs/monetization.md](docs/monetization.md) has the details.

## Privacy

Usage analytics (Google Analytics for Firebase) is off until you allow it. Crash and error reports go to Sentry, scrubbed of personal details and without stored IP addresses. Your library stays on your device unless you sign in. Catalog data comes through Yify's own API, so your device sends no catalog requests to TMDB; posters and logos load from TMDB's image servers. Read the [privacy policy](https://yify.expo.app/privacy.html), the [terms](https://yify.expo.app/terms.html) and [how to delete your account](https://yify.expo.app/delete-account.html).

## Data sources

<img src="assets/attribution/tmdb.svg" alt="TMDB" height="16">

This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability data by [JustWatch](https://www.justwatch.com).

## Quick start

Use Node.js 24.19.0 and Yarn 1 (Classic).

```sh
yarn install --frozen-lockfile
yarn web
```

`yarn web` serves the web app and the `/api/v2` routes on the Expo dev server. Without a TMDB key, run `YIFY_API_FIXTURES=1 yarn web` to answer from the committed fixtures. For Android, build a development client once (`yarn android` with JDK 17), then run `yarn dev`. [docs/development.md](docs/development.md) covers the setup, environment variables and QA.

## Commands

| Task | Command |
| --- | --- |
| Dev server: web, development client | `yarn web`, `yarn dev` |
| Android development build | `yarn android` (JDK 17) |
| Gates | `yarn check:pins`, `yarn typecheck`, `yarn lint`, `yarn test`, `yarn check:expo` |
| Web export and checks | `yarn export:web && yarn check:web` |
| Serve the export locally | `yarn serve:web` |
| Brand files | `yarn brand:stamp`, `yarn check:release` |
| EAS builds, submission and updates | `yarn build:android:preview`, `yarn build:android:production`, `yarn submit:android:production --id <buildId>`, `yarn update:android` |
| Play listing and staged rollout | `yarn release:play` |

## Documentation

- [CLAUDE.md](CLAUDE.md): commands, architecture and rules for anyone changing the code.
- [docs/development.md](docs/development.md): setup, environment, tests, QA for ads and purchases, dependency updates.
- [docs/releases.md](docs/releases.md): store releases, OTA updates, web deploys and rollbacks.
- [docs/monetization.md](docs/monetization.md): Yify Plus, purchase flows, ads and console procedures.
- [docs/telemetry.md](docs/telemetry.md): consent, the analytics event catalog, funnels, KPIs and Sentry alerts.
- [docs/library.md](docs/library.md): the library sections, sync, the move from Yify 1.x and account deletion.
- [docs/where-to-watch.md](docs/where-to-watch.md): streaming availability, the country and your services.
- [docs/privacy-processing-register.md](docs/privacy-processing-register.md) and [docs/privacy-requests.md](docs/privacy-requests.md): privacy operations.

Yify 1.x is the git tag `v1-baseline`.
