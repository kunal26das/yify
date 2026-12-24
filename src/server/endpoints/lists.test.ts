import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {loaderRecording} from '@/server/testing/loaderRecordings';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, tmdbFixtures, stubUpstreams} from '@/server/testing/upstreams';
import {catalogListRoute} from './catalogList';
import {providersRoute} from './providers';
import {regionsRoute} from './regions';
import {searchRoute} from './search';
import {showsRoute} from './shows';

interface Summary {
  key: string;
  type: string;
  title: string;
}

interface Page {
  v: number;
  page: number;
  totalPages: number;
  totalResults: number;
  hasMore: boolean;
  results: Summary[];
}

function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../fixtures/v2/${name}`, import.meta.url), 'utf8')) as T;
}

const LISTS = fixture<Record<string, Page>>('lists.json');
const SEARCH = fixture<Record<string, Page & {q: string}>>('search.json');
const SHOWS = fixture<Record<string, {v: number; page: number; hasMore: boolean; results: Summary[]}>>('shows.json');
const YTS = 'movies-api.accel.li';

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

async function tmdbFixture(path: string): Promise<Record<string, any>> {
  return await (await tmdbFixtures(new Request(`https://api.themoviedb.org/3${path}&api_key=x`))).json() as Record<string, any>;
}

function emptyList(url: URL): Response | null {
  if (url.hostname !== YTS || !url.pathname.endsWith('/list_movies.json') || loaderRecording(url.href) !== undefined) return null;
  const data = {movie_count: 0, limit: Number(url.searchParams.get('limit')), page_number: Number(url.searchParams.get('page'))};
  return Response.json({status: 'ok', status_message: 'Query was successful', data});
}

function ytsQuery(path: string): string {
  return path.slice(path.indexOf('?') + 1);
}

test('the browse list is the v1 default YTS list: 50 movies by date added, newest first', async () => {
  const calls = upstream();
  const response = await catalogListRoute(get('/api/v2/discover'), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.list);
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  const body = await readJson(response) as unknown as Page;
  const recorded = LISTS['page=1&limit=50&sort_by=date_added&order_by=desc'];
  assert.deepEqual(body, recorded);
  assert.ok(body.results.every((item) => item.type === 'movie' && /^movie:\d+$/.test(item.key)));
  assert.deepEqual(calls.paths(YTS), ['/api/v2/list_movies.json?page=1&limit=50&sort_by=date_added&order_by=desc']);
  assert.deepEqual(calls.paths('api.themoviedb.org'), []);
  const again = await catalogListRoute(get('/api/v2/discover'), {});
  assert.equal(again.headers.get('x-yify-source'), 'memory');
  assert.equal(calls.urls.length, 1);
});

test('each v1 browse filter maps to its YTS list parameter', async () => {
  const calls = upstream((request, url) => emptyList(url));
  const cases: [string, string][] = [
    ['genre=action', 'page=1&limit=50&genre=action&sort_by=date_added&order_by=desc'],
    ['genre=sci-fi', 'page=1&limit=50&genre=sci-fi&sort_by=date_added&order_by=desc'],
    ['quality=2160p', 'page=1&limit=50&quality=2160p&sort_by=date_added&order_by=desc'],
    ['quality=3D', 'page=1&limit=50&quality=3D&sort_by=date_added&order_by=desc'],
    ['rating=7', 'page=1&limit=50&minimum_rating=7&sort_by=date_added&order_by=desc'],
    ['rating=0', 'page=1&limit=50&sort_by=date_added&order_by=desc'],
    ['sort=like_count', 'page=1&limit=50&sort_by=like_count&order_by=desc'],
    ['sort=download_count', 'page=1&limit=50&sort_by=download_count&order_by=desc'],
    ['sort=seeds&order=asc', 'page=1&limit=50&sort_by=seeds&order_by=asc'],
    ['order=asc', 'page=1&limit=50&sort_by=date_added&order_by=asc'],
    ['page=3', 'page=3&limit=50&sort_by=date_added&order_by=desc'],
    ['genre=action&quality=1080p&rating=7&sort=seeds&order=asc&page=2', 'page=2&limit=50&quality=1080p&minimum_rating=7&genre=action&sort_by=seeds&order_by=asc'],
  ];
  for (const [query, expected] of cases) {
    const before = calls.paths(YTS).length;
    const response = await catalogListRoute(get(`/api/v2/discover?${query}`), {});
    assert.equal(response.status, 200, query);
    assert.deepEqual(calls.paths(YTS).slice(before).map(ytsQuery), [expected], query);
  }
  const combined = await readJson(await catalogListRoute(get('/api/v2/discover?genre=action&quality=1080p&rating=7&sort=seeds&order=asc&page=2'), {})) as unknown as Page;
  assert.deepEqual(combined, LISTS['page=2&limit=50&quality=1080p&minimum_rating=7&genre=action&sort_by=seeds&order_by=asc']);
});

test('the browse list rejects TMDB-era and malformed parameters before any upstream request', async () => {
  const calls = upstream();
  for (const query of ['type=movie', 'region=IN', 'genres=28', 'providers=8', 'year_from=2000', 'language=en', 'monetization=flatrate',
    'genre=anime', 'genre=Action', 'quality=4k', 'rating=7.5', 'rating=10', 'sort=popularity', 'order=up', 'page=0', 'q=matrix']) {
    const response = await catalogListRoute(get(`/api/v2/discover?${query}`), {});
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=60, s-maxage=3600', query);
  }
  assert.equal(calls.urls.length, 0);
});

test('movie search sends the text or IMDb code to YTS as query_term with the same filters', async () => {
  const calls = upstream((request, url) => emptyList(url));
  const response = await searchRoute(get('/api/v2/search?q=%20%20matrix%20%20'), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.search);
  const body = await readJson(response) as unknown as Page & {q: string};
  assert.deepEqual(body, SEARCH['page=1&limit=50&query_term=matrix&sort_by=date_added&order_by=desc']);
  assert.equal(body.q, 'matrix');
  assert.deepEqual(body.results.map((item) => item.title), ['Matrix: Generation', 'The Matrix Resurrections', 'The Living Matrix', 'A Glitch in the Matrix']);
  const imdb = await readJson(await searchRoute(get('/api/v2/search?q=tt10838180'), {})) as unknown as Page;
  assert.deepEqual(imdb.results.map((item) => item.key), ['movie:38698']);
  const filtered = await searchRoute(get('/api/v2/search?q=dune&genre=sci-fi&quality=2160p&rating=8&sort=year&order=asc'), {});
  assert.equal(filtered.status, 200);
  assert.deepEqual(calls.paths(YTS).map(ytsQuery), [
    'page=1&limit=50&query_term=matrix&sort_by=date_added&order_by=desc',
    'page=1&limit=50&query_term=tt10838180&sort_by=date_added&order_by=desc',
    'page=1&limit=50&query_term=dune&quality=2160p&minimum_rating=8&genre=sci-fi&sort_by=year&order_by=asc',
  ]);
  assert.deepEqual(calls.paths('api.themoviedb.org'), []);
  for (const query of ['', '?q=', '?q=%20%20', '?q=dune&type=movie', '?q=dune&type=person', '?q=dune&page=0', '?q=dune&region=IN']) {
    assert.equal((await searchRoute(get(`/api/v2/search${query}`), {})).status, 400, query);
  }
  assert.equal(calls.paths(YTS).length, 3);
});

test('a search with no matches answers an empty page', async () => {
  upstream();
  const body = await readJson(await searchRoute(get('/api/v2/search?q=zxqvbnmlkjhg'), {})) as unknown as Page;
  assert.deepEqual(body, SEARCH['page=1&limit=50&query_term=zxqvbnmlkjhg&sort_by=date_added&order_by=desc']);
  assert.equal(body.totalResults, 0);
  assert.deepEqual(body.results, []);
});

test('the shows list is page N of the EZTV feed grouped by show, keyed by IMDb number', async () => {
  const calls = upstream();
  const response = await showsRoute(get('/api/v2/shows'), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.list);
  const body = await readJson(response) as unknown as {page: number; hasMore: boolean; results: Summary[]};
  assert.deepEqual(body, SHOWS['1']);
  assert.ok(body.results.every((item) => item.type === 'tv' && /^tv:\d+$/.test(item.key)));
  assert.deepEqual(calls.paths('api.themoviedb.org'), []);
  assert.ok(calls.paths('eztvx.to').length > 0);
  assert.deepEqual(await readJson(await showsRoute(get('/api/v2/shows?page=2'), {})), SHOWS['2']);
  for (const query of ['?page=0', '?type=tv', '?region=IN', '?q=lantern']) {
    assert.equal((await showsRoute(get(`/api/v2/shows${query}`), {})).status, 400, query);
  }
});

test('fixture mode answers the browse list, search and shows from the committed fixtures without the network', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  const list = await catalogListRoute(get('/api/v2/discover?sort=like_count'), {});
  assert.equal(list.headers.get('x-yify-source'), 'fixture');
  assert.deepEqual(await readJson(list), LISTS['page=1&limit=50&sort_by=like_count&order_by=desc']);
  assert.deepEqual(await readJson(await searchRoute(get('/api/v2/search?q=matrix'), {})), SEARCH['page=1&limit=50&query_term=matrix&sort_by=date_added&order_by=desc']);
  assert.deepEqual(await readJson(await showsRoute(get('/api/v2/shows'), {})), SHOWS['1']);
  assert.equal(calls.urls.length, 0);
});

test('regions list ISO codes with English names sorted by name', async () => {
  upstream();
  const response = await regionsRoute(get('/api/v2/regions'), {});
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.reference);
  const {regions} = await readJson(response) as {regions: {code: string; name: string}[]};
  assert.ok(regions.length > 100);
  assert.ok(regions.every((region) => /^[A-Z]{2}$/.test(region.code) && region.name.length > 0));
  assert.deepEqual(regions.find((region) => region.code === 'IN'), {code: 'IN', name: 'India'});
  assert.deepEqual(regions.map((region) => region.name), [...regions.map((region) => region.name)].sort((a, b) => a.localeCompare(b)));
});

test('providers merge both lists for the region with regional priority and types', async () => {
  const calls = upstream();
  const movies = await tmdbFixture('/watch/providers/movie?language=en-US&watch_region=IN');
  const response = await providersRoute(get('/api/v2/providers?region=IN'), {});
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.reference);
  const body = await readJson(response) as {region: string; providers: {id: number; name: string; priority: number; types: string[]}[]};
  assert.equal(body.region, 'IN');
  assert.ok(body.providers.length > 0 && body.providers.length <= 300);
  assert.equal(new Set(body.providers.map((provider) => provider.id)).size, body.providers.length);
  const sorted = [...body.providers].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  assert.deepEqual(body.providers.map((provider) => provider.id), sorted.map((provider) => provider.id));
  const netflix = movies.results.find((provider: {provider_id: number}) => provider.provider_id === 8);
  const projected = body.providers.find((provider) => provider.id === 8);
  assert.equal(projected?.priority, netflix.display_priorities.IN ?? netflix.display_priority);
  assert.ok(projected?.types.includes('movie'));
  assert.deepEqual(calls.paths('api.themoviedb.org').sort(), ['/watch/providers/movie?language=en-US&watch_region=IN', '/watch/providers/tv?language=en-US&watch_region=IN']);
  assert.equal((await providersRoute(get('/api/v2/providers'), {})).status, 400);
});
