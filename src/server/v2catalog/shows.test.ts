import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {recordingResponse} from '@/server/sources/fixtures/fixtureFetch';
import {createFetchBudget, UpstreamError} from '@/server/http/upstream';
import {acquireUpstream, LIMITER_MAX_ACTIVE} from '@/server/tmdb/limiter';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {resetServerState} from '@/server/testing/fetchStub';
import {createLoaderFetch, loaderRecording, SHOWS_BASE} from '@/server/testing/loaderRecordings';
import {metadataViolations} from '@/server/testing/metadataOnly';
import {catalogCached, LIST_TTL_MS, SCAN_TTL_MS} from './context';
import {loadShow, loadShows, loadShowSeason, SCAN_DEADLINE_MS, showDigits} from './shows';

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

const PAGE_ONE = `${SHOWS_BASE}get-torrents?page=1&limit=50&imdb_id=0910001`;
const PAGE_TWO = `${SHOWS_BASE}get-torrents?page=2&limit=50&imdb_id=0910001`;
const unavailable = (error: unknown) => error instanceof UpstreamError && error.failure === 'unavailable';

function recorded(url: string): Response {
  const entry = loaderRecording(url);
  assert.ok(entry, `no recording for ${url}`);
  return recordingResponse(entry);
}

function hanging(init: RequestInit | undefined): Promise<Response> {
  return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {once: true}));
}

test('when a later episode page fails, the show keeps its header and says its releases are unavailable, as v1 did', async () => {
  const upstream = createLoaderFetch();
  const partial = await loadShow(9100002, context(upstream));
  assert.equal(partial.source, 'upstream');
  assert.equal(partial.body.show.title, 'The Quiet Orchard');
  assert.equal(partial.body.show.releaseStatus, 'unavailable');
  assert.equal(partial.body.show.releaseCount, 0);
  assert.deepEqual(partial.body.show.seasons, []);
  assert.deepEqual([partial.body.show.latestEpisode?.season, partial.body.show.latestEpisode?.episode], [3, 12]);
  assert.deepEqual(metadataViolations(partial.body), []);
  await assert.rejects(loadShowSeason(9100002, 3, context(upstream)), unavailable);
  const page = (number: number) => `${SHOWS_BASE}get-torrents?page=${number}&limit=50&imdb_id=9100002`;
  assert.deepEqual(upstream.urls, [page(1), page(2), page(2), page(1), page(2), page(2)]);
  assert.equal((await loadShow(9100002, context(upstream))).body.show.releaseStatus, 'unavailable');
  assert.equal(upstream.urls.length, 9, 'a partial scan is never cached, so Try again scans again');
  const complete = await loadShow(910001, context(upstream));
  assert.equal(complete.body.show.releaseStatus, 'available');
});

test('a last good scan still covers later episode pages that fail', async () => {
  let failing = false;
  const upstream = createLoaderFetch((url) => (failing && url === PAGE_TWO ? new Response('down', {status: 502}) : null));
  await loadShow(910001, context(upstream));
  failing = true;
  await clock.advance(SCAN_TTL_MS + 1);
  const stale = await loadShow(910001, context(upstream));
  assert.equal(stale.source, 'last-good');
  assert.equal(stale.body.show.releaseStatus, 'available');
  assert.equal(stale.body.show.releaseCount, 5);
  assert.equal((await loadShowSeason(910001, 2, context(upstream))).body.episodes.length, 2);
});

test('a first page that fails is a retryable error, because the show is not known to be missing', async () => {
  const upstream = createLoaderFetch((url) => (url === PAGE_ONE ? new Response('down', {status: 502}) : null));
  await assert.rejects(loadShow(910001, context(upstream)), unavailable);
  await assert.rejects(loadShowSeason(910001, 2, context(upstream)), unavailable);
  assert.ok(upstream.urls.every((url) => url === PAGE_ONE));
});

test('each EZTV page of a scan takes its own limiter slot, so a waiting request runs between two pages', async () => {
  const held = await Promise.all(Array.from({length: LIMITER_MAX_ACTIVE - 1}, () => acquireUpstream(new AbortController().signal)));
  const events: string[] = [];
  let answerPageOne: () => void = () => undefined;
  const upstream = createLoaderFetch((url) => {
    events.push(url === PAGE_ONE ? 'page 1' : url === PAGE_TWO ? 'page 2' : url);
    if (url !== PAGE_ONE) return null;
    return new Promise<Response>((resolve) => {
      answerPageOne = () => resolve(recorded(url));
    });
  });
  const scan = loadShow(910001, context(upstream));
  await clock.advance(0);
  assert.deepEqual(events, ['page 1']);
  const waiter = catalogCached('test:waiter', LIST_TTL_MS, 'movies', {signal: new AbortController().signal}, async () => {
    events.push('waiter');
    return 1;
  });
  await clock.advance(0);
  assert.deepEqual(events, ['page 1'], 'the limiter is full while page 1 is in flight');
  answerPageOne();
  assert.equal((await waiter).value, 1);
  const show = await scan;
  assert.deepEqual(events, ['page 1', 'waiter', 'page 2']);
  assert.equal(show.body.show.releaseCount, 5);
  for (const release of held) release();
});

test('a scan runs under one overall deadline: past it, a known show keeps its header and an unanswered first page times out', async () => {
  const slowPages = createLoaderFetch();
  const upstream = {
    urls: slowPages.urls,
    fetch: ((input, init) => {
      const url = String(input);
      if (url === PAGE_TWO) {
        slowPages.urls.push(url);
        return hanging(init);
      }
      return slowPages.fetch(input, init);
    }) as typeof fetch,
  };
  const pending = loadShow(910001, context(upstream));
  await clock.advance(SCAN_DEADLINE_MS);
  const late = await pending;
  assert.equal(late.body.show.title, 'Lantern Street');
  assert.equal(late.body.show.releaseStatus, 'unavailable');
  const silent = {urls: [] as string[], fetch: ((_input, init) => hanging(init)) as typeof fetch};
  const unanswered = loadShow(9100001, context(silent));
  const settled = assert.rejects(unanswered, (error) => error instanceof UpstreamError && error.failure === 'timeout');
  await clock.advance(SCAN_DEADLINE_MS);
  await settled;
});

const FALLBACK_BASE = 'https://eztv.wf/api/';

function challenge(): Response {
  return new Response('<!DOCTYPE html><title>Just a moment...</title>', {status: 403, headers: {'Content-Type': 'text/html; charset=UTF-8', 'cf-mitigated': 'challenge'}});
}

function mirrored(url: string): Response | null {
  if (url.startsWith(SHOWS_BASE)) return challenge();
  return url.startsWith(FALLBACK_BASE) ? recorded(`${SHOWS_BASE}${url.slice(FALLBACK_BASE.length)}`) : null;
}

test('when eztvx.to challenges, eztv.wf answers the same list and scan, later pages of the scan go straight to it and the log names each host', async () => {
  const direct = createLoaderFetch();
  const list = await loadShows(1, context(direct));
  const show = await loadShow(910001, context(direct));
  resetServerState();
  const budget = createFetchBudget();
  const upstream = createLoaderFetch(mirrored);
  assert.deepEqual((await loadShows(1, context(upstream, budget))).body, list.body);
  assert.deepEqual((await loadShow(910001, context(upstream, budget))).body, show.body);
  assert.deepEqual(upstream.urls, [
    `${SHOWS_BASE}get-torrents?page=1&limit=50`,
    `${FALLBACK_BASE}get-torrents?page=1&limit=50`,
    PAGE_ONE,
    `${FALLBACK_BASE}get-torrents?page=1&limit=50&imdb_id=0910001`,
    `${FALLBACK_BASE}get-torrents?page=2&limit=50&imdb_id=0910001`,
  ]);
  assert.deepEqual(budget.calls.map((call) => [call.host, call.status]), [['shows', 403], ['shows-wf', 200], ['shows', 403], ['shows-wf', 200], ['shows-wf', 200]]);
  assert.equal(budget.remaining, 35);
});

test('when every EZTV host challenges, the list fails as unavailable after one attempt on each host', async () => {
  const budget = createFetchBudget();
  const upstream = createLoaderFetch(() => challenge());
  await assert.rejects(loadShows(1, context(upstream, budget)), unavailable);
  assert.deepEqual(budget.calls.map((call) => [call.host, call.status]), [['shows', 403], ['shows-wf', 403], ['shows-tf', 403]]);
  assert.deepEqual(upstream.urls.map((url) => new URL(url).hostname), ['eztvx.to', 'eztv.wf', 'eztv.tf']);
});
