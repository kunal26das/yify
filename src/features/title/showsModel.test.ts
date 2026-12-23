import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import type {ShowSummary, ShowsResponse} from '@/core/domain/catalog';
import {hasMoreShows, latestEpisodeLabel, MAX_EMPTY_PAGES, seenShowIds, SHOWS_COPY, showsPages, skipsEmptyPage, withSeen} from './showsModel';

const FIXTURE = JSON.parse(readFileSync(new URL('../../server/fixtures/v2/shows.json', import.meta.url), 'utf8')) as Record<string, ShowsResponse>;
const SHOWS = FIXTURE['1'].results;

function page(number: number, results: readonly ShowSummary[], hasMore = true): ShowsResponse {
  return {v: 2, page: number, hasMore, results: [...results]};
}

test('a show card names its latest episode as v1 did, or New releases without one', () => {
  assert.equal(latestEpisodeLabel(SHOWS[0]), 'Latest S01E05');
  assert.equal(latestEpisodeLabel(SHOWS[1]), 'Latest S03E12');
  assert.equal(latestEpisodeLabel({latestEpisode: {...SHOWS[0].latestEpisode, season: 0, episode: 0}}), 'New releases');
  assert.equal(latestEpisodeLabel({latestEpisode: {...SHOWS[0].latestEpisode, season: 0, episode: 3}}), 'Latest S00E03');
  assert.deepEqual(Object.values(SHOWS_COPY).filter((copy) => /torrent|magnet/i.test(copy)), []);
});

test('pages join in order, a show already listed on an earlier page is dropped, and trailing pages without new shows are counted', () => {
  const [a, b, c, d] = SHOWS;
  assert.deepEqual(showsPages(undefined), {shows: [], emptyTail: 0});
  const joined = showsPages([page(1, [a, b]), page(2, [b, c]), page(3, [a, c])]);
  assert.deepEqual(joined.shows.map((show) => show.key), [a.key, b.key, c.key]);
  assert.equal(joined.emptyTail, 1);
  assert.equal(showsPages([page(1, [a]), page(2, []), page(3, [a]), page(4, [d])]).emptyTail, 0);
  assert.equal(showsPages([page(1, []), page(2, [])]).emptyTail, 2);
});

test('up to twelve pages in a row without new shows are skipped, as v1 did, and the thirteenth ends the list', () => {
  const [a] = SHOWS;
  const pages = (empty: number) => showsPages([page(1, [a]), ...Array.from({length: empty}, (_, index) => page(index + 2, [a]))]);
  assert.equal(MAX_EMPTY_PAGES, 12);
  assert.equal(skipsEmptyPage(pages(0), true), false);
  assert.equal(skipsEmptyPage(pages(1), true), true);
  assert.equal(skipsEmptyPage(pages(12), true), true);
  assert.equal(skipsEmptyPage(pages(13), true), false);
  assert.equal(skipsEmptyPage(pages(1), false), false);
  assert.equal(hasMoreShows(pages(0), true), true);
  assert.equal(hasMoreShows(pages(12), true), true);
  assert.equal(hasMoreShows(pages(13), true), false);
  assert.equal(hasMoreShows(pages(0), false), false);
});

test('only shows that were on screen are decorated, in list order, and seeing them again changes nothing', () => {
  const seen = withSeen(new Set(), [SHOWS[2].key, SHOWS[0].key]);
  assert.deepEqual(seenShowIds(SHOWS, seen), [SHOWS[0].imdbId, SHOWS[2].imdbId]);
  assert.equal(withSeen(seen, [SHOWS[0].key]), seen);
  assert.equal(withSeen(seen, []), seen);
  assert.deepEqual([...withSeen(seen, [SHOWS[1].key])], [SHOWS[2].key, SHOWS[0].key, SHOWS[1].key]);
  assert.deepEqual(seenShowIds(SHOWS, new Set(['tv:1'])), []);
});
