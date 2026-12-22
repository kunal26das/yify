import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {createFetchBudget, UpstreamError} from '@/server/http/upstream';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {resetServerState} from '@/server/testing/fetchStub';
import {createLoaderFetch, SHOWS_BASE} from '@/server/testing/loaderRecordings';
import {metadataViolations} from '@/server/testing/metadataOnly';
import {LIST_TTL_MS, SCAN_TTL_MS} from './context';
import {loadShow, loadShows, loadShowSeason, showDigits} from './shows';

let clock: FakeClock;

beforeEach(() => {
  resetServerState();
  clock = installFakeClock();
});

afterEach(() => {
  clock.restore();
  resetServerState();
});

function context(upstream: {fetch: typeof fetch}, budget = createFetchBudget()) {
  return {signal: new AbortController().signal, fetch: upstream.fetch, budget};
}

const notFound = (error: unknown) => error instanceof UpstreamError && error.failure === 'not_found';

test('a show number is scanned by its IMDb id padded to 7 digits', () => {
  assert.equal(showDigits(910001), '0910001');
  assert.equal(showDigits(9100001), '9100001');
  assert.equal(showDigits(12345678), '12345678');
});

test('the shows list is page N of the EZTV feed grouped by show, as in v1, and stays fresh for 300 s', async () => {
  const upstream = createLoaderFetch();
  const page = await loadShows(1, context(upstream));
  assert.equal(page.body.page, 1);
  assert.equal(page.body.hasMore, true);
  assert.deepEqual(page.body.results.map((show) => show.key), ['tv:9100001', 'tv:9100002', 'tv:9100003', 'tv:9100004', 'tv:9100005', 'tv:9100006', 'tv:910001']);
  assert.ok(!page.body.results.some((show) => show.title === 'Late Night Ledger'));
  assert.deepEqual(metadataViolations(page.body), []);
  const end = await loadShows(2, context(upstream));
  assert.deepEqual(end.body, {v: 2, page: 2, hasMore: false, results: []});
  await clock.advance(LIST_TTL_MS - 1);
  assert.equal((await loadShows(1, context(upstream))).source, 'memory');
  assert.deepEqual(upstream.urls, [`${SHOWS_BASE}get-torrents?page=1&limit=50`, `${SHOWS_BASE}get-torrents?page=2&limit=50`]);
});

test('show details and every season come from one cached scan whose first page serves both the show and its releases', async () => {
  const upstream = createLoaderFetch();
  const budget = createFetchBudget();
  const show = await loadShow(910001, context(upstream, budget));
  const second = await loadShowSeason(910001, 2, context(upstream, budget));
  const other = await loadShowSeason(910001, 0, context(upstream, budget));
  assert.deepEqual(upstream.urls, [
    `${SHOWS_BASE}get-torrents?page=1&limit=50&imdb_id=0910001`,
    `${SHOWS_BASE}get-torrents?page=2&limit=50&imdb_id=0910001`,
  ]);
  assert.equal(budget.remaining, 38);
  assert.equal(show.body.show.title, 'Lantern Street');
  assert.equal(show.body.show.imdbId, 'tt0910001');
  assert.deepEqual(show.body.show.seasons, [{season: 2, releaseCount: 2}, {season: 1, releaseCount: 2}, {season: 0, releaseCount: 1}]);
  assert.equal(second.source, 'memory');
  assert.deepEqual(second.body.episodes.map((episode) => [episode.season, episode.episode, episode.seeds]), [[2, 2, 210], [2, 1, 180]]);
  assert.deepEqual(other.body.episodes.map((episode) => [episode.season, episode.episode]), [[0, 0]]);
  assert.deepEqual(metadataViolations([show.body, second.body, other.body]), []);
  await clock.advance(SCAN_TTL_MS + 1);
  assert.equal((await loadShow(910001, context(upstream, budget))).source, 'upstream');
});

test('a show the feed does not list and that has no releases is not found, and so is an empty season', async () => {
  const upstream = createLoaderFetch();
  await assert.rejects(loadShow(9999999, context(upstream)), notFound);
  await assert.rejects(loadShowSeason(9999999, 1, context(upstream)), notFound);
  assert.deepEqual(upstream.urls, [`${SHOWS_BASE}get-torrents?page=1&limit=50&imdb_id=9999999`]);
  await assert.rejects(loadShowSeason(910001, 7, context(upstream)), notFound);
});

test('a scan that fails part way fails as a whole and later serves the last good scan', async () => {
  let failing = false;
  const upstream = createLoaderFetch((url) => (failing && url.includes('page=2') ? new Response('down', {status: 502}) : null));
  await loadShow(910001, context(upstream));
  failing = true;
  await clock.advance(SCAN_TTL_MS + 1);
  const stale = await loadShow(910001, context(upstream));
  assert.equal(stale.source, 'last-good');
  assert.equal(stale.body.show.releaseCount, 5);
  resetServerState();
  await assert.rejects(loadShow(910001, context(upstream)), (error) => error instanceof UpstreamError && error.failure === 'unavailable');
});
