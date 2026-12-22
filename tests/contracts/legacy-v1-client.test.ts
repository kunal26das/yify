import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {handleCatalogRequest} from '@/server/catalog/routes/catalog';
import type {FetchStub} from '@/server/testing/fetchStub';
import {stubFetch} from '@/server/testing/fetchStub';
import {checkLegacyContract, parseOrigin} from '../../scripts/check-legacy-contract.mjs';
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

function route(request: Request): Promise<Response> {
  client += 1;
  const headers = new Headers(request.headers);
  headers.set('X-Real-IP', `203.0.113.${(client % 250) + 1}`);
  return handleCatalogRequest(new Request(request, {headers}), new URL(request.url).pathname.split('/').at(-1) ?? '');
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

function inProcess(rewrite?: (endpoint: string, body: unknown) => unknown) {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const endpoint = new URL(request.url).pathname.split('/').at(-1) ?? '';
    const response = await route(request);
    if (rewrite === undefined || response.status !== 200) return response;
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
  assert.equal(passing.length, RECORDED_OPERATIONS.length * 2 + 4);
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
