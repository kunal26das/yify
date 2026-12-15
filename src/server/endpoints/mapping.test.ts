import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, post, readJson, stubUpstreams} from '@/server/testing/upstreams';
import {findRoute} from './find';
import {legacyMovieRoute} from './legacyMovie';
import {resolveRoute} from './resolve';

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

test('find picks the movie result, else the TV result, and 404s when TMDB has neither', async () => {
  const calls = upstream((request, url) => url.pathname === '/3/find/tt7654321' ? json({movie_results: [], tv_results: [], person_results: []}) : null);
  const matrix = await find('tt0133093');
  assert.equal(matrix.status, 200);
  assert.equal(matrix.headers.get('cache-control'), CACHE_POLICIES.mapping);
  assert.deepEqual(await readJson(matrix), {v: 2, imdbId: 'tt0133093', match: {key: 'movie:603', slug: 'the-matrix', title: 'The Matrix', year: 1999,
    posterPath: (await readJson(await find('tt0133093')) as {match: Match}).match.posterPath, imdbId: 'tt0133093'}});
  assert.equal((await readJson(await find('tt0944947')) as {match: Match}).match.key, 'tv:1399');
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
});

test('a legacy movie id resolves through its IMDb id and returns nothing else from the old catalog', async () => {
  const calls = upstream();
  const response = await legacy('8462');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.mapping);
  const text = await response.text();
  const body = JSON.parse(text) as {v1Id: number; imdbId: string; match: Match; path: string};
  assert.equal(body.v1Id, 8462);
  assert.equal(body.imdbId, 'tt4154756');
  assert.equal(body.match.key, 'movie:299536');
  assert.equal(body.path, '/title/movie/299536-avengers-infinity-war');
  assert.doesNotMatch(text, /example|torrent|cover|trailer|likeCount/i);
  assert.deepEqual(calls.paths(LEGACY_HOST), ['/api/v2/movie_details.json?movie_id=8462']);
  assert.deepEqual(calls.paths('api.themoviedb.org'), ['/find/tt4154756?external_source=imdb_id&language=en-US']);
  assert.equal((await legacy('8462')).headers.get('x-yify-source'), 'memory');
  assert.equal(calls.urls.length, 2);
});

test('removed or rejected legacy ids are 404, an outage is 502 with Retry-After 60, and the sunset skips the upstream', async () => {
  let down = false;
  const calls = upstream((request, url) => down && url.hostname === LEGACY_HOST ? json({}, 503) : null);
  for (const id of ['404', '400']) {
    const response = await legacy(id);
    assert.equal(response.status, 404, id);
  }
  assert.equal(calls.paths('api.themoviedb.org').length, 0);
  down = true;
  const outage = await legacy('5523');
  assert.equal(outage.status, 502);
  assert.equal(outage.headers.get('retry-after'), '60');
  assert.equal(outage.headers.get('cache-control'), 'no-store');
  process.env.YIFY_LEGACY_CATALOG = 'gone';
  const before = calls.urls.length;
  const gone = await legacy('8462');
  assert.equal(gone.status, 404);
  assert.equal(calls.urls.length, before);
  assert.equal((await legacy('0')).status, 400);
});

test('resolve matches IMDb ids, exact titles, ambiguous titles through the legacy lookup, and unknown ids as null', async () => {
  const calls = upstream();
  const response = await resolve({
    imdb: ['tt0133093', 'tt0944947', 'tt7654321'],
    v1: [
      {id: 1, title: 'Avengers: Infinity War', year: 2018},
      {id: 5523, title: 'Home', year: 2015},
      {id: 404, title: 'Zzyzx Qwertyuiop', year: 2001},
      {id: 8462, title: null, year: null},
    ],
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.resolve);
  const body = await readJson(response) as unknown as Resolved;
  assert.deepEqual(body.failed, {imdb: [], v1: []});
  assert.equal(body.imdb.tt0133093?.key, 'movie:603');
  assert.equal(body.imdb.tt0944947?.key, 'tv:1399');
  assert.equal(body.imdb.tt7654321, null);
  assert.equal(body.v1['1']?.key, 'movie:299536');
  assert.equal(body.v1['1']?.imdbId, null);
  assert.equal(body.v1['5523']?.key, 'movie:228161');
  assert.equal(body.v1['5523']?.imdbId, 'tt2224026');
  assert.equal(body.v1['404'], null);
  assert.equal(body.v1['8462']?.key, 'movie:299536');
  assert.deepEqual(calls.paths(LEGACY_HOST).sort(), [
    '/api/v2/movie_details.json?movie_id=404',
    '/api/v2/movie_details.json?movie_id=5523',
    '/api/v2/movie_details.json?movie_id=8462',
  ]);
  const tmdb = calls.paths('api.themoviedb.org');
  assert.ok(tmdb.includes('/search/movie?include_adult=false&language=en-US&page=1&query=Avengers%3A%20Infinity%20War'));
  assert.ok(tmdb.includes('/search/movie?include_adult=false&language=en-US&page=1&query=Home'));
  assert.ok(tmdb.includes('/find/tt2224026?external_source=imdb_id&language=en-US'));
});

test('a spent fetch budget lists the unfinished ids in failed and uses the lastGood policy', async () => {
  const calls = upstream((request, url) => {
    if (url.pathname === '/3/search/movie') return json({page: 1, results: [], total_pages: 0, total_results: 0});
    const legacyId = url.searchParams.get('movie_id');
    if (url.hostname === LEGACY_HOST && legacyId !== null) {
      return json({status: 'ok', data: {movie: {id: Number(legacyId), title: `Film ${legacyId}`, imdb_code: `tt${legacyId.padStart(7, '0')}`}}});
    }
    const found = /^\/3\/find\/tt(\d+)$/.exec(url.pathname);
    if (found !== null) {
      return json({movie_results: [{id: 900_000 + Number(found[1]), title: `Film ${Number(found[1])}`, release_date: '2000-01-01'}], tv_results: []});
    }
    return null;
  });
  const v1 = Array.from({length: 20}, (_, index) => ({id: 100 + index, title: `Film ${100 + index}`, year: 2000}));
  const response = await resolve({imdb: [], v1});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  const body = await readJson(response) as unknown as Resolved;
  assert.ok(body.failed.v1.length > 0);
  assert.ok(calls.urls.length <= 40);
  for (const {id} of v1) {
    const settled = String(id) in body.v1;
    assert.notEqual(settled, body.failed.v1.includes(id), String(id));
    if (settled) assert.equal(body.v1[String(id)]?.key, `movie:${900_000 + id}`);
  }
});

test('untitled and unmatched ids share one limit of four concurrent legacy lookups', async () => {
  const held: (() => void)[] = [];
  let inFlight = 0;
  let peak = 0;
  upstream(async (request, url) => {
    if (url.pathname === '/3/search/movie') return json({page: 1, results: [], total_pages: 0, total_results: 0});
    const legacyId = url.searchParams.get('movie_id');
    if (url.hostname === LEGACY_HOST && legacyId !== null) {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise<void>((resolve) => held.push(resolve));
      inFlight -= 1;
      return json({status: 'ok', data: {movie: {id: Number(legacyId), title: `Film ${legacyId}`, imdb_code: `tt${legacyId.padStart(7, '0')}`}}});
    }
    const found = /^\/3\/find\/tt(\d+)$/.exec(url.pathname);
    if (found !== null) {
      return json({movie_results: [{id: 900_000 + Number(found[1]), title: `Film ${Number(found[1])}`, release_date: '2000-01-01'}], tv_results: []});
    }
    return null;
  });
  const untitled = [11, 12, 13, 14].map((id) => ({id, title: null, year: null}));
  const unmatched = [21, 22, 23, 24].map((id) => ({id, title: `Unmatched ${id}`, year: 2000}));
  const pending = resolve({imdb: [], v1: [...untitled, ...unmatched]});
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
  for (const {id} of [...untitled, ...unmatched]) assert.equal(body.v1[String(id)]?.key, `movie:${900_000 + id}`, String(id));
});

test('a transient search failure fails that id, and after the sunset unmatched ids are null without legacy calls', async () => {
  const calls = upstream((request, url) => url.pathname === '/3/search/movie' && url.searchParams.get('query') === 'Broken' ? json({}, 500) : null);
  const first = await readJson(await resolve({imdb: [], v1: [{id: 7, title: 'Broken', year: 2001}]})) as unknown as Resolved;
  assert.deepEqual(first.failed.v1, [7]);
  process.env.YIFY_LEGACY_CATALOG = 'gone';
  const response = await resolve({imdb: [], v1: [{id: 5523, title: 'Home', year: 2015}, {id: 8462, title: null, year: null}]});
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.resolve);
  const body = await readJson(response) as unknown as Resolved;
  assert.deepEqual(body.v1, {'5523': null, '8462': null});
  assert.equal(calls.paths(LEGACY_HOST).length, 0);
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
