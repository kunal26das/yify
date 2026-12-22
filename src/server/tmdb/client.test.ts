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
import {TMDB_PUBLIC_KEY} from './key';

const saved = {...process.env};
let fake: FakeClock;
let logs: LogCapture;
let stub: FetchStub | null = null;

beforeEach(() => {
  resetServerState();
  process.env = {...saved, TMDB_API_BASE_URL: 'https://tmdb.test/3/'};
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

test('the URL sorts the query, adds en-US and appends the public v1 key last', () => {
  assert.deepEqual(tmdbParams({external_source: 'imdb_id'}), {language: 'en-US', external_source: 'imdb_id'});
  assert.deepEqual(tmdbParams({}), {language: 'en-US'});
  assert.equal(tmdbRequestUrl('/find/tt0133093', {external_source: 'imdb_id'}),
    `https://tmdb.test/3/find/tt0133093?external_source=imdb_id&language=en-US&api_key=${TMDB_PUBLIC_KEY}`);
  assert.equal(tmdbRequestUrl('/watch/providers/regions', {}), `https://tmdb.test/3/watch/providers/regions?language=en-US&api_key=${TMDB_PUBLIC_KEY}`);
  assert.equal(tmdbCacheKey('/movie/603/watch/providers', {}), 'tmdb:/movie/603/watch/providers?language=en-US');
  assert.equal(TMDB_PUBLIC_KEY, '27348b00a69a63a9825b9ec3532f2246');
});

test('the key comes from the code, never from the environment, and never reaches the cache key', async () => {
  process.env.TMDB_API_KEY = 'environment-value-is-ignored';
  stub = stubFetch(() => Response.json({id: 603}));
  const result = await tmdbGet('/movie/603/watch/providers', {}, 1000, identity, new AbortController().signal);
  assert.deepEqual(result, {value: {id: 603}, source: 'upstream'});
  assert.equal(new URL(stub.urls[0]).searchParams.get('api_key'), TMDB_PUBLIC_KEY);
  assert.equal(stub.requests[0].headers.get('authorization'), null);
  assert.equal(stub.urls[0].includes('environment-value-is-ignored'), false);
  const {getServerState} = await import('@/server/http/state');
  assert.deepEqual([...getServerState().cache.keys()], ['tmdb:/movie/603/watch/providers?language=en-US']);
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
