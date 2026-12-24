import assert from 'node:assert/strict';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  decodeAvailabilityResponse,
  decodeCatalogHomeResponse,
  decodeCatalogListResponse,
  decodeCatalogSearchResponse,
  decodeFindBatchResponse,
  decodeFindResponse,
  decodeGeoResponse,
  decodeHealthResponse,
  decodeMovieFactsResponse,
  decodeMovieReleasesResponse,
  decodeMovieTitleResponse,
  decodeProvidersResponse,
  decodeRegionsResponse,
  decodeShowResponse,
  decodeShowSeasonResponse,
  decodeShowsResponse,
} from '@/core/api/decode';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {RouteCase, RouteResponse} from '@/server/testing/routeCases';
import {caseRequest, ROUTE_CASES} from '@/server/testing/routeCases';
import type {Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';
import {TMDB_PUBLIC_KEY} from '@/server/tmdb/key';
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
const UNREACHABLE_BY_ROUTES = new Set([
  '/find/tt2224026?external_source=imdb_id&language=en-US',
  '/find/tt4154756?external_source=imdb_id&language=en-US',
  '/movie/299536/watch/providers?language=en-US',
  '/movie/603/watch/providers?language=en-US',
]);
const UNRECORDED_BY_DESIGN = new Set([
  '/find/tt10838180?external_source=imdb_id&language=en-US',
  ...['tt9100001', 'tt9100002', 'tt9100003', 'tt9100004', 'tt9100005', 'tt9100006'].map((imdbId) => `/find/${imdbId}?external_source=imdb_id&language=en-US`),
]);

const DECODERS: Readonly<Record<RouteResponse, (body: unknown) => unknown>> = {
  'home': decodeCatalogHomeResponse,
  'list': decodeCatalogListResponse,
  'search': decodeCatalogSearchResponse,
  'title': decodeMovieTitleResponse,
  'releases': decodeMovieReleasesResponse,
  'show': decodeShowResponse,
  'season': decodeShowSeasonResponse,
  'shows': decodeShowsResponse,
  'regions': decodeRegionsResponse,
  'providers': decodeProvidersResponse,
  'availability': decodeAvailabilityResponse,
  'find': decodeFindResponse,
  'findBatch': decodeFindBatchResponse,
  'facts': decodeMovieFactsResponse,
  'geo': decodeGeoResponse,
  'health': decodeHealthResponse,
};

const POLICIES: Readonly<Record<RouteResponse, string>> = {
  'home': CACHE_POLICIES.list,
  'list': CACHE_POLICIES.list,
  'search': CACHE_POLICIES.search,
  'title': CACHE_POLICIES.detail,
  'releases': CACHE_POLICIES.detail,
  'show': CACHE_POLICIES.detail,
  'season': CACHE_POLICIES.detail,
  'shows': CACHE_POLICIES.list,
  'regions': CACHE_POLICIES.reference,
  'providers': CACHE_POLICIES.reference,
  'availability': CACHE_POLICIES.availability,
  'find': CACHE_POLICIES.mapping,
  'findBatch': CACHE_POLICIES.mapping,
  'facts': CACHE_POLICIES.detail,
  'geo': CACHE_POLICIES.private,
  'health': CACHE_POLICIES.private,
};

type Handler = (request: Request, params: Record<string, string>) => Response | Promise<Response>;

const seen: string[] = [];
let upstreams: Upstreams;

before(() => {
  upstreams = stubUpstreams();
});

after(() => {
  upstreams.restore();
});

async function call(routeCase: RouteCase): Promise<Response> {
  const module = await import(pathToFileURL(join(ROOT, 'app/api/v2', routeCase.adapter)).href) as Record<string, Handler>;
  return module[routeCase.method](caseRequest(ORIGIN, routeCase), {...routeCase.params});
}

test('the TMDB fixture server answers recorded keys in any order, 401 without a credential and the TMDB 404 body otherwise', async () => {
  upstreams.restore();
  const server = await startFixtureServer({port: 0});
  try {
    const regions = await fetch(`${server.baseUrl}/watch/providers/regions?api_key=x&language=en-US`);
    assert.equal(regions.status, 200);
    assert.ok(Array.isArray((await regions.json() as {results: unknown[]}).results));
    const bearer = await fetch(`${server.baseUrl}/find/tt0133093?language=en-US&external_source=imdb_id`, {headers: {Authorization: 'Bearer token'}});
    assert.equal(bearer.status, 200);
    const head = await fetch(`${server.baseUrl}/tv/1399/watch/providers?language=en-US&api_key=x`, {method: 'HEAD'});
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    const anonymous = await fetch(`${server.baseUrl}/watch/providers/regions?language=en-US`);
    assert.equal(anonymous.status, 401);
    assert.deepEqual(await anonymous.json(), UNAUTHORIZED_BODY);
    const unknown = await fetch(`${server.baseUrl}/find/tt10838180?external_source=imdb_id&language=en-US&api_key=x`);
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), NOT_FOUND_BODY);
    assert.equal(fixtureKey(`${server.baseUrl}/watch/providers/movie?watch_region=US&language=en-US&api_key=x`, '2026-12-22'),
      '/watch/providers/movie?language=en-US&watch_region=US');
  } finally {
    await server.close();
    upstreams = stubUpstreams();
  }
});

test('every v2 route answers from the recorded catalog and TMDB responses and decodes on the client without losing anything', async () => {
  for (const routeCase of ROUTE_CASES) {
    const response = await call(routeCase);
    const body: unknown = await response.json();
    assert.equal(response.status, 200, `${routeCase.name}: ${JSON.stringify(body)}`);
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8', routeCase.name);
    assert.equal(response.headers.get('cache-control'), POLICIES[routeCase.response], routeCase.name);
    assert.notEqual(response.headers.get('x-yify-source'), 'fixture', routeCase.name);
    assert.deepStrictEqual(DECODERS[routeCase.response](body), body, `${routeCase.name} lost data while decoding`);
  }
  seen.push(...upstreams.urls);
});

test('the decoded responses carry the recorded data the client screens need', async () => {
  const bodies = new Map<string, any>();
  for (const routeCase of ROUTE_CASES) bodies.set(routeCase.name, await (await call(routeCase)).json());
  const home = bodies.get('home');
  assert.equal(home.hero.length, 4);
  assert.deepEqual(home.rails.map((rail: {id: string}) => rail.id), ['just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved']);
  assert.equal(bodies.get('browse default').results.length, 6);
  assert.equal(bodies.get('browse filtered').page, 2);
  assert.ok(bodies.get('search text').results.some((item: {key: string}) => item.key === 'movie:38698'));
  assert.deepEqual(bodies.get('search imdb').results.map((item: {key: string}) => item.key), ['movie:38698']);
  assert.equal(bodies.get('title movie 38698').title.key, 'movie:38698');
  assert.equal(bodies.get('title movie 38698').title.slug, 'the-matrix-resurrections');
  assert.ok(bodies.get('releases movie 38698').releases.length > 0);
  assert.deepEqual(bodies.get('title tv 910001').show.seasons.map((season: {season: number}) => season.season), [2, 1, 0]);
  assert.equal(bodies.get('season 2').episodes.length, 2);
  assert.equal(bodies.get('season 0').episodes.length, 1);
  assert.ok(bodies.get('shows').results.some((item: {key: string}) => item.key === 'tv:910001'));
  assert.equal(bodies.get('find movie').artwork.type, 'movie');
  assert.equal(bodies.get('find tv').artwork.type, 'tv');
  assert.deepEqual(bodies.get('find batch'), {v: 2, items: {tt0133093: bodies.get('find movie').artwork, tt0944947: bodies.get('find tv').artwork}, failed: []});
  const matrix = bodies.get('title movie 38698').title;
  assert.deepEqual(bodies.get('facts').items['38698'], {runtimeMinutes: matrix.runtimeMinutes, genres: matrix.genres.map((genre: {name: string}) => genre.name)});
  assert.ok(bodies.get('facts').items['23'].runtimeMinutes > 0);
  assert.deepEqual(bodies.get('facts').failed, []);
  for (const region of ['US', 'IN']) {
    const availability = bodies.get(`availability ${region}`);
    assert.deepEqual(availability.failed, []);
    assert.equal(availability.items['movie:38698'], null);
    assert.equal(availability.items['tv:944947'].region, region);
  }
  assert.deepEqual(bodies.get('health'), {v: 2, ok: true, upstream: 'ok'});
  assert.deepEqual(bodies.get('geo'), {v: 2, country: 'IN'});
});

test('the routes reach every recorded TMDB response except the ones only the unit tests and the fixture generator use', () => {
  const {entries} = loadFixtureIndex();
  const today = utcToday();
  const tmdb = seen.filter((url) => new URL(url).hostname === 'api.themoviedb.org');
  assert.ok(tmdb.length > 0);
  assert.ok(tmdb.every((url) => new URL(url).searchParams.get('api_key') === TMDB_PUBLIC_KEY));
  const used = new Set(tmdb.map((url) => fixtureKey(url, today)));
  assert.deepEqual([...entries.keys()].filter((key) => !used.has(key)).sort(), [...UNREACHABLE_BY_ROUTES].sort());
  assert.deepEqual([...used].filter((key) => !entries.has(key)).sort(), [...UNRECORDED_BY_DESIGN].sort());
  assert.deepEqual([...new Set(tmdb.map((url) => new URL(url).pathname.replace(/^\/3\//, '/').replace(/\/(?:tt)?\d+/g, '/:id')))].sort(),
    ['/find/:id', '/tv/:id/watch/providers', '/watch/providers/movie', '/watch/providers/regions', '/watch/providers/tv']);
});
