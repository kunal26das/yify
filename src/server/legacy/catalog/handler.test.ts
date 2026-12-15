import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {createAdmission} from '@/server/http/admission';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';
import {CATALOG_DEADLINE_MS, GONE_MESSAGE, handleCatalogRequest, LEGACY_CACHE} from './handler';

const CATALOG = 'https://yify.expo.app/api/catalog';
const LEGACY_HOST = 'movies-api.accel.li';

let clock: FakeClock;
let logs: LogCapture;
let upstreams: Upstreams | null = null;

function upstream(override?: Override): Upstreams {
  upstreams = stubUpstreams(override);
  return upstreams;
}

beforeEach(() => {
  clock = installFakeClock();
  logs = captureLogs();
});

afterEach(() => {
  upstreams?.restore();
  upstreams = null;
  logs.restore();
  clock.restore();
  delete process.env.YIFY_LEGACY_CATALOG;
});

function catalog(operation: string, query = '', init: RequestInit = {}): Promise<Response> {
  return handleCatalogRequest(new Request(`${CATALOG}/${operation}${query ? `?${query}` : ''}`, init), operation);
}

test('successful answers carry the legacy headers and the cache policy of their operation', async () => {
  const calls = upstream();
  const cases: [string, string, string][] = [
    ['movies', 'page=1&v=2', LEGACY_CACHE.list],
    ['movies', 'query=avengers&v=2', LEGACY_CACHE.search],
    ['movie', 'id=8462&v=2', LEGACY_CACHE.details],
    ['suggestions', 'id=8462&v=2', LEGACY_CACHE.details],
    ['parental-guides', 'id=8462&v=2', LEGACY_CACHE.details],
    ['shows', 'v=2', LEGACY_CACHE.empty],
    ['episodes', 'imdbId=944947&v=2', LEGACY_CACHE.empty],
  ];
  for (const [operation, query, policy] of cases) {
    const response = await catalog(operation, query);
    assert.equal(response.status, 200, `${operation}?${query}`);
    assert.equal(response.headers.get('cache-control'), policy, `${operation}?${query}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.equal(response.headers.get('x-yify-legacy'), '1');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  }
  assert.deepEqual(calls.paths(LEGACY_HOST), [
    '/api/v2/list_movies.json?page=1&limit=20',
    '/api/v2/list_movies.json?page=1&limit=20&query_term=avengers',
    '/api/v2/movie_details.json?movie_id=8462&with_images=true&with_cast=true',
    '/api/v2/movie_suggestions.json?movie_id=8462',
    '/api/v2/movie_parental_guides.json?movie_id=8462',
  ]);
  assert.equal(calls.paths('api.themoviedb.org').length, 0);
});

test('swarm sorts are rewritten to like_count, share one cached upstream query and keep the v1 parameter mapping', async () => {
  const calls = upstream();
  for (const sort of ['download_count', 'seeds', 'peers', 'like_count', 'rating']) {
    assert.equal((await catalog('movies', `sort_by=${sort}&order_by=asc&page=3&limit=50&quality=2160p&genre=sci-fi&minimum_rating=7.5&v=2`)).status, 200);
  }
  assert.deepEqual(calls.paths(LEGACY_HOST), [
    '/api/v2/list_movies.json?page=3&limit=50&quality=2160p&minimum_rating=7.5&genre=sci-fi&sort_by=like_count&order_by=asc',
    '/api/v2/list_movies.json?page=3&limit=50&quality=2160p&minimum_rating=7.5&genre=sci-fi&sort_by=rating&order_by=asc',
  ]);
  const zero = await catalog('movies', 'minimum_rating=0&v=2');
  assert.equal(zero.status, 200);
  assert.equal(calls.paths(LEGACY_HOST).at(-1), '/api/v2/list_movies.json?page=1&limit=20');
});

test('invalid requests answer 400 and unsupported methods, HEAD included as in v1, 405 without an upstream request', async () => {
  const calls = upstream();
  const invalid = [
    ['movies', 'v=3'], ['movies', 'page=0'], ['movies', 'limit=51'], ['movies', 'genre=musical'], ['movies', 'quality=4k'],
    ['movies', 'minimum_rating=7.55'], ['movies', 'sort_by=size'], ['movies', 'page=1&page=2'], ['movies', 'unknown=1'],
    ['movies', `query=${encodeURIComponent('a\u0007b')}`], ['movies', `query=${'a'.repeat(201)}`], ['movies', `query=${'a'.repeat(2100)}`],
    ['movie', 'id=0'], ['movie', 'id=2147483648'], ['movie', ''], ['episodes', 'imdbId=tt0000000'], ['episodes', ''], ['nyaa', 'v=2'],
  ];
  for (const [operation, query] of invalid) {
    const response = await catalog(operation, query);
    assert.equal(response.status, 400, `${operation}?${query}`);
    assert.deepEqual(await response.json(), {error: 'Invalid catalog request'});
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
    const response = await catalog('movies', 'v=2', {method});
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'GET, OPTIONS');
    assert.equal(response.headers.get('cache-control'), 'no-store', method);
    if (method !== 'HEAD') assert.deepEqual(await response.json(), {error: 'Method is not allowed'});
  }
  assert.equal(calls.urls.length, 0);
});

test('anime and access answer 403 and preflight follows the v1 rules', async () => {
  const calls = upstream();
  for (const [operation, query] of [['anime', 'query=x&v=2'], ['access', 'v=2']]) {
    const response = await catalog(operation, query);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {error: 'An active subscription is required'});
  }
  const ok = await catalog('movies', 'v=2', {method: 'OPTIONS', headers: {'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'accept, content-type'}});
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-methods'), 'GET, OPTIONS');
  assert.equal(ok.headers.get('access-control-allow-headers'), 'Accept, Content-Type');
  assert.equal(ok.headers.get('access-control-max-age'), '600');
  assert.equal(ok.headers.get('access-control-allow-origin'), '*');
  const method = await catalog('movies', 'v=2', {method: 'OPTIONS', headers: {'Access-Control-Request-Method': 'POST'}});
  assert.equal(method.status, 405);
  const headers = await catalog('movies', 'v=2', {method: 'OPTIONS', headers: {'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization'}});
  assert.equal(headers.status, 400);
  assert.equal(calls.urls.length, 0);
});

test('a removed movie is 404 and upstream failures map to 502 or 504 with Retry-After', async () => {
  let mode: 'ok' | 'down' | 'rejected' | 'hang' = 'ok';
  upstream((request, url) => {
    if (url.hostname !== LEGACY_HOST || mode === 'ok') return null;
    if (mode === 'down') return new Response('{}', {status: 503});
    if (mode === 'rejected') return Response.json({status: 'error', status_message: 'Invalid'});
    return new Promise<Response>((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true}));
  });
  const removed = await catalog('movie', 'id=404&v=2');
  assert.equal(removed.status, 404);
  assert.deepEqual(await removed.json(), {error: 'This movie is no longer available in the catalog.'});
  mode = 'down';
  const down = await catalog('movie', 'id=5523&v=2');
  assert.equal(down.status, 502);
  assert.equal(down.headers.get('retry-after'), '30');
  assert.equal(down.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await down.json(), {error: 'Catalog is temporarily unavailable'});
  mode = 'rejected';
  assert.equal((await catalog('suggestions', 'id=5523&v=2')).status, 502);
  mode = 'hang';
  const pending = catalog('parental-guides', 'id=5523&v=2');
  await clock.advance(10_000);
  const timedOut = await pending;
  assert.equal(timedOut.status, 504);
  assert.equal(timedOut.headers.get('retry-after'), '10');
  assert.deepEqual(await timedOut.json(), {error: 'Catalog request timed out'});
  assert.ok(CATALOG_DEADLINE_MS > 10_000);
});

test('after one success a failing upstream serves the last good body for a minute', async () => {
  let failing = false;
  upstream((request, url) => failing && url.hostname === LEGACY_HOST ? new Response('{}', {status: 500}) : null);
  assert.equal((await catalog('movies', 'page=1&v=2')).status, 200);
  failing = true;
  await clock.advance(61_000);
  const stale = await catalog('movies', 'page=1&v=2');
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('cache-control'), LEGACY_CACHE.lastGood);
  assert.equal((await stale.json() as {movies: unknown[]}).movies.length, 3);
});

test('a client over its admission budget gets the v1 429 body with Retry-After', async () => {
  const calls = upstream();
  const admission = createAdmission();
  for (let spent = 0; spent < 120; spent += 15) {
    const permit = admission.acquire(new Request(CATALOG, {headers: {'X-Real-IP': '192.0.2.80'}}), 'json', 15);
    if (permit.allowed) permit.release();
  }
  const response = await catalog('movies', 'v=2', {headers: {'X-Real-IP': '192.0.2.80'}});
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get('retry-after')) >= 1);
  assert.deepEqual(await response.json(), {error: 'Too many catalog requests. Please try again shortly.'});
  assert.equal(calls.urls.length, 0);
});

test('the sunset answers 410 with the update message and a cacheable policy, without an upstream request', async () => {
  const calls = upstream();
  process.env.YIFY_LEGACY_CATALOG = 'gone';
  for (const [operation, query] of [['movies', 'v=2'], ['movie', 'id=8462&v=2'], ['shows', 'v=2'], ['anime', 'v=2']]) {
    const response = await catalog(operation, query);
    assert.equal(response.status, 410, operation);
    assert.equal(response.headers.get('cache-control'), LEGACY_CACHE.gone);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await response.json(), {error: GONE_MESSAGE});
  }
  assert.match(GONE_MESSAGE, /no longer supported\. Update the app from Google Play\.$/);
  assert.equal(calls.urls.length, 0);
});

test('every answer writes one log line without the request query', async () => {
  upstream();
  await catalog('movies', 'query=secret-title&v=2');
  const line = logs.lines.find((entry) => entry.route === 'catalog');
  assert.equal(line?.status, 200);
  assert.equal(line?.operation, 'movies');
  assert.deepEqual(line?.upstream, [{host: 'legacy', status: 200, ms: 0}]);
  assert.doesNotMatch(logs.raw.join('\n'), /secret-title/);
});
