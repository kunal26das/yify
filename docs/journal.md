# Watched diary and insights

[Back to README](../README.md)

**Mark watched** on a title or a watchlist row adds it to the diary in **Library › Watched**. **Add details** records the date, a half-star rating, a note and whether it was a rewatch; a title can have several entries. The diary works without an account; signing in with Google syncs it, together with the watchlist, lists and recently viewed titles, to `users/{uid}/sections/*` in Cloud Firestore.

Version 1's movie journal and watched marks move into the diary automatically: the local data on the first launch of version 2, and the account's `journals/{uid}` and `users/{uid}` documents when the person signs in. Version 1 ids are the catalog's own, so entries convert directly.

## Insights

Plus subscribers get the year in review: titles watched, hours, top genres and their own ratings, by month and year, from diary entries only. Without Plus the diary stays fully readable and editable; only the insights are locked. Runtime is estimated from the titles' lengths, and a title can count in more than one genre.

## Limits

The diary holds up to 2,500 entries and a note up to 1,000 characters. Lists are limited to 3 without Plus; with Plus the fair-use limit is 100 lists and 2,000 listed titles. The watchlist holds up to 2,000 titles and Recent the last 500. Reaching a limit never deletes what is already saved. Removal markers for the watchlist and Recent are pruned after 90 days.
