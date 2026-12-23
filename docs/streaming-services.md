# Streaming services

[Back to README](../README.md)

People can save the streaming services they use for each country (You › Settings › Region and services). The choice is a preference, saved on the device and synced with the account's other settings; it does not connect, verify or sign in to a streaming account, and selecting a service does not grant access to its catalogue or start playback.

## Country

Where-to-watch results depend on a country. A country chosen in the picker wins. Until one is chosen, the Android app uses the device's region setting, and the website and the desktop app ask `/api/v2/geo`, which turns the hosting provider's country estimate for the request into a suggestion, and otherwise use the browser's language and time zone. The server stores neither the estimate nor the IP address. Yify asks for no location permission.

## Data

Where-to-watch data comes from TMDB, which receives availability data from JustWatch. Yify's own API makes every TMDB call on the server (`/api/v2/regions`, `/api/v2/providers` and the availability batch), so devices never contact TMDB's API, and TMDB sees no user IP address or account. The movie and TV catalog itself comes from YTS and EZTV; TMDB is used only for where-to-watch and show artwork.

TMDB provides no deep links into streaming apps. A where-to-watch link opens the title's regional TMDB watch page, where the provider's own links apply. The services picker and each title's where-to-watch section credit JustWatch, and the website footer and About carry TMDB's notice: "This product uses the TMDB API but is not endorsed or certified by TMDB."

## On my services

The watchlist's **On my services** filter checks the 50 most recently added titles in the current country and matches the selected services' subscription, free and ad-supported offers. Rentals and purchases do not match just because the service is selected, and checking availability never marks a title watched.
