import assert from 'node:assert/strict';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  decodeAvailabilityResponse,
  decodeDiscoverResponse,
  decodeFindResponse,
  decodeGenresResponse,
  decodeGeoResponse,
  decodeHealthResponse,
  decodeHomeResponse,
  decodeLegacyMovieResponse,
  decodePersonResponse,
  decodeProvidersResponse,
  decodeRegionsResponse,
  decodeResolveResponse,
  decodeSearchResponse,
  decodeSeasonResponse,
  decodeTitleResponse,
} from '@/core/api/decode';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import {resetServerState} from '@/server/testing/fetchStub';
import type {RouteCase, RouteResponse} from '@/server/testing/routeCases';
import {caseRequest, ROUTE_CASES} from '@/server/testing/routeCases';
import {TEST_CREDENTIAL} from '@/server/testing/upstreams';
import {
  fixtureKey,
  loadFixtureIndex,
  NOT_FOUND_BODY,
  startFixtureServer,
  UNAUTHORIZED_BODY,
  utcToday,
} from '../../scripts/dev/tmdb-fixture-server.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORIGIN = 'https://yify.expo.app';
const UNREACHABLE_BY_ROUTES = new Set(['/person/popular?language=en-US&page=1']);

const DECODERS: Readonly<Record<RouteResponse, (body: unknown) => unknown>> = {
  'home': decodeHomeResponse,
  'discover': decodeDiscoverResponse,
  'search': decodeSearchResponse,
  'title': decodeTitleResponse,
  'season': decodeSeasonResponse,
  'person': decodePersonResponse,
  'genres': decodeGenresResponse,
  'regions': decodeRegionsResponse,
  'providers': decodeProvidersResponse,
  'availability': decodeAvailabilityResponse,
  'find': decodeFindResponse,
  'legacy-movie': decodeLegacyMovieResponse,
  'resolve': decodeResolveResponse,
  'geo': decodeGeoResponse,
  'health': decodeHealthResponse,
};

const POLICIES: Readonly<Record<RouteResponse, string>> = {
  'home': CACHE_POLICIES.list,
  'discover': CACHE_POLICIES.list,
  'search': CACHE_POLICIES.search,
  'title': CACHE_POLICIES.detail,
  'season': CACHE_POLICIES.detail,
  'person': CACHE_POLICIES.person,
  'genres': CACHE_POLICIES.reference,
  'regions': CACHE_POLICIES.reference,
  'providers': CACHE_POLICIES.reference,
  'availability': CACHE_POLICIES.availability,
  'find': CACHE_POLICIES.mapping,
  'legacy-movie': CACHE_POLICIES.mapping,
  'resolve': CACHE_POLICIES.resolve,
  'geo': CACHE_POLICIES.private,
  'health': CACHE_POLICIES.private,
};

type Handler = (request: Request, params: Record<string, string>) => Response | Promise<Response>;

const realFetch = globalThis.fetch;
const seen: string[] = [];
let server: {origin: string; baseUrl: string; legacyBaseUrl: string; close: () => Promise<void>};

before(async () => {
  server = await startFixtureServer({port: 0});
  resetServerState();
  process.env.TMDB_API_BASE_URL = server.baseUrl;
  process.env.TMDB_API_KEY = TEST_CREDENTIAL;
  process.env.YIFY_LEGACY_API_BASE_URL = server.legacyBaseUrl;
  delete process.env.YIFY_API_FIXTURES;
  delete process.env.YIFY_LEGACY_CATALOG;
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    seen.push(request.url);
    return realFetch(request);
  };
});

after(async () => {
  globalThis.fetch = realFetch;
  for (const name of ['TMDB_API_BASE_URL', 'TMDB_API_KEY', 'YIFY_LEGACY_API_BASE_URL']) delete process.env[name];
  resetServerState();
  await server.close();
});

async function call(routeCase: RouteCase): Promise<Response> {
  const module = await import(pathToFileURL(join(ROOT, 'app/api/v2', routeCase.adapter)).href) as Record<string, Handler>;
  return module[routeCase.method](caseRequest(ORIGIN, routeCase), {...routeCase.params});
}

test('the fixture server answers recorded keys in any order, 401 without a credential and the TMDB 404 body otherwise', async () => {
  const configuration = await realFetch(`${server.baseUrl}/configuration?api_key=x&language=en-US`);
  assert.equal(configuration.status, 200);
  assert.ok(Array.isArray((await configuration.json() as {images: {poster_sizes: unknown[]}}).images.poster_sizes));
  const bearer = await realFetch(`${server.baseUrl}/genre/movie/list?language=en`, {headers: {Authorization: 'Bearer token'}});
  assert.equal(bearer.status, 200);
  const head = await realFetch(`${server.baseUrl}/genre/tv/list?language=en&api_key=x`, {method: 'HEAD'});
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const anonymous = await realFetch(`${server.baseUrl}/configuration?language=en-US`);
  assert.equal(anonymous.status, 401);
  assert.deepEqual(await anonymous.json(), UNAUTHORIZED_BODY);
  const unknown = await realFetch(`${server.baseUrl}/movie/1?language=en-US&api_key=x`);
  assert.equal(unknown.status, 404);
  assert.deepEqual(await unknown.json(), NOT_FOUND_BODY);
  assert.equal(fixtureKey(`${server.baseUrl}/discover/movie?watch_region=US&primary_release_date.lte=2026-12-15&api_key=x`, '2026-12-15'),
    '/discover/movie?primary_release_date.lte=TODAY&watch_region=US');
  const missing = await realFetch(`${server.legacyBaseUrl}/movie_details.json?movie_id=77`);
  assert.equal((await missing.json() as {data: {movie: {id: number}}}).data.movie.id, 0);
  const list = await realFetch(`${server.legacyBaseUrl}/list_movies.json?limit=1`);
  assert.equal((await list.json() as {status: string}).status, 'ok');
});

test('every v2 route answers from the recorded TMDB responses and decodes on the client without losing anything', async () => {
  for (const routeCase of ROUTE_CASES) {
    const response = await call(routeCase);
    const body: unknown = await response.json();
    assert.equal(response.status, 200, `${routeCase.name}: ${JSON.stringify(body)}`);
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8', routeCase.name);
    assert.equal(response.headers.get('cache-control'), POLICIES[routeCase.response], routeCase.name);
    assert.notEqual(response.headers.get('x-yify-source'), 'fixture', routeCase.name);
    assert.deepStrictEqual(DECODERS[routeCase.response](body), body, `${routeCase.name} lost data while decoding`);
  }
});

test('the decoded responses carry the recorded data the client screens need', async () => {
  const bodies = new Map<string, any>();
  for (const routeCase of ROUTE_CASES) bodies.set(routeCase.name, await (await call(routeCase)).json());
  const home = bodies.get('home US');
  assert.ok(home.hero.length >= 1);
  assert.ok(home.rails.length >= 5);
  assert.ok(home.rails.every((rail: {items: unknown[]}) => rail.items.length >= 8));
  assert.equal(bodies.get('title movie 603').title.key, 'movie:603');
  assert.equal(bodies.get('title movie 603').title.slug, 'the-matrix');
  assert.equal(bodies.get('title tv 1399').title.key, 'tv:1399');
  assert.equal(bodies.get('season').season.episodes.length, 10);
  assert.equal(bodies.get('person').person.key, 'person:6384');
  assert.equal(bodies.get('find movie').match.key, 'movie:603');
  assert.equal(bodies.get('find tv').match.key, 'tv:1399');
  assert.equal(bodies.get('legacy movie').match.key, 'movie:299536');
  const resolve = bodies.get('resolve');
  assert.deepEqual(Object.keys(resolve.imdb).sort(), ['tt0133093', 'tt0944947']);
  assert.equal(resolve.v1['8462'].key, 'movie:299536');
  assert.equal(resolve.v1['5523'].key, 'movie:228161');
  assert.equal(resolve.v1['7'], null);
  assert.deepEqual(resolve.failed, {imdb: [], v1: []});
  for (const region of ['US', 'IN']) assert.deepEqual(bodies.get(`availability ${region}`).failed, []);
  assert.deepEqual(bodies.get('health'), {v: 2, ok: true, upstream: 'ok', legacy: 'ok', tmdbKey: 'env'});
  assert.deepEqual(bodies.get('geo'), {v: 2, country: 'IN'});
});

test('the routes reach every recorded TMDB response except the sitemap-only popular people page', () => {
  const {entries} = loadFixtureIndex();
  const today = utcToday();
  const tmdb = new URL(server.baseUrl).pathname;
  const used = new Set(seen.filter((url) => new URL(url).pathname.startsWith(`${tmdb}/`)).map((url) => fixtureKey(url, today)));
  const unused = [...entries.keys()].filter((key) => !used.has(key));
  assert.deepEqual(unused, [...UNREACHABLE_BY_ROUTES]);
  assert.deepEqual([...used].filter((key) => !entries.has(key)), []);
});
