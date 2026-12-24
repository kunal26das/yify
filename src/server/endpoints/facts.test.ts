import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {MAX_FACTS_IDS} from '@/core/domain/api';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import {FETCH_BUDGET} from '@/server/http/upstream';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, stubUpstreams} from '@/server/testing/upstreams';
import {factsPolicy, factsRoute} from './facts';
import {titleRoute} from './title';

interface Facts {
  v: 2;
  items: Record<string, {runtimeMinutes: number | null; genres: string[]} | null>;
  failed: number[];
}

interface MovieBody {
  title: {runtimeMinutes: number | null; genres: {name: string}[]};
}

const YTS = 'movies-api.accel.li';
const RECORDED = [23, 24, 28, 29, 26977, 38130, 38698, 38746, 38982, 39166, 40617, 59406, 80687, 80688, 80689, 80691];
const ERROR_POLICY = 'public, max-age=60, s-maxage=3600';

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

function facts(query: string, headers: Record<string, string> = {}): Promise<Response> {
  return factsRoute(get(`/api/v2/facts${query}`, headers), {});
}

function movie(id: number): Promise<Response> {
  return titleRoute(get(`/api/v2/title/movie/${id}`), {type: 'movie', id: String(id)});
}

function detailsPath(id: number): string {
  return `/api/v2/movie_details.json?movie_id=${id}&with_images=true&with_cast=true`;
}

function detailsId(url: URL): number | null {
  return url.pathname === '/api/v2/movie_details.json' ? Number(url.searchParams.get('movie_id')) : null;
}

function details(id: number, overrides: Record<string, unknown> = {}): Response {
  const title = `Movie ${id}`;
  return json({status: 'ok', status_message: 'Query was successful', data: {movie: {
    id, url: `https://yts.pw/movies/movie-${id}`, imdb_code: `tt${9_000_000 + id}`, title, title_english: title, title_long: `${title} (2020)`,
    slug: `movie-${id}`, year: 2020, rating: 7.1, runtime: 90 + (id % 60), genres: ['Drama', 'drama', 'Mystery'], like_count: 3,
    description_intro: 'A long evening.', description_full: 'A long evening.', yt_trailer_code: '', language: 'en', mpa_rating: '',
    background_image: '', small_cover_image: '', medium_cover_image: '', large_cover_image: '', cast: [], torrents: [],
    date_uploaded: '2020-01-01 00:00:00', date_uploaded_unix: 1577836800, ...overrides,
  }}, '@meta': {api_version: 2, execution_time: '0 ms'}});
}

test('one request answers each movie with the runtime and genres its title page shows, null where the title page answers 404', async () => {
  const calls = upstream();
  const ids = [...RECORDED, 999999];
  const response = await facts(`?ids=${ids.join(',')}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  const body = await readJson(response) as unknown as Facts;
  assert.deepEqual(Object.keys(body.items).map(Number).sort((a, b) => a - b), ids);
  assert.equal(body.items['999999'], null);
  assert.deepEqual(body.failed, []);
  assert.deepEqual(calls.paths(YTS).sort(), ids.map(detailsPath).sort());
  for (const id of RECORDED) {
    const page = await movie(id);
    assert.equal(page.status, 200, String(id));
    const {title} = await readJson(page) as unknown as MovieBody;
    assert.deepEqual(body.items[String(id)], {runtimeMinutes: title.runtimeMinutes, genres: title.genres.map((genre) => genre.name)}, String(id));
  }
  assert.equal((await movie(999999)).status, 404);
  assert.ok(Object.values(body.items).some((item) => item !== null && item.runtimeMinutes !== null && item.genres.length > 1));
  assert.equal(calls.paths(YTS).filter((path) => path.startsWith('/api/v2/movie_details.json')).length, ids.length);
  const again = await facts(`?ids=${ids.join(',')}`);
  assert.equal(again.headers.get('x-yify-source'), 'memory');
  assert.deepEqual(await readJson(again), body);
});

test('the projection keeps the title page\'s rules: genres deduplicated without case, a zero runtime unknown', async () => {
  upstream((request, url) => {
    const id = detailsId(url);
    if (id === 501) return details(501);
    if (id === 502) return details(502, {runtime: 0, genres: []});
    return null;
  });
  const body = await readJson(await facts('?ids=501,502')) as unknown as Facts;
  assert.deepEqual(body.items['501'], {runtimeMinutes: 90 + (501 % 60), genres: ['Drama', 'Mystery']});
  assert.deepEqual(body.items['502'], {runtimeMinutes: null, genres: []});
});

test('a movie YTS fails on, or answers without a title, lands in failed and the batch is cached for a minute only', async () => {
  upstream((request, url) => {
    const id = detailsId(url);
    if (id === 24) return json({status: 'error', status_message: 'Internal error.'}, 500);
    if (id === 503) return details(503, {title: ''});
    return null;
  });
  const response = await facts('?ids=23,24,503');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  const body = await readJson(response) as unknown as Facts;
  assert.deepEqual(Object.keys(body.items), ['23']);
  assert.deepEqual(body.failed, [24, 503]);
});

test('movies still pending at the 10 s cutoff are listed in failed', async () => {
  upstream((request, url) => (detailsId(url) === 24 ? new Promise<Response>(() => undefined) : null));
  const pending = facts('?ids=23,24');
  await clock.advance(10_000);
  const response = await pending;
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  const body = await readJson(response) as unknown as Facts;
  assert.deepEqual(Object.keys(body.items), ['23']);
  assert.deepEqual(body.failed, [24]);
});

test('a cold batch of the most ids fits one request\'s upstream budget even when every movie needs its one retry', async () => {
  const ids = Array.from({length: MAX_FACTS_IDS}, (_, index) => 700_001 + index);
  const tried = new Set<number>();
  const calls = upstream((request, url) => {
    const id = detailsId(url);
    if (id === null || id <= 700_000) return null;
    if (tried.has(id)) return details(id);
    tried.add(id);
    return json({status: 'error', status_message: 'Busy.'}, 503);
  });
  const response = await facts(`?ids=${ids.join(',')}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  const body = await readJson(response) as unknown as Facts;
  assert.deepEqual(body.failed, []);
  assert.deepEqual(Object.keys(body.items).map(Number), ids);
  assert.ok(Object.values(body.items).every((item) => item !== null && item.runtimeMinutes !== null));
  assert.equal(calls.paths(YTS).length, 2 * MAX_FACTS_IDS);
  assert.ok(2 * MAX_FACTS_IDS <= FETCH_BUDGET);
});

test('the id list is validated before any upstream call and errors keep CORS and the short error cache', async () => {
  const calls = upstream();
  const most = Array.from({length: MAX_FACTS_IDS + 1}, (_, index) => 700_001 + index).join(',');
  for (const query of ['', '?ids=', '?ids=24,23', '?ids=23,23', `?ids=${most}`, '?ids=tt0133093', '?ids=0', '?ids=2147483648', '?ids=023',
    '?ids=23&ids=24', '?ids=23&region=US', '?id=23', '?ids=23,,24', '?ids=23%2024']) {
    const response = await facts(query);
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get('cache-control'), ERROR_POLICY, query);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', query);
    assert.equal((await readJson(response) as {error: {code: string}}).error.code, 'invalid_request', query);
  }
  assert.equal(calls.urls.length, 0);
});

test('fixture mode answers from the committed title fixtures without the network', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  const response = await facts('?ids=23,38698,999999');
  assert.equal(response.headers.get('x-yify-source'), 'fixture');
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  const body = await readJson(response) as unknown as Facts;
  assert.deepEqual(body.items['23'], {runtimeMinutes: 97, genres: ['Action', 'Documentary', 'Drama', 'Music']});
  assert.deepEqual(body.items['38698'], {runtimeMinutes: 148, genres: ['Action', 'Sci-Fi']});
  assert.equal(body.items['999999'], null);
  assert.deepEqual(body.failed, []);
  assert.equal(calls.urls.length, 0);
});

test('a batch is charged one admission token per ten ids, so twenty movies cost what two title requests did', async () => {
  upstream((request, url) => {
    const id = detailsId(url);
    return id !== null && id > 700_000 ? details(id) : null;
  });
  const ids = Array.from({length: MAX_FACTS_IDS}, (_, index) => 700_001 + index).join(',');
  for (let request = 0; request < 60; request += 1) {
    const response = await facts(`?ids=${ids}`, {'X-Real-IP': '203.0.113.9'});
    assert.equal(response.status, 200, `request ${request}`);
  }
  const denied = await facts(`?ids=${ids}`, {'X-Real-IP': '203.0.113.9'});
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  assert.equal(denied.headers.get('access-control-allow-origin'), '*');
  assert.equal((await facts('?ids=700001', {'X-Real-IP': '203.0.113.10'})).status, 200);
});

test('the policy follows the answer: detail unless some movie is unfinished', () => {
  const known = {runtimeMinutes: 97, genres: ['Drama']};
  assert.equal(factsPolicy({v: 2, items: {23: known}, failed: []}), 'detail');
  assert.equal(factsPolicy({v: 2, items: {23: known, 999999: null}, failed: []}), 'detail');
  assert.equal(factsPolicy({v: 2, items: {23: null}, failed: [24]}), 'lastGood');
});
