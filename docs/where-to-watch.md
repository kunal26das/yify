# Where to watch

[Back to README](../README.md)

Every title page shows where the movie or TV show can be watched in the person's country, right under the trailer and library actions. The rows are "Your services" (the person's own services, any offer type), then "Stream", "Free", "With ads", "Rent" and "Buy"; a service already listed under "Your services" is left out of the later rows, and empty rows are omitted. The country chip above the rows changes the country.

The data is JustWatch's, delivered through TMDB's watch-provider data to Yify's own API (`/api/v2/title/…`, `/api/v2/availability`, `/api/v2/providers`). The app never contacts TMDB or JustWatch for it; only the provider logos load from TMDB's image servers. Every view that shows this data carries "Streaming data from JustWatch", linking to the TMDB watch page for the title, or to JustWatch when there is none.

## Opening a provider

TMDB gives a watch page per title and country, not deep links into each service. A provider tile therefore opens that TMDB watch page (a Custom Tab on Android, a new tab on the web), which links on to the services; when there is no page, the tiles are not interactive. Yify does not host, stream or sell anything, and choosing a service neither connects nor verifies a subscription.

## Country

- The effective country is the one the person chose, else the detected one, else `US`.
- Android detects the country from the device locale (`expo-localization`); there is no location permission. The website asks `/api/v2/geo` once, which answers from the request's country header at the edge (`eas-ip-country`), because desktop browsers usually report `en-US`. The server stores nothing, and the browser keeps only the suggestion.
- You › Settings › Region and services (`/settings/streaming`) and the country chip open the country picker: "Use device country" first, then every country TMDB lists, A to Z.
- A chosen country syncs with the account; the detected country stays on the device.

## Your streaming services

- The same page lists the providers TMDB knows for the country, ordered by TMDB's display priority, with a filter field. Picking a service saves it at once ("Services updated").
- Services are saved per country, up to 64 each, so changing the country keeps every country's choices. They sync with the account.
- Your services come first on title pages, fill the "On your services" shelf on Home and drive the "On my services" filter in Search. With none chosen, Home shows "New on streaming" with an invitation to pick services, and title pages offer "Pick your services to see them first".
- The `watch_provider_open` analytics event records the provider id, offer type and country of an opened provider, never anything about the person's subscriptions ([telemetry](telemetry.md)).
