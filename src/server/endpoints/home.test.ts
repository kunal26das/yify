import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {apiLines, captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, tmdbFixtures, stubUpstreams} from '@/server/testing/upstreams';
import {homeRoute} from './home';

const RAIL_ORDER = ['trending', 'popular-movies', 'in-theaters', 'streaming-now', 'popular-tv', 'acclaimed', 'new-episodes'];

interface Item {
  key: string;
  type: string;
  posterPath: string | null;
  backdropPath: string | null;
  trailer?: {key: string} | null;
}

interface Home {
  v: number;
  region: string;
  generatedAt: string;
  hero: Item[];
  rails: {id: string; kind: string; items: Item[]}[];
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
});

function home(region = 'IN'): Promise<Response> {
  return homeRoute(get(`/api/v2/home?region=${region}`), {});
}

async function fixture(path: string): Promise<{results: Record<string, unknown>[]}> {
  const separator = path.includes('?') ? '&' : '?';
  return await (await tmdbFixtures(new Request(`https://api.themoviedb.org/3${path}${separator}api_key=x`))).json() as {results: Record<string, unknown>[]};
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
}

test('home assembles the hero and seven rails from the recorded responses within the call budget', async () => {
  const calls = upstream();
  const response = await home();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.list);
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  const body = await readJson(response) as unknown as Home;
  assert.equal(body.v, 2);
  assert.equal(body.region, 'IN');
  assert.equal(body.generatedAt, '2026-12-15T10:00:00.000Z');
  assert.equal(body.hero.length, 5);
  assert.ok(body.hero.every((item) => item.posterPath !== null && item.backdropPath !== null && item.trailer));
  assert.deepEqual(body.rails.map((rail) => rail.id), RAIL_ORDER);
  assert.deepEqual(body.rails.map((rail) => [rail.kind, rail.items.length]), [['ranked', 10], ...Array(6).fill(['posters', 20])]);
  assert.ok(body.rails[0].items.every((item) => item.type === 'movie' || item.type === 'tv'));
  assert.ok(body.rails.find((rail) => rail.id === 'popular-tv')?.items.every((item) => item.type === 'tv'));
  assert.ok(body.rails.find((rail) => rail.id === 'popular-movies')?.items.every((item) => item.type === 'movie'));
  const tmdb = calls.paths('api.themoviedb.org');
  assert.ok(tmdb.length <= 18);
  assert.equal(tmdb.filter((path) => path.endsWith('/videos?language=en-US')).length, 10);
  assert.ok(tmdb.includes('/discover/movie?include_adult=false&language=en-US&page=1&primary_release_date.lte=2026-12-15&sort_by=primary_release_date.desc&vote_count.gte=20&watch_region=IN&with_watch_monetization_types=flatrate'));
  assert.ok(tmdb.includes('/movie/top_rated?language=en-US&page=1'));
  assert.ok(Buffer.byteLength(JSON.stringify(body)) < 150 * 1024);
  const again = await home();
  assert.equal(again.headers.get('x-yify-source'), 'memory');
  assert.equal(calls.paths('api.themoviedb.org').length, tmdb.length);
});

test('the hero needs a poster and a backdrop, puts trailers first and drops adult items from rails', async () => {
  const day = await fixture('/trending/all/day?language=en-US');
  const week = await fixture('/trending/all/week?language=en-US');
  const results = [{...day.results[0], backdrop_path: null}, ...day.results.slice(1)];
  const candidates = results
    .filter((raw) => (raw.media_type === 'movie' || raw.media_type === 'tv') && raw.poster_path && raw.backdrop_path && raw.adult !== true)
    .map((raw) => `${raw.media_type}:${raw.id}`)
    .slice(0, 10);
  const withTrailer = new Set([candidates[2], candidates[4]]);
  upstream((request, url) => {
    if (url.pathname === '/3/trending/all/day') return json({...day, results});
    if (url.pathname === '/3/trending/all/week') return json({...week, results: [{...week.results[0], id: 1, adult: true, media_type: 'movie', title: 'Adult'}, ...week.results]});
    const video = /^\/3\/(movie|tv)\/(\d+)\/videos$/.exec(url.pathname);
    if (video === null) return null;
    const trailer = {iso_639_1: 'en', site: 'YouTube', key: `trailer${video[2]}`.slice(0, 11).padEnd(11, 'x'), type: 'Trailer', official: true, name: 'Trailer', published_at: '2026-01-01T00:00:00.000Z'};
    return json({id: Number(video[2]), results: withTrailer.has(`${video[1]}:${video[2]}`) ? [trailer] : []});
  });
  const body = await readJson(await home()) as unknown as Home;
  assert.ok(!body.hero.some((item) => item.key === `${day.results[0].media_type}:${day.results[0].id}`));
  assert.deepEqual(body.hero.map((item) => item.key), [candidates[2], candidates[4], candidates[0], candidates[1], candidates[3]]);
  assert.deepEqual(body.hero.map((item) => item.trailer !== null), [true, true, false, false, false]);
  const trending = body.rails.find((rail) => rail.id === 'trending');
  assert.ok(trending && !trending.items.some((item) => item.key === 'movie:1'));
  assert.equal(trending?.items.length, 10);
});

test('in-theaters and streaming-now are omitted below eight items without degrading the response', async () => {
  const nowPlaying = await fixture('/movie/now_playing?language=en-US&page=1&region=IN');
  upstream((request, url) => {
    if (url.pathname === '/3/movie/now_playing') return json({...nowPlaying, results: nowPlaying.results.slice(0, 7)});
    if (url.pathname === '/3/discover/movie') return json({page: 1, results: [], total_pages: 1, total_results: 0});
    return null;
  });
  const response = await home();
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.list);
  const body = await readJson(response) as unknown as Home;
  assert.deepEqual(body.rails.map((rail) => rail.id), ['trending', 'popular-movies', 'popular-tv', 'acclaimed', 'new-episodes']);
});

test('a failed rail without last-good is omitted and the home keeps the list policy', async () => {
  upstream((request, url) => url.pathname === '/3/tv/popular' ? json({}, 500) : null);
  const response = await home();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.list);
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  const body = await readJson(response) as unknown as Home;
  assert.deepEqual(body.rails.map((rail) => rail.id), RAIL_ORDER.filter((id) => id !== 'popular-tv'));
});

test('a failed rail with last-good keeps its stale items, says last-good and uses the lastGood policy', async () => {
  let failing = false;
  upstream((request, url) => failing && url.pathname === '/3/tv/popular' ? json({}, 500) : null);
  const fresh = await readJson(await home()) as unknown as Home;
  failing = true;
  await clock.advance(30 * 60 * 1000 + 1);
  const response = await home();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-yify-source'), 'last-good');
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  const body = await readJson(response) as unknown as Home;
  assert.deepEqual(body.rails.map((rail) => rail.id), RAIL_ORDER);
  assert.deepEqual(body.rails.find((rail) => rail.id === 'popular-tv'), fresh.rails.find((rail) => rail.id === 'popular-tv'));
});

test('rails still pending at the 12 s assembly deadline are dropped and the home uses the lastGood policy', async () => {
  upstream((request, url) => url.pathname === '/3/movie/top_rated' ? new Promise<Response>(() => undefined) : null);
  const pending = home();
  await clock.advance(12_000);
  const response = await pending;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  const body = await readJson(response) as unknown as Home;
  assert.deepEqual(body.rails.map((rail) => rail.id), RAIL_ORDER.filter((id) => id !== 'acclaimed'));
  assert.equal(body.hero.length, 5);
});

test('the hero and four failed rails answer 502 with Retry-After 30', async () => {
  const failing = new Set(['/3/trending/all/day', '/3/trending/all/week', '/3/movie/popular', '/3/tv/popular', '/3/tv/on_the_air']);
  upstream((request, url) => failing.has(url.pathname) ? json({}, 503) : null);
  const response = await home();
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('retry-after'), '30');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json() as {error: {code: string}}).error.code, 'upstream_unavailable');
  assert.equal(apiLines(logs).at(-1)?.status, 502);
});

test('home requires a valid region', async () => {
  const calls = upstream();
  for (const query of ['', '?region=india', '?region=IN&page=2']) {
    const response = await homeRoute(get(`/api/v2/home${query}`), {});
    assert.equal(response.status, 400);
  }
  assert.equal(calls.urls.length, 0);
});
