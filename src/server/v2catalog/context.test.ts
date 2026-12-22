import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {createFetchBudget, UpstreamError} from '@/server/http/upstream';
import {HttpResponseError, InvalidResponseError, MovieNotFoundError, RequestCancelledError, RequestTimeoutError} from '@/server/sources/http/jsonRequest';
import {createShowRepository} from '@/server/catalog/sourceRepositories';
import {LIMITER_MAX_ACTIVE} from '@/server/tmdb/limiter';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {resetServerState} from '@/server/testing/fetchStub';
import {createLoaderFetch} from '@/server/testing/loaderRecordings';
import {catalogCached, catalogFailure, DETAIL_TTL_MS, LIST_TTL_MS, MAPPING_TTL_MS, SCAN_TTL_MS, SEARCH_TTL_MS} from './context';

let clock: FakeClock;

beforeEach(() => {
  resetServerState();
  clock = installFakeClock();
});

afterEach(() => {
  clock.restore();
  resetServerState();
});

function failureOf(error: unknown): {failure: string; status: number | null; retryAfterSeconds: number | null} {
  assert.ok(error instanceof UpstreamError);
  return {failure: error.failure, status: error.status, retryAfterSeconds: error.retryAfterSeconds};
}

test('the cache lifetimes are the stage values: lists and scans 300 s, details 600 s, searches 60 s', () => {
  assert.deepEqual([LIST_TTL_MS, SCAN_TTL_MS, DETAIL_TTL_MS, SEARCH_TTL_MS], [300_000, 300_000, 600_000, 60_000]);
  assert.equal(MAPPING_TTL_MS, 30 * 24 * 60 * 60 * 1000);
});

test('adapter errors map onto the v2 upstream failures the endpoints already answer', () => {
  assert.deepEqual(failureOf(catalogFailure(new MovieNotFoundError())), {failure: 'not_found', status: 200, retryAfterSeconds: null});
  assert.deepEqual(failureOf(catalogFailure(new RequestTimeoutError())), {failure: 'timeout', status: null, retryAfterSeconds: null});
  assert.deepEqual(failureOf(catalogFailure(new HttpResponseError(404))), {failure: 'not_found', status: 404, retryAfterSeconds: null});
  assert.deepEqual(failureOf(catalogFailure(new HttpResponseError(429))), {failure: 'rate_limited', status: 429, retryAfterSeconds: null});
  assert.deepEqual(failureOf(catalogFailure(new HttpResponseError(503))), {failure: 'unavailable', status: 503, retryAfterSeconds: null});
  assert.deepEqual(failureOf(catalogFailure(new InvalidResponseError())), {failure: 'invalid', status: 200, retryAfterSeconds: null});
  assert.deepEqual(failureOf(catalogFailure(new InvalidResponseError('upstream_rejected'))), {failure: 'unavailable', status: 200, retryAfterSeconds: null});
  assert.deepEqual(failureOf(catalogFailure(new Error('private upstream detail'))), {failure: 'unavailable', status: null, retryAfterSeconds: null});
  const cancelled = new RequestCancelledError();
  assert.equal(catalogFailure(cancelled), cancelled);
  const passed = new UpstreamError('rate_limited', 429, 30);
  assert.equal(catalogFailure(passed), passed);
});

test('every upstream attempt spends one budget unit and is recorded under the source host, never the source name', async () => {
  const upstream = createLoaderFetch();
  const budget = createFetchBudget();
  const result = await catalogCached('test:shows', LIST_TTL_MS, 'shows', {signal: new AbortController().signal, budget, fetch: upstream.fetch},
    (source) => createShowRepository(source.environment, {signal: source.signal, fetch: source.fetch}).listShows({page: 1}));
  assert.equal(result.source, 'upstream');
  assert.equal(budget.remaining, 39);
  assert.deepEqual(budget.calls.map((call) => [call.host, call.status]), [['shows', 200]]);
  const again = await catalogCached('test:shows', LIST_TTL_MS, 'shows', {signal: new AbortController().signal, budget, fetch: upstream.fetch},
    () => assert.fail('a fresh entry is served from memory'));
  assert.equal(again.source, 'memory');
  assert.equal(budget.remaining, 39);
});

test('a spent budget fails before the limiter and keeps the retry hint even through the show adapter wrapper', async () => {
  const upstream = createLoaderFetch();
  const empty = createFetchBudget(0);
  await assert.rejects(catalogCached('test:empty', LIST_TTL_MS, 'shows', {signal: new AbortController().signal, budget: empty, fetch: upstream.fetch},
    () => assert.fail('no load without budget')), (error) => {
    assert.deepEqual(failureOf(error), {failure: 'unavailable', status: null, retryAfterSeconds: 10});
    return true;
  });
  const one = createFetchBudget(1);
  await assert.rejects(catalogCached('test:scan', SCAN_TTL_MS, 'shows', {signal: new AbortController().signal, budget: one, fetch: upstream.fetch},
    (source) => createShowRepository(source.environment, {signal: source.signal, fetch: source.fetch}).listEpisodes('0910001')), (error) => {
    assert.deepEqual(failureOf(error), {failure: 'unavailable', status: null, retryAfterSeconds: 10});
    return true;
  });
  assert.deepEqual(upstream.urls, ['https://eztvx.to/api/get-torrents?page=1&limit=50&imdb_id=0910001']);
});

test('a failed refresh serves the last good value and a missing title is remembered as missing', async () => {
  let fail = false;
  const upstream = createLoaderFetch(() => (fail ? new Response('down', {status: 503}) : null));
  const context = {signal: new AbortController().signal, fetch: upstream.fetch};
  const load = (source: {signal: AbortSignal; fetch: typeof fetch; environment: Record<string, string | undefined>}) =>
    createShowRepository(source.environment, {signal: source.signal, fetch: source.fetch}).listShows({page: 1});
  assert.equal((await catalogCached('test:last-good', LIST_TTL_MS, 'shows', context, load)).source, 'upstream');
  fail = true;
  await clock.advance(LIST_TTL_MS + 1);
  const stale = await catalogCached('test:last-good', LIST_TTL_MS, 'shows', context, load);
  assert.equal(stale.source, 'last-good');
  assert.equal(stale.value.shows.length, 7);
  await assert.rejects(catalogCached('test:missing', DETAIL_TTL_MS, 'movies', context, async () => {
    throw new MovieNotFoundError();
  }), (error) => failureOf(error).failure === 'not_found');
  await assert.rejects(catalogCached('test:missing', DETAIL_TTL_MS, 'movies', context, () => assert.fail('negative entries are served from memory')),
    (error) => failureOf(error).failure === 'not_found');
});

test('catalog loads take a slot from the shared upstream limiter and give it back', async () => {
  const releases: (() => void)[] = [];
  const blocked = Array.from({length: LIMITER_MAX_ACTIVE}, (_, index) =>
    catalogCached(`test:hold:${index}`, LIST_TTL_MS, 'movies', {signal: new AbortController().signal}, () => new Promise<number>((resolve) => {
      releases.push(() => resolve(index));
    })));
  await clock.advance(0);
  let started = false;
  const waiting = catalogCached('test:waiting', LIST_TTL_MS, 'movies', {signal: new AbortController().signal}, async () => {
    started = true;
    return 1;
  });
  await clock.advance(0);
  assert.equal(started, false);
  releases.shift()?.();
  assert.equal((await waiting).value, 1);
  assert.equal(started, true);
  for (const release of releases) release();
  await Promise.all(blocked);
});
