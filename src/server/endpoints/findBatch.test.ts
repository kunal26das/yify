import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, test} from 'node:test';
import {MAX_FIND_IDS} from '@/core/domain/api';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, stubUpstreams} from '@/server/testing/upstreams';
import {ARTWORK_OVERVIEW_MAX} from '@/server/tmdb/project';
import {findRoute} from './find';
import {findBatchPolicy, findBatchRoute} from './findBatch';

interface Batch {
  v: 2;
  items: Record<string, {type: string; title: string; overview: string} | null>;
  failed: string[];
}

const TMDB = 'api.themoviedb.org';
const FIND = JSON.parse(readFileSync(new URL('../fixtures/v2/find.json', import.meta.url), 'utf8')) as Record<string, {artwork: unknown}>;
const ERROR_POLICY = 'public, max-age=60, s-maxage=3600';
const LONG_OVERVIEW = `${'A family saga told over four seasons. '.repeat(Math.ceil(ARTWORK_OVERVIEW_MAX / 38)).slice(0, ARTWORK_OVERVIEW_MAX - 1)}.`;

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
  delete process.env.YIFY_API_FIXTURES;
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
}

function batch(query: string, headers: Record<string, string> = {}): Promise<Response> {
  return findBatchRoute(get(`/api/v2/find${query}`, headers), {});
}

function find(imdbId: string): Promise<Response> {
  return findRoute(get(`/api/v2/find/${imdbId}`), {imdbId});
}

function findPath(imdbId: string): string {
  return `/find/${imdbId}?external_source=imdb_id&language=en-US`;
}

function show(imdbId: string, overview = 'An overview.'): Response {
  return json({movie_results: [], tv_results: [{id: Number(imdbId.slice(2)) % 1_000_000 + 1, name: `Show ${imdbId}`, overview, poster_path: '/abcdefPoster.jpg', backdrop_path: null, vote_average: 7.5}], person_results: []});
}

test('one request answers each id from the same cached TMDB lookup as the per-title route, null for an id TMDB lacks', async () => {
  const calls = upstream((request, url) => (url.pathname === '/3/find/tt7654321' ? json({movie_results: [], tv_results: [], person_results: []}) : null));
  const response = await batch('?ids=tt0133093,tt0944947,tt7654321');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.mappingMiss);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  const body = await readJson(response) as unknown as Batch;
  assert.deepEqual(body, {v: 2, items: {tt0133093: FIND.tt0133093.artwork, tt0944947: body.items.tt0944947, tt7654321: null}, failed: []});
  assert.deepEqual([body.items.tt0944947?.type, body.items.tt0944947?.title], ['tv', 'Game of Thrones']);
  assert.deepEqual(calls.paths(TMDB).sort(), [findPath('tt0133093'), findPath('tt0944947'), findPath('tt7654321')]);
  const single = await find('tt0944947');
  assert.equal(single.headers.get('x-yify-source'), 'memory');
  assert.equal((await find('tt7654321')).status, 404);
  assert.equal((await find('tt2224026')).status, 200);
  const known = await batch('?ids=tt0133093,tt0944947,tt2224026');
  assert.equal(known.headers.get('cache-control'), CACHE_POLICIES.mapping);
  assert.equal(known.headers.get('x-yify-source'), 'memory');
  assert.deepEqual(Object.keys((await readJson(known) as unknown as Batch).items).sort(), ['tt0133093', 'tt0944947', 'tt2224026']);
  assert.deepEqual(calls.paths(TMDB).sort(), [findPath('tt0133093'), findPath('tt0944947'), findPath('tt2224026'), findPath('tt7654321')]);
});

test('an id TMDB fails on lands in failed and the batch is cached for a minute only', async () => {
  upstream((request, url) => (url.pathname === '/3/find/tt0944947' ? json({status_message: 'Internal error.'}, 500) : null));
  const response = await batch('?ids=tt0133093,tt0944947');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.deepEqual(await readJson(response), {v: 2, items: {tt0133093: FIND.tt0133093.artwork}, failed: ['tt0944947']});
});

test('ids still pending at the 10 s cutoff are listed in failed', async () => {
  upstream((request, url) => (url.pathname === '/3/find/tt0944947' ? new Promise<Response>(() => undefined) : null));
  const pending = batch('?ids=tt0133093,tt0944947');
  await clock.advance(10_000);
  const response = await pending;
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.deepEqual(await readJson(response), {v: 2, items: {tt0133093: FIND.tt0133093.artwork}, failed: ['tt0944947']});
});

test('a cold batch of the most ids answers every one within one request\'s upstream budget and size cap', async () => {
  const ids = Array.from({length: MAX_FIND_IDS}, (_, index) => `tt${9_200_000 + index}`);
  const calls = upstream((request, url) => {
    const match = /^\/3\/find\/(tt92\d{5})$/.exec(url.pathname);
    return match === null ? null : show(match[1], LONG_OVERVIEW);
  });
  const response = await batch(`?ids=${ids.join(',')}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.mapping);
  const body = await readJson(response) as unknown as Batch;
  assert.deepEqual(body.failed, []);
  assert.deepEqual(Object.keys(body.items).sort(), ids);
  assert.ok(Object.values(body.items).every((artwork) => artwork?.overview.length === ARTWORK_OVERVIEW_MAX));
  assert.equal(calls.paths(TMDB).length, MAX_FIND_IDS);
});

test('the id list is validated before any upstream call and errors keep CORS and the short error cache', async () => {
  const calls = upstream();
  const most = Array.from({length: MAX_FIND_IDS + 1}, (_, index) => `tt${9_200_000 + index}`).join(',');
  for (const query of ['', '?ids=', '?ids=tt0944947,tt0133093', '?ids=tt0133093,tt0133093', `?ids=${most}`, '?ids=nm0000206', '?ids=tt0133093&ids=tt0944947',
    '?ids=tt0133093&region=US', '?imdbId=tt0133093']) {
    const response = await batch(query);
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get('cache-control'), ERROR_POLICY, query);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', query);
    assert.equal((await readJson(response) as {error: {code: string}}).error.code, 'invalid_request', query);
  }
  assert.equal(calls.urls.length, 0);
});

test('fixture mode answers from the committed mapping fixtures without the network', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  const response = await batch('?ids=tt0133093,tt7654321');
  assert.equal(response.headers.get('x-yify-source'), 'fixture');
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.mappingMiss);
  assert.deepEqual(await readJson(response), {v: 2, items: {tt0133093: FIND.tt0133093.artwork, tt7654321: null}, failed: []});
  assert.equal(calls.urls.length, 0);
});

test('a batch is charged one admission token per ten ids, so a page of lookups costs what one lookup did', async () => {
  upstream((request, url) => {
    const match = /^\/3\/find\/(tt92\d{5})$/.exec(url.pathname);
    return match === null ? null : show(match[1]);
  });
  const ids = Array.from({length: MAX_FIND_IDS}, (_, index) => `tt${9_200_000 + index}`).join(',');
  for (let request = 0; request < 30; request += 1) {
    const response = await batch(`?ids=${ids}`, {'X-Real-IP': '203.0.113.9'});
    assert.equal(response.status, 200, `request ${request}`);
  }
  const denied = await batch(`?ids=${ids}`, {'X-Real-IP': '203.0.113.9'});
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  assert.equal(denied.headers.get('access-control-allow-origin'), '*');
  assert.equal((await batch('?ids=tt9200000', {'X-Real-IP': '203.0.113.10'})).status, 200);
});

test('the policy follows the answer: every id found, some missing, or some unfinished', () => {
  const artwork = {type: 'tv' as const, title: 'T', overview: '', posterPath: null, backdropPath: null, rating: null};
  assert.equal(findBatchPolicy({v: 2, items: {tt0133093: artwork}, failed: []}), 'mapping');
  assert.equal(findBatchPolicy({v: 2, items: {tt0133093: artwork, tt0944947: null}, failed: []}), 'mappingMiss');
  assert.equal(findBatchPolicy({v: 2, items: {tt0133093: null}, failed: ['tt0944947']}), 'lastGood');
  assert.equal(CACHE_POLICIES.mappingMiss, 'public, max-age=3600, s-maxage=86400');
});
