import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, tmdbFixtures, stubUpstreams} from '@/server/testing/upstreams';
import {discoverRoute} from './discover';
import {genresRoute} from './genres';
import {providersRoute} from './providers';
import {regionsRoute} from './regions';
import {searchRoute} from './search';

interface Summary {
  key: string;
  type: string;
}

type Result = {kind: 'title'; title: Summary} | {kind: 'person'; person: {key: string; knownFor: Summary[]}};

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

async function fixture(path: string): Promise<Record<string, any>> {
  return await (await tmdbFixtures(new Request(`https://api.themoviedb.org/3${path}&api_key=x`))).json() as Record<string, any>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
}

test('discover answers the recorded default page for movies and TV', async () => {
  const calls = upstream();
  for (const type of ['movie', 'tv']) {
    const response = await discoverRoute(get(`/api/v2/discover?type=${type}`), {});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.list);
    const body = await readJson(response) as {v: number; page: number; totalPages: number; results: Summary[]};
    assert.equal(body.v, 2);
    assert.equal(body.page, 1);
    assert.ok(body.totalPages <= 500);
    assert.equal(body.results.length, 20);
    assert.ok(body.results.every((item) => item.type === type && item.key.startsWith(`${type}:`)));
  }
  assert.deepEqual(calls.paths('api.themoviedb.org'), [
    '/discover/movie?include_adult=false&language=en-US&page=1&sort_by=popularity.desc',
    '/discover/tv?include_adult=false&language=en-US&page=1&sort_by=popularity.desc',
  ]);
});

test('discover maps every v2 parameter to the TMDB query and caps total pages at 500', async () => {
  const page = await fixture('/discover/movie?include_adult=false&language=en-US&page=1&sort_by=popularity.desc');
  const adult = {...page.results[0], id: 1, adult: true};
  const calls = upstream((request, url) => url.pathname.startsWith('/3/discover/') ? json({...page, results: [adult, ...page.results], total_pages: 41_000}) : null);
  const cases: [string, string][] = [
    ['type=movie&genres=28,12&providers=8,119&region=IN&sort=rating&year_from=1990&year_to=1999&rating_min=7&lang=hi&page=2',
      '/discover/movie?include_adult=false&language=en-US&page=2&primary_release_date.gte=1990-01-01&primary_release_date.lte=1999-12-31&sort_by=vote_average.desc&vote_average.gte=7&vote_count.gte=200&watch_region=IN&with_genres=28%7C12&with_original_language=hi&with_watch_monetization_types=flatrate%7Cfree%7Cads&with_watch_providers=8%7C119'],
    ['type=tv&sort=release&monetization=stream,free&region=US',
      '/discover/tv?first_air_date.lte=2026-12-15&include_adult=false&language=en-US&page=1&sort_by=first_air_date.desc&watch_region=US&with_watch_monetization_types=flatrate%7Cfree'],
    ['type=movie&sort=release&year_to=2030',
      '/discover/movie?include_adult=false&language=en-US&page=1&primary_release_date.lte=2026-12-15&sort_by=primary_release_date.desc'],
    ['type=tv&sort=title&rating_min=6.5',
      '/discover/tv?include_adult=false&language=en-US&page=1&sort_by=name.asc&vote_average.gte=6.5&vote_count.gte=50'],
  ];
  for (const [query, expected] of cases) {
    const response = await discoverRoute(get(`/api/v2/discover?${query}`), {});
    assert.equal(response.status, 200, query);
    const body = await readJson(response) as {totalPages: number; results: Summary[]};
    assert.equal(body.totalPages, 500);
    assert.ok(!body.results.some((item) => item.key.endsWith(':1')));
    assert.ok(body.results.length <= 20);
    assert.equal(calls.paths('api.themoviedb.org').at(-1), expected, query);
  }
  for (const query of ['type=movie&providers=8', 'type=movie&monetization=stream', 'genres=28', 'type=movie&sort=newest', 'type=movie&page=501']) {
    assert.equal((await discoverRoute(get(`/api/v2/discover?${query}`), {})).status, 400, query);
  }
  assert.equal(calls.paths('api.themoviedb.org').length, cases.length);
});

test('multi search keeps titles and people, people with at most three known-for titles', async () => {
  const calls = upstream();
  const response = await searchRoute(get('/api/v2/search?q=%20%20dune%20%20&type=all'), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.search);
  const body = await readJson(response) as {v: number; q: string; type: string; results: Result[]};
  assert.equal(body.q, 'dune');
  assert.equal(body.type, 'all');
  assert.ok(body.results.length > 0 && body.results.length <= 20);
  assert.ok(body.results.some((result) => result.kind === 'title' && result.title.key === 'movie:438631'));
  for (const result of body.results) {
    if (result.kind === 'person') assert.ok(result.person.knownFor.length <= 3);
  }
  assert.deepEqual(calls.paths('api.themoviedb.org'), ['/search/multi?include_adult=false&language=en-US&page=1&query=dune']);
});

test('typed searches call their TMDB endpoint and return one kind', async () => {
  const calls = upstream();
  const kinds: Record<string, string> = {movie: 'title', tv: 'title', person: 'person'};
  for (const [type, q] of [['movie', 'dune'], ['tv', 'dune'], ['person', 'keanu']]) {
    const body = await readJson(await searchRoute(get(`/api/v2/search?q=${q}&type=${type}`), {})) as {results: Result[]};
    assert.ok(body.results.length > 0, type);
    assert.ok(body.results.every((result) => result.kind === kinds[type]), type);
    if (type !== 'person') assert.ok(body.results.every((result) => result.kind === 'title' && result.title.type === type));
  }
  const person = await readJson(await searchRoute(get('/api/v2/search?q=keanu&type=person'), {})) as {results: Result[]};
  const first = person.results[0];
  assert.ok(first.kind === 'person' && first.person.key === 'person:6384' && first.person.knownFor.length <= 3);
  assert.deepEqual(calls.paths('api.themoviedb.org'), [
    '/search/movie?include_adult=false&language=en-US&page=1&query=dune',
    '/search/tv?include_adult=false&language=en-US&page=1&query=dune',
    '/search/person?include_adult=false&language=en-US&page=1&query=keanu',
  ]);
  for (const query of ['', '?q=', '?q=%20%20', '?q=dune&type=anime', '?q=dune&page=0']) {
    assert.equal((await searchRoute(get(`/api/v2/search${query}`), {})).status, 400, query);
  }
});

test('genres merge the movie and TV lists by id with their types, sorted by name', async () => {
  const calls = upstream();
  const response = await genresRoute(get('/api/v2/genres'), {});
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.reference);
  const {genres} = await readJson(response) as {genres: {id: number; name: string; types: string[]}[]};
  assert.deepEqual(genres.map((genre) => genre.name), [...genres.map((genre) => genre.name)].sort((a, b) => a.localeCompare(b)));
  assert.deepEqual(genres.find((genre) => genre.id === 18)?.types, ['movie', 'tv']);
  assert.deepEqual(genres.find((genre) => genre.id === 28)?.types, ['movie']);
  assert.deepEqual(genres.find((genre) => genre.id === 10759)?.types, ['tv']);
  assert.equal(new Set(genres.map((genre) => genre.id)).size, genres.length);
  assert.deepEqual(calls.paths('api.themoviedb.org').sort(), ['/genre/movie/list?language=en', '/genre/tv/list?language=en']);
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
  const movies = await fixture('/watch/providers/movie?language=en-US&watch_region=IN');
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
