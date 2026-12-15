# Library and sync

[Back to README](../README.md)

The Library tab has four sections: Watchlist, Watched (the diary), Lists and Recently viewed. Everything works without an account and stays on the device (an `expo-sqlite` key-value store on Android, `localStorage` on the web). Signing in with Google syncs the library and the synced settings between Android and the web.

## Sections

| Section | What it keeps | Limit |
| --- | --- | --- |
| Watchlist | titles to watch, newest first | 2,000 titles |
| Watched (diary) | one entry per viewing: the date watched, a half-star rating, a note of up to 1,000 characters and a rewatch flag | 2,500 entries |
| Lists | the person's own named lists; 3 without Plus | 100 lists and 2,000 listed titles in all, names up to 60 characters |
| Recently viewed | titles opened, grouped by day; it can be paused or cleared | the newest 500; older ones roll off on every device |

- Limits block new additions only. Imports, migrations and sync merges never remove entries, so a section can sit above a limit until the person removes items.
- Each item keeps a small snapshot (title, year, poster path, slug), so the library renders offline.
- A title counts as watched while it has at least one live diary entry. Ratings are stored in half-star units (1 is half a star, 10 is five stars).

## Sync

- Signed in, each section is one Firestore document, `users/{uid}/sections/{section}`, for `watchlist`, `diary`, `lists`, `recent`, `preferences` and `meta`. The app reads and writes them through the Firestore REST API with the user's ID token; `firestore.rules` lets each user reach only their own documents.
- Every change carries a stamp that only increases on the device that made it, and merges work per entry, so offline edits on two devices converge without losing either side.
- Deletions leave tombstones so other devices remove the item too. Watchlist and Recently viewed tombstones are dropped after 90 days. A deleted diary entry or list keeps only its id, its stamps and a placeholder name: no note, rating or titles.
- Synced settings: theme, accent, region, streaming services, the Recently viewed pause and trailer captions, each with its own stamp. Consent choices, the detected country, recent searches and caches never leave the device.
- Section budgets keep every document under Firestore's 1 MiB limit: diary 800,000 bytes, watchlist 400,000, lists 300,000, recent 150,000, preferences 8,000. A section over its budget shows as too large to sync until items are removed. A section written by a newer app version is read-only on an older one; the other sections keep syncing.
- Signing in on a device that holds guest data merges it into the account. Switching accounts parks the previous account's unsynced edits on the device and merges them back when that account signs in again.
- Signing out asks for confirmation, pushes pending changes, then removes the account's library and synced settings from the device; they return on the next sign-in. Plus stays on the device that paid ([monetization](monetization.md#identity)).
- You › Settings › Account shows the sync state and offers "Sync now".
- Deploy changes to `firestore.rules` before the release that needs them ([releases](releases.md#firestore-rules)).

## Coming from Yify 1.x

- On the first launch of 2.0, the 1.x watchlist, collections, watched marks, watch history, journal, region, streaming services, theme and privacy choices on the device are converted before the first screen renders. Journal entries become diary entries; watched marks without a journal entry become diary entries with an unknown date.
- 1.x titles are then matched to TMDB in the background through `/api/v2/resolve`, using the IMDb id where 1.x stored one. A title that cannot be matched stays in the library as "Saved in an older version of Yify" and opens Search. The `library_migration` event records how many resolved.
- Keys of removed 1.x features are deleted at once; the remaining 1.x keys stay on the device for 30 days after the migration, then are deleted.
- After sign-in, the account's 1.x data in Firestore (`users/{uid}` and `journals/{uid}`) is imported once and merged, and `meta` records the import. While 1.8 devices still write, an hourly check imports their changes, until the legacy catalog is retired. 2.0 never writes the 1.x documents, except for the deletion steps below. You › Settings › Account › "Import data from Yify 1.x" repeats the import; items already present are kept.

## Deleting an account

You › Settings › Account › Delete account (`src/features/account/public/deletion.ts`) asks for confirmation and a fresh Google sign-in, then:

1. stops sync;
2. writes the empty deletion barrier to `journals/{uid}` (`deleting: true`), so a stale 1.x or 2.0 client cannot restore anything;
3. deletes the six section documents and `users/{uid}`;
4. deletes the Firebase Auth user (if this fails, Settings offers "Finish deleting account", which retries only this step);
5. clears the account's data on the device and, on Android, gives RevenueCat a new anonymous identity.

What remains: the empty barrier, which the rules make immutable, and the RevenueCat customer record, deleted on request. Deleting the account does not cancel a Google Play subscription. `public/delete-account.html` is the public description, and [privacy requests](privacy-requests.md) covers requests that arrive by email.
