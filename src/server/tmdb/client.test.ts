import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {createFetchBudget, UpstreamError} from '@/server/http/upstream';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {FetchStub} from '@/server/testing/fetchStub';
import {resetServerState, stubFetch} from '@/server/testing/fetchStub';
import {tmdbCacheKey, tmdbGet, tmdbParams, tmdbRequestUrl} from './client';

const SENTINEL = 'p1-sentinel-credential';
const saved = {...process.env};
let fake: FakeClock;
let logs: LogCapture;
let stub: FetchStub | null = null;

beforeEach(() => {
  resetServerState();
  process.env = {...saved, TMDB_API_KEY: SENTINEL, TMDB_API_BASE_URL: 'https://tmdb.test/3/'};
  delete process.env.YIFY_API_FIXTURES;
  fake = installFakeClock();
  logs = captureLogs();
});

afterEach(() => {
  stub?.restore();
  stub = null;
  logs.restore();
  fake.restore();
  process.env = {...saved};
});

const identity = (body: unknown) => body;

function failure(kind: string) {
  return (error: unknown) => error instanceof UpstreamError && error.failure === kind;
}

test('the URL sorts the query, adds en-US and include_adult, and appends api_key last', () => {
  assert.deepEqual(tmdbParams('/search/multi', {query: 'dune', page: '1'}), {language: 'en-US', query: 'dune', page: '1', include_adult: 'false'});
  assert.deepEqual(tmdbParams('/movie/603', {}), {language: 'en-US'});
  assert.equal(tmdbRequestUrl('/discover/movie', {page: '2', sort_by: 'popularity.desc'}, SENTINEL),
    `https://tmdb.test/3/discover/movie?include_adult=false&language=en-US&page=2&sort_by=popularity.desc&api_key=${SENTINEL}`);
  assert.equal(tmdbRequestUrl('/movie/603', {}, 'eyJhbGciOi.token'), 'https://tmdb.test/3/movie/603?language=en-US');
  assert.equal(tmdbCacheKey('/movie/603', {append_to_response: 'videos,credits'}), 'tmdb:/movie/603?append_to_response=videos%2Ccredits&language=en-US');
});

test('a v4 token goes in the Authorization header; the credential never reaches the cache key', async () => {
  process.env.TMDB_API_KEY = 'eyJhbGciOi.token';
  stub = stubFetch(() => Response.json({id: 603}));
  const result = await tmdbGet('/movie/603', {}, 1000, identity, new AbortController().signal);
  assert.deepEqual(result, {value: {id: 603}, source: 'upstream'});
  assert.equal(stub.requests[0].headers.get('authorization'), 'Bearer eyJhbGciOi.token');
  assert.equal(stub.urls[0].includes('api_key'), false);
  const {getServerState} = await import('@/server/http/state');
  assert.deepEqual([...getServerState().cache.keys()], ['tmdb:/movie/603?language=en-US']);
});

test('without a key the call fails as auth before any fetch and flags the alert', async () => {
  delete process.env.TMDB_API_KEY;
  stub = stubFetch(() => Response.json({}));
  const budget = createFetchBudget();
  await assert.rejects(tmdbGet('/movie/603', {}, 1000, identity, new AbortController().signal, budget), failure('auth'));
  assert.equal(stub.requests.length, 0);
  assert.equal(budget.authFailed, true);
  assert.deepEqual(logs.lines, [{t: 'api', alert: 'tmdb_auth'}]);
});

test('HTTP statuses map to upstream failures and 401 raises the auth alert', async () => {
  const cases: [number, Record<string, string>, string, number | null][] = [
    [404, {}, 'not_found', null],
    [401, {}, 'auth', null],
    [429, {'Retry-After': '30'}, 'rate_limited', 30],
    [429, {}, 'rate_limited', 10],
    [429, {'Retry-After': '900'}, 'rate_limited', 60],
    [500, {}, 'unavailable', null],
    [503, {}, 'unavailable', null],
    [418, {}, 'invalid', null],
  ];
  for (const [status, headers, kind, retry] of cases) {
    resetServerState();
    stub?.restore();
    stub = stubFetch(() => new Response('{}', {status, headers}));
    const budget = createFetchBudget();
    await assert.rejects(tmdbGet(`/movie/${status}`, {}, 1000, identity, new AbortController().signal, budget),
      (error: unknown) => error instanceof UpstreamError && error.failure === kind && error.retryAfterSeconds === retry);
    assert.equal(budget.authFailed, status === 401, String(status));
    assert.equal(stub.requests.length, 1, 'HTTP errors are not retried');
  }
});

test('a 200 body with success false maps status_code 34, 25 and others; a decode failure is invalid', async () => {
  const cases: [number, string][] = [[34, 'not_found'], [25, 'rate_limited'], [7, 'invalid']];
  for (const [code, kind] of cases) {
    resetServerState();
    stub?.restore();
    stub = stubFetch(() => Response.json({success: false, status_code: code}));
    await assert.rejects(tmdbGet('/movie/1', {}, 1000, identity, new AbortController().signal), failure(kind));
  }
  resetServerState();
  stub?.restore();
  stub = stubFetch(() => Response.json({id: 'x'}));
  await assert.rejects(tmdbGet('/movie/1', {}, 1000, () => {
    throw new TypeError('shape');
  }, new AbortController().signal), failure('invalid'));
});

test('a spent budget fails without fetching and a cache hit spends nothing', async () => {
  stub = stubFetch(() => Response.json({id: 1}));
  const budget = createFetchBudget(1);
  await tmdbGet('/movie/1', {}, 60_000, identity, new AbortController().signal, budget);
  assert.equal(budget.remaining, 0);
  await tmdbGet('/movie/1', {}, 60_000, identity, new AbortController().signal, budget);
  await assert.rejects(tmdbGet('/movie/2', {}, 60_000, identity, new AbortController().signal, budget), failure('unavailable'));
  assert.equal(stub.requests.length, 1);
});
