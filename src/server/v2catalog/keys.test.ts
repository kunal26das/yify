import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {NEGATIVE_MAX_MS} from '@/server/http/lastGood';
import {MAX_AVAILABILITY_KEYS} from '@/server/http/params';
import {createFetchBudget, FETCH_BUDGET, UpstreamError} from '@/server/http/upstream';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {resetServerState} from '@/server/testing/fetchStub';
import {createLoaderFetch, loaderRecording, MOVIES_BASE} from '@/server/testing/loaderRecordings';
import {DETAIL_TTL_MS, MAPPING_TTL_MS} from './context';
import {
  AVAILABILITY_KEY_FETCHES,
  coldKeysPerInvocation,
  FIND_FETCHES,
  KEY_MAPPING_FETCHES,
  MAPPED_KEY_FETCHES,
  PROVIDER_FETCHES,
  titleImdbId,
} from './keys';
import {loadMovieReleases} from './movies';

let clock: FakeClock;

beforeEach(() => {
  resetServerState();
  clock = installFakeClock();
});

afterEach(() => {
  clock.restore();
  resetServerState();
});

const DETAILS = loaderRecording(`${MOVIES_BASE}movie_details.json?movie_id=38698&with_images=true&with_cast=true`)?.json as {data: {movie: Record<string, unknown>}};

function detailsFor(id: number, imdbCode = `tt${String(id).padStart(7, '0')}`): Response {
  const body = {...DETAILS, data: {movie: {...DETAILS.data.movie, id, imdb_code: imdbCode}}};
  return new Response(JSON.stringify(body), {status: 200, headers: {'Content-Type': 'application/json'}});
}

function syntheticDetails(url: string): Response | null {
  const id = Number(new URL(url).searchParams.get('movie_id'));
  return url.includes('movie_details') && id >= 1_000_000 ? detailsFor(id) : null;
}

function context(upstream: {fetch: typeof fetch}, budget = createFetchBudget()) {
  return {signal: new AbortController().signal, fetch: upstream.fetch, budget};
}

test('the availability arithmetic fits 40 keys in the 40-fetch budget once mappings and finds are cached', () => {
  assert.equal(FETCH_BUDGET, 40);
  assert.equal(MAX_AVAILABILITY_KEYS, 40);
  assert.deepEqual(KEY_MAPPING_FETCHES, {movie: 1, tv: 0});
  assert.deepEqual([FIND_FETCHES, PROVIDER_FETCHES], [1, 1]);
  assert.deepEqual(AVAILABILITY_KEY_FETCHES, {movie: 3, tv: 2});
  assert.equal(MAPPED_KEY_FETCHES * MAX_AVAILABILITY_KEYS, 40);
  assert.ok(MAPPED_KEY_FETCHES * MAX_AVAILABILITY_KEYS <= FETCH_BUDGET);
  assert.equal(coldKeysPerInvocation('movie'), 13);
  assert.equal(coldKeysPerInvocation('tv'), 20);
  assert.equal(Math.ceil((MAX_AVAILABILITY_KEYS * AVAILABILITY_KEY_FETCHES.movie) / FETCH_BUDGET), 3);
  assert.equal(KEY_MAPPING_FETCHES.movie * MAX_AVAILABILITY_KEYS, FETCH_BUDGET);
});

test('a show key maps to tt plus the number padded to 7 digits without any request', async () => {
  const upstream = createLoaderFetch();
  const budget = createFetchBudget();
  assert.equal(await titleImdbId('tv:944947', context(upstream, budget)), 'tt0944947');
  assert.equal(await titleImdbId('tv:12345678', context(upstream, budget)), 'tt12345678');
  assert.deepEqual(upstream.urls, []);
  assert.equal(budget.remaining, FETCH_BUDGET);
});

test('a movie key maps through one details request and the mapping outlives the details cache', async () => {
  const upstream = createLoaderFetch();
  const budget = createFetchBudget();
  assert.equal(await titleImdbId('movie:38698', context(upstream, budget)), 'tt10838180');
  assert.equal(budget.remaining, FETCH_BUDGET - KEY_MAPPING_FETCHES.movie);
  await clock.advance(DETAIL_TTL_MS + 1);
  assert.equal(await titleImdbId('movie:38698', context(upstream, budget)), 'tt10838180');
  assert.equal(upstream.urls.length, 1);
  await clock.advance(MAPPING_TTL_MS);
  assert.equal(await titleImdbId('movie:38698', context(upstream, budget)), 'tt10838180');
  assert.equal(upstream.urls.length, 2);
});

test('40 cold movie keys spend exactly the 40-fetch budget, the next key is refused, and the mappings stay cached', async () => {
  const upstream = createLoaderFetch(syntheticDetails);
  const budget = createFetchBudget();
  const keys = Array.from({length: MAX_AVAILABILITY_KEYS}, (_, index) => `movie:${1_000_000 + index}` as const);
  const mapped = await Promise.all(keys.map((key) => titleImdbId(key, context(upstream, budget))));
  assert.deepEqual(mapped, keys.map((key) => `tt${key.slice('movie:'.length)}`));
  assert.equal(upstream.urls.length, 40);
  assert.equal(budget.remaining, 0);
  await assert.rejects(titleImdbId('movie:2000000', context(upstream, budget)), (error) =>
    error instanceof UpstreamError && error.failure === 'unavailable' && error.retryAfterSeconds === 10);
  const fresh = createFetchBudget();
  await Promise.all(keys.map((key) => titleImdbId(key, context(upstream, fresh))));
  assert.equal(fresh.remaining, FETCH_BUDGET);
  assert.equal(upstream.urls.length, 40);
});

test('a movie without a usable IMDb code and a malformed key are not found', async () => {
  const upstream = createLoaderFetch((url) => (url.includes('movie_id=1234567&') ? detailsFor(1234567, 'tt12') : null));
  const notFound = (error: unknown) => error instanceof UpstreamError && error.failure === 'not_found';
  await assert.rejects(titleImdbId('movie:1234567', context(upstream)), notFound);
  await assert.rejects(titleImdbId('movie:999999', context(upstream)), notFound);
  await assert.rejects(titleImdbId('movie:0', context(upstream)), notFound);
});

test('a details read that finds an IMDb code while a refused mapping is still cached raises no unhandled rejection', async () => {
  let imdbCode = 'tt12';
  const upstream = createLoaderFetch((url) => (url.includes('movie_id=1234567&') ? detailsFor(1234567, imdbCode) : null));
  const notFound = (error: unknown) => error instanceof UpstreamError && error.failure === 'not_found';
  await assert.rejects(titleImdbId('movie:1234567', context(upstream)), notFound);
  imdbCode = 'tt1234567';
  await clock.advance(DETAIL_TTL_MS + 1);
  const releases = await loadMovieReleases(1234567, context(upstream));
  assert.equal(releases.source, 'upstream');
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(titleImdbId('movie:1234567', context(upstream)), notFound);
  await clock.advance(NEGATIVE_MAX_MS);
  assert.equal(await titleImdbId('movie:1234567', context(upstream)), 'tt1234567');
});
