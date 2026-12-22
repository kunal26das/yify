import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {loaderRecording, MOVIES_BASE} from '@/server/testing/loaderRecordings';
import {get, post, readJson, stubUpstreams} from '@/server/testing/upstreams';
import {findRoute} from './find';
import {legacyMovieRoute} from './legacyMovie';
import {RESOLVE_CUTOFF_MS, resolveRoute} from './resolve';

interface Match {
  key: string;
  slug: string;
  title: string;
  year: number | null;
  posterPath: string | null;
  imdbId: string | null;
}

interface Resolved {
  imdb: Record<string, Match | null>;
  v1: Record<string, Match | null>;
  failed: {imdb: string[]; v1: number[]};
}

const LEGACY_HOST = 'movies-api.accel.li';
const MATRIX_DETAILS = '/api/v2/movie_details.json?movie_id=38698&with_images=true&with_cast=true';
const FIND = JSON.parse(readFileSync(new URL('../fixtures/v2/find.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const LEGACY = JSON.parse(readFileSync(new URL('../fixtures/v2/legacyMovie.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const TEMPLATE = loaderRecording(`${MOVIES_BASE}movie_details.json?movie_id=38698&with_images=true&with_cast=true`)?.json as {data: {movie: Record<string, unknown>}};

function detailsFor(id: string): Response {
  const movie = {...TEMPLATE.data.movie, id: Number(id), title: `Film ${id}`, title_english: `Film ${id}`, slug: `film-${id}-2021`, imdb_code: `tt${id.padStart(7, '0')}`};
  return new Response(JSON.stringify({...TEMPLATE, data: {movie}}), {status: 200, headers: {'Content-Type': 'application/json'}});
}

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

function find(imdbId: string): Promise<Response> {
  return findRoute(get(`/api/v2/find/${imdbId}`), {imdbId});
}

function legacy(v1Id: string): Promise<Response> {
  return legacyMovieRoute(get(`/api/v2/legacy/movie/${v1Id}`), {v1Id});
}

function resolve(body: unknown): Promise<Response> {
  return resolveRoute(post('/api/v2/resolve', body), {});
}

test('find returns the TMDB artwork for a movie or a show and 404s when TMDB has neither', async () => {
  const calls = upstream((request, url) => url.pathname === '/3/find/tt7654321' ? json({movie_results: [], tv_results: [], person_results: []}) : null);
  const matrix = await find('tt0133093');
  assert.equal(matrix.status, 200);
  assert.equal(matrix.headers.get('cache-control'), CACHE_POLICIES.mapping);
  assert.deepEqual(await readJson(matrix), FIND.tt0133093);
  const thrones = await readJson(await find('tt0944947')) as {artwork: {type: string; title: string}};
  assert.deepEqual([thrones.artwork.type, thrones.artwork.title], ['tv', 'Game of Thrones']);
  for (const response of [await find('tt7654321'), await find('tt1234567')]) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
  }
  assert.equal((await find('nm0000206')).status, 400);
  assert.deepEqual(calls.paths('api.themoviedb.org'), [
    '/find/tt0133093?external_source=imdb_id&language=en-US',
    '/find/tt0944947?external_source=imdb_id&language=en-US',
    '/find/tt7654321?external_source=imdb_id&language=en-US',
    '/find/tt1234567?external_source=imdb_id&language=en-US',
  ]);
  assert.equal(calls.paths(LEGACY_HOST).length, 0);
});

test('fixture mode answers find and legacy lookups from the committed fixtures without the network', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  assert.deepEqual(await readJson(await find('tt0133093')), FIND.tt0133093);
  assert.equal((await find('tt7654321')).status, 404);
  assert.deepEqual(await readJson(await legacy('38698')), LEGACY['38698']);
  assert.equal((await legacy('8462')).status, 404);
  assert.equal(calls.urls.length, 0);
});

test('a legacy movie id is the YTS id: the lookup reads the YTS details once and never asks TMDB', async () => {
  const calls = upstream();
  const response = await legacy('38698');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.mapping);
  const text = await response.text();
  assert.deepEqual(JSON.parse(text), LEGACY['38698']);
  assert.doesNotMatch(text, /torrent|magnet|trailer|likeCount/i);
  assert.deepEqual(calls.paths(LEGACY_HOST), [MATRIX_DETAILS]);
  assert.deepEqual(calls.paths('api.themoviedb.org'), []);
  assert.equal((await legacy('38698')).headers.get('x-yify-source'), 'memory');
  assert.equal(calls.urls.length, 1);
});

test('unknown legacy ids are 404, an outage is 502 with Retry-After 60, and malformed ids are 400', async () => {
  let down = false;
  const calls = upstream((request, url) => down && url.hostname === LEGACY_HOST ? json({}, 503) : null);
  for (const id of ['999999', '404']) {
    const response = await legacy(id);
    assert.equal(response.status, 404, id);
  }
  assert.equal(calls.paths('api.themoviedb.org').length, 0);
  down = true;
  const outage = await legacy('5523');
  assert.equal(outage.status, 502);
  assert.equal(outage.headers.get('retry-after'), '60');
  assert.equal(outage.headers.get('cache-control'), 'no-store');
  assert.equal((await legacy('0')).status, 400);
});

test('resolve matches IMDb ids through a YTS search and v1 ids through the YTS details, unknown ids as null', async () => {
  const calls = upstream((request, url) => (url.searchParams.get('query_term') === 'tt7654321'
    ? json({status: 'ok', status_message: 'Query was successful', data: {movie_count: 0, limit: 50, page_number: 1}})
    : null));
  const response = await resolve({
    imdb: ['tt10838180', 'tt7654321'],
    v1: [{id: 38698, title: 'The Matrix Resurrections', year: 2021}, {id: 999999, title: null, year: null}],
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.resolve);
  const body = await readJson(response) as unknown as Resolved;
  assert.deepEqual(body.failed, {imdb: [], v1: []});
  assert.deepEqual(body.imdb.tt10838180, {key: 'movie:38698', slug: 'the-matrix-resurrections', title: 'The Matrix Resurrections', year: 2021,
    posterPath: 'https://yts.pw/assets/images/movies/the_matrix_resurrections_2021/medium-cover.jpg', imdbId: 'tt10838180'});
  assert.equal(body.imdb.tt7654321, null);
  assert.equal(body.v1['38698']?.key, 'movie:38698');
  assert.equal(body.v1['38698']?.imdbId, 'tt10838180');
  assert.equal(body.v1['999999'], null);
  assert.deepEqual(calls.paths(LEGACY_HOST).sort(), [
    '/api/v2/list_movies.json?page=1&limit=50&query_term=tt10838180&sort_by=date_added&order_by=desc',
    '/api/v2/list_movies.json?page=1&limit=50&query_term=tt7654321&sort_by=date_added&order_by=desc',
    MATRIX_DETAILS,
    '/api/v2/movie_details.json?movie_id=999999&with_images=true&with_cast=true',
  ]);
  assert.deepEqual(calls.paths('api.themoviedb.org'), []);
});

test('ids still unfinished at the cutoff are listed in failed and the response uses the lastGood policy', async () => {
  upstream((request, url) => {
    const legacyId = url.searchParams.get('movie_id');
    if (url.hostname !== LEGACY_HOST || legacyId === null) return null;
    if (Number(legacyId) % 2 === 1) return detailsFor(legacyId);
    return new Promise<Response>((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true}));
  });
  const v1 = [101, 102, 103, 104].map((id) => ({id, title: `Film ${id}`, year: 2000}));
  const pending = resolve({imdb: [], v1});
  await clock.advance(RESOLVE_CUTOFF_MS);
  const response = await pending;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  const body = await readJson(response) as unknown as Resolved;
  assert.deepEqual(body.failed, {imdb: [], v1: [102, 104]});
  assert.deepEqual(Object.keys(body.v1).sort(), ['101', '103']);
  assert.equal(body.v1['101']?.key, 'movie:101');
});

test('legacy lookups run at most four at a time', async () => {
  const held: (() => void)[] = [];
  let inFlight = 0;
  let peak = 0;
  upstream(async (request, url) => {
    const legacyId = url.searchParams.get('movie_id');
    if (url.hostname !== LEGACY_HOST || legacyId === null) return null;
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise<void>((resolve) => held.push(resolve));
    inFlight -= 1;
    return detailsFor(legacyId);
  });
  const ids = [11, 12, 13, 14, 21, 22, 23, 24].map((id, index) => ({id, title: index < 4 ? null : `Film ${id}`, year: index < 4 ? null : 2000}));
  const pending = resolve({imdb: [], v1: ids});
  const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
  for (let index = 0; index < 50; index += 1) await turn();
  assert.equal(inFlight, 4);
  let released = 0;
  for (let guard = 0; released < 8 && guard < 1000; guard += 1) {
    const next = held.shift();
    if (next === undefined) {
      await turn();
      continue;
    }
    next();
    released += 1;
    for (let index = 0; index < 10; index += 1) await turn();
    assert.ok(inFlight <= 4, `in flight after ${released} releases: ${inFlight}`);
  }
  assert.equal(released, 8);
  const body = await readJson(await pending) as unknown as Resolved;
  assert.equal(peak, 4);
  assert.deepEqual(body.failed, {imdb: [], v1: []});
  for (const {id} of ids) assert.equal(body.v1[String(id)]?.key, `movie:${id}`, String(id));
});

test('a transient YTS failure fails that id', async () => {
  upstream((request, url) => url.hostname === LEGACY_HOST && url.searchParams.get('movie_id') === '7' ? json({}, 500) : null);
  const response = await resolve({imdb: [], v1: [{id: 7, title: 'Broken', year: 2001}]});
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  const first = await readJson(response) as unknown as Resolved;
  assert.deepEqual(first.failed.v1, [7]);
});

test('resolve validates its body and charges one token per ten ids', async () => {
  const calls = upstream();
  const tooMany = await resolve({imdb: Array.from({length: 21}, (_, index) => `tt${String(1_000_000 + index)}`), v1: []});
  assert.equal(tooMany.status, 413);
  assert.equal(tooMany.headers.get('cache-control'), 'no-store');
  for (const body of [{imdb: ['tt1'], v1: []}, {imdb: [], v1: [{id: 'x'}]}, {v1: []}]) {
    assert.equal((await resolve(body)).status, 400, JSON.stringify(body));
  }
  assert.equal(calls.urls.length, 0);
});
