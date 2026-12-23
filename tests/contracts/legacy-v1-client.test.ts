import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {handleAvailabilityAccessRequest} from '@/server/catalog/routes/availabilityAlerts';
import {handleCatalogRequest} from '@/server/catalog/routes/catalog';
import {handleNativeSubscriberCatalogRequest} from '@/server/catalog/routes/nativeSubscriberCatalog';
import {handleSubscriberCatalogRequest} from '@/server/catalog/routes/subscriberCatalog';
import type {FetchStub} from '@/server/testing/fetchStub';
import {stubFetch} from '@/server/testing/fetchStub';
import {checkLegacyContract, parseOrigin, PREFLIGHT_ORIGIN, PRIVATE_ROUTE_CHECKS} from '../../scripts/check-legacy-contract.mjs';
import {MISSING_MOVIE_ID, operationUrl, RECORDED_OPERATIONS} from './v1/operations';
import type {CatalogEndpoint, ListMoviesResult, ListShowsResult, MovieDetails, ParentalGuide, ShowEpisode} from './v1/webCatalogParsers';
import {parseCatalogResponse} from './v1/webCatalogParsers';

const ORIGIN = 'https://yify.expo.app';
const CATALOG = `${ORIGIN}/api/catalog`;
const TORRENT_KEYS = ['audioChannels', 'bitDepth', 'peers', 'quality', 'seeds', 'size', 'sizeBytes', 'type', 'uploadedAt', 'videoCodec'];

let network: FetchStub;
let client = 0;

beforeEach(() => {
  process.env.YIFY_API_FIXTURES = '1';
  network = stubFetch((request) => {
    throw new TypeError(`fixture mode reached the network: ${request.url}`);
  });
});

afterEach(() => {
  network.restore();
  delete process.env.YIFY_API_FIXTURES;
});

const HANDLERS: readonly [string, (request: Request, operation: string) => Promise<Response>][] = [
  ['/api/catalog/', handleCatalogRequest],
  ['/api/subscriber-catalog/', handleSubscriberCatalogRequest],
  ['/api/native-subscriber-catalog/', handleNativeSubscriberCatalogRequest],
  ['/api/availability-alerts/status', (request) => handleAvailabilityAccessRequest(request)],
];

function route(request: Request): Promise<Response> {
  client += 1;
  const headers = new Headers(request.headers);
  headers.set('X-Real-IP', `203.0.113.${(client % 250) + 1}`);
  const {pathname} = new URL(request.url);
  const handler = HANDLERS.find(([prefix]) => pathname.startsWith(prefix))?.[1];
  if (handler === undefined) throw new Error(`no route for ${pathname}`);
  return handler(new Request(request, {headers}), pathname.split('/').at(-1) ?? '');
}

async function call(endpoint: CatalogEndpoint, query: Record<string, string>, version: string | null = '2'): Promise<{response: Response; body: unknown}> {
  const response = await route(new Request(operationUrl(CATALOG, {endpoint, query}, version), {headers: {'Accept': 'application/json'}}));
  return {response, body: await response.json()};
}

test('every recorded operation answers a body the 1.x web catalog client accepts, with the v1 headers', async () => {
  for (const version of ['2', null]) {
    for (const {endpoint, query} of RECORDED_OPERATIONS) {
      const label = `${endpoint} ${JSON.stringify(query)} v=${version}`;
      const {response, body} = await call(endpoint, query, version);
      assert.equal(response.status, 200, label);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', label);
      assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8', label);
      assert.equal(response.headers.get('cache-control'), query.query ? 'no-store' : 'public, max-age=60, s-maxage=300', label);
      assert.doesNotThrow(() => parseCatalogResponse(endpoint, body), label);
    }
  }
  assert.deepEqual(network.urls, []);
});

test('v=2 movie details carry the projected torrents and v absent carries none, with no link field either way', async () => {
  const {body} = await call('movie', {id: '38698'});
  const details = parseCatalogResponse('movie', body) as MovieDetails;
  assert.equal(details.title, 'The Matrix Resurrections');
  assert.equal(details.imdbCode, 'tt10838180');
  assert.ok(details.torrents.length > 0);
  for (const torrent of (body as {torrents: Record<string, unknown>[]}).torrents) assert.deepEqual(Object.keys(torrent).sort(), TORRENT_KEYS);
  assert.doesNotMatch(JSON.stringify(body), /"(?:url|hash|magnetUrl)":|example\.invalid|0{40}/);
  const legacy = (await call('movie', {id: '38698'}, null)).body as Record<string, unknown>;
  assert.equal(Object.hasOwn(legacy, 'torrents'), false);
  assert.equal(Object.hasOwn(legacy, 'downloadCount'), false);
  assert.equal(legacy.title, 'The Matrix Resurrections');
});

test('a removed movie answers the 404 the 1.x client maps to its not-found state', async () => {
  const {response, body} = await call('movie', {id: MISSING_MOVIE_ID});
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(body, {error: 'This movie is no longer available in the catalog.'});
  assert.deepEqual((await call('suggestions', {id: MISSING_MOVIE_ID})).body, []);
  assert.deepEqual(parseCatalogResponse('movies', (await call('movies', {limit: '4', query: 'zxqvbnmlkjhg'})).body), {movies: [], pageNumber: 1, movieCount: 0, hasMore: false});
});

test('movie lists keep the upstream pagination and filters', async () => {
  const list = parseCatalogResponse('movies', (await call('movies', {limit: '4'})).body) as ListMoviesResult;
  assert.equal(list.pageNumber, 1);
  assert.equal(list.movies.length, 4);
  assert.equal(list.hasMore, true);
  const matches = parseCatalogResponse('movies', (await call('movies', {limit: '4', query: 'matrix'})).body) as ListMoviesResult;
  assert.ok(matches.movies.some((movie) => movie.id === 38698));
  const guides = parseCatalogResponse('parental-guides', (await call('parental-guides', {id: '38698'})).body) as ParentalGuide[];
  assert.ok(guides.length > 0);
});

test('shows and episodes carry the EZTV listing, with swarm counts only at v=2', async () => {
  const shows = parseCatalogResponse('shows', (await call('shows', {limit: '10'})).body) as ListShowsResult;
  assert.ok(shows.shows.length > 0);
  assert.ok(shows.shows.some((show) => show.imdbCode === 'tt9100001'));
  const episodes = parseCatalogResponse('episodes', (await call('episodes', {imdbId: 'tt9100001'})).body) as ShowEpisode[];
  assert.ok(episodes.length > 0);
  const raw = (await call('episodes', {imdbId: 'tt9100001'})).body as Record<string, unknown>[];
  assert.ok(raw.every((episode) => typeof episode.seeds === 'number' && typeof episode.peers === 'number' && typeof episode.sizeBytes === 'number'));
  const legacy = JSON.stringify((await call('episodes', {imdbId: 'tt9100001'}, null)).body);
  assert.doesNotMatch(legacy, /"(?:seeds|peers|sizeBytes)":/);
  assert.doesNotMatch(legacy + JSON.stringify(raw), /magnet|example\.invalid|0{40}/);
});

function inProcess(rewrite?: (endpoint: string, body: unknown) => unknown, tamper?: (request: Request, response: Response) => Response) {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const endpoint = new URL(request.url).pathname.split('/').at(-1) ?? '';
    const response = await route(request);
    if (tamper !== undefined) return tamper(request, response);
    if (rewrite === undefined || response.status !== 200 || !new URL(request.url).pathname.startsWith('/api/catalog/')) return response;
    return new Response(JSON.stringify(rewrite(endpoint, await response.json())), {status: 200, headers: response.headers});
  };
}

test('the HTTP contract check passes on the route and names every rule a regression breaks', async () => {
  assert.equal(parseOrigin(['--origin', 'https://yify--v2.expo.app']), 'https://yify--v2.expo.app');
  assert.equal(parseOrigin(['--origin', 'http://127.0.0.1:8861']), 'http://127.0.0.1:8861');
  for (const bad of [[], ['--origin', 'http://yify.expo.app'], ['--origin', 'https://yify.expo.app/api'], ['--origin', 'https://user:pass@yify.expo.app']]) {
    assert.throws(() => parseOrigin(bad), Error, JSON.stringify(bad));
  }
  const passing = await checkLegacyContract(ORIGIN, inProcess(), RECORDED_OPERATIONS);
  assert.equal(passing.length, RECORDED_OPERATIONS.length * 2 + 4 + PRIVATE_ROUTE_CHECKS.length);
  assert.deepEqual(passing.filter((result) => result.failures.length > 0), []);
  const broken = await checkLegacyContract(ORIGIN, inProcess((endpoint, body) => {
    if (endpoint === 'movie') return {...body as object, torrents: [], url: 'https://example.org'};
    if (endpoint === 'movies') return {...body as object, movies: 'none'};
    if (endpoint === 'shows') return {shows: [], pageNumber: 1, hasMore: false};
    if (endpoint === 'episodes') return (body as Record<string, unknown>[]).map(({seeds, ...rest}) => ({...rest, seeds: String(seeds)}));
    return body;
  }), RECORDED_OPERATIONS);
  const failures = broken.flatMap((result) => result.failures.map((failure) => `${new URL(result.url).pathname}${new URL(result.url).searchParams.has('v') ? ' v=2' : ''} ${failure}`));
  assert.ok(failures.includes('/api/catalog/movie v=2 v=2 movie details must carry their torrents'), failures.join('\n'));
  assert.ok(failures.includes('/api/catalog/movie v=2 the body carries a link or info-hash field'));
  assert.ok(failures.some((failure) => failure.startsWith('/api/catalog/movies v=2 the 1.x parser rejected the body')));
  assert.ok(failures.includes('/api/catalog/shows v=2 expected a non-empty shows list'));
  assert.ok(failures.includes('/api/catalog/episodes v=2 v=2 episodes must carry numeric seeds, peers and sizeBytes'));
  assert.ok(failures.includes('/api/catalog/episodes a body without v=2 must not carry torrent metadata'));
});

test('the private routes and preflights answer as v1 did, so installed apps and the Pages site keep working, and each regression is named', async () => {
  const requests: Request[] = [];
  const passing = await checkLegacyContract(ORIGIN, inProcess(undefined, (request, response) => {
    requests.push(request);
    return response;
  }), []);
  assert.equal(passing.length, 4 + PRIVATE_ROUTE_CHECKS.length);
  assert.deepEqual(passing.filter((result) => result.failures.length > 0), []);
  const preflights = requests.filter((request) => request.method === 'OPTIONS');
  assert.equal(preflights.length, PRIVATE_ROUTE_CHECKS.filter((check) => check.method === 'OPTIONS').length);
  assert.ok(preflights.every((request) => request.headers.get('origin') === PREFLIGHT_ORIGIN && request.headers.get('access-control-request-method') === 'GET'));
  assert.deepEqual(passing.slice(4).map((result) => `${result.method} ${new URL(result.url).pathname} ${result.status}`), [
    'GET /api/subscriber-catalog/movies 401',
    'GET /api/native-subscriber-catalog/access 401',
    'GET /api/native-subscriber-catalog/movies 400',
    'GET /api/availability-alerts/status 200',
    'OPTIONS /api/catalog/movies 204',
    'OPTIONS /api/catalog/movies 400',
    'OPTIONS /api/subscriber-catalog/movies 204',
    'OPTIONS /api/native-subscriber-catalog/anime 204',
    'OPTIONS /api/availability-alerts/status 204',
  ]);

  const hosted = await checkLegacyContract(ORIGIN, inProcess(undefined, (_request, response) => {
    const headers = new Headers(response.headers);
    if (headers.has('vary')) headers.set('vary', `${headers.get('vary')}, Accept-Encoding`);
    headers.delete('cdn-cache-control');
    if (response.status === 204) headers.delete('content-type');
    return new Response(response.body, {status: response.status, headers});
  }), []);
  assert.deepEqual(hosted.filter((result) => result.failures.length > 0), []);

  const broken = await checkLegacyContract(ORIGIN, inProcess(undefined, (request, response) => {
    const {pathname} = new URL(request.url);
    const headers = new Headers(response.headers);
    if (request.method === 'OPTIONS' && pathname === '/api/subscriber-catalog/movies') {
      headers.set('access-control-allow-headers', 'Accept, Content-Type');
      headers.delete('vary');
    }
    if (request.method === 'OPTIONS' && pathname === '/api/availability-alerts/status') return new Response('{}', {status: 200, headers});
    if (request.method === 'GET' && pathname === '/api/subscriber-catalog/movies') return new Response('[]', {status: 200, headers: {'content-type': 'application/json'}});
    if (request.method === 'GET' && pathname === '/api/availability-alerts/status') return new Response(JSON.stringify({enabled: true, titleLimit: 20}), {status: 200, headers});
    return new Response(response.body, {status: response.status, headers});
  }), []);
  const failures = broken.flatMap((result) => result.failures.map((failure) => `${result.method} ${new URL(result.url).pathname} ${failure}`));
  assert.ok(failures.includes('GET /api/subscriber-catalog/movies expected 401, got 200'), failures.join('\n'));
  assert.ok(failures.includes('GET /api/subscriber-catalog/movies expected cache-control: private, no-store, got none'));
  assert.ok(failures.includes('GET /api/subscriber-catalog/movies expected Vary to include Authorization, got none'));
  assert.ok(failures.includes('GET /api/availability-alerts/status expected {"enabled":false,"titleLimit":20}'));
  assert.ok(failures.includes('OPTIONS /api/subscriber-catalog/movies expected access-control-allow-headers: Accept, Content-Type, Authorization, got Accept, Content-Type'));
  assert.ok(failures.includes('OPTIONS /api/subscriber-catalog/movies expected Vary to include Authorization, got none'));
  assert.ok(failures.includes('OPTIONS /api/availability-alerts/status expected 204, got 200'));
  assert.ok(failures.includes('OPTIONS /api/availability-alerts/status expected an empty preflight body'));
});
