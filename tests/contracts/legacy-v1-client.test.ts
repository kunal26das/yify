import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {handleCatalogRequest} from '@/server/legacy/catalog/handler';
import {checkLegacyContract, parseOrigin} from '../../scripts/check-legacy-contract.mjs';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';
import {EMPTY_BODIES, FIXTURE_OPERATIONS, LEGACY_OPERATIONS, operationUrl} from './v1/operations';
import type {CatalogEndpoint, ListMoviesResult, MovieDetails, ParentalGuide} from './v1/webCatalogParsers';
import {parseCatalogResponse} from './v1/webCatalogParsers';

const CATALOG = 'https://yify.expo.app/api/catalog';


let logs: LogCapture;
let upstreams: Upstreams | null = null;

beforeEach(() => {
  logs = captureLogs();
  upstreams = stubUpstreams();
});

afterEach(() => {
  upstreams?.restore();
  upstreams = null;
  logs.restore();
});

async function call(endpoint: CatalogEndpoint, query: Record<string, string>, version: string | null = '2'): Promise<{response: Response; body: unknown}> {
  const response = await handleCatalogRequest(new Request(operationUrl(CATALOG, {endpoint, query}, version), {headers: {'Accept': 'application/json'}}), endpoint);
  return {response, body: await response.json()};
}

test('every legacy operation and fixture answers a body the 1.x web catalog client accepts', async () => {
  for (const version of ['2', null]) {
    for (const {endpoint, query} of [...LEGACY_OPERATIONS, ...FIXTURE_OPERATIONS]) {
      const {response, body} = await call(endpoint, query, version);
      assert.equal(response.status, 200, `${endpoint} ${JSON.stringify(query)} v=${version}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*');
      assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
      assert.doesNotThrow(() => parseCatalogResponse(endpoint, body), `${endpoint} ${JSON.stringify(query)} v=${version}`);
      if (endpoint in EMPTY_BODIES) assert.deepEqual(body, EMPTY_BODIES[endpoint]);
    }
  }
});

test('movie details carry torrents: [] for v=2, no download count, and keep the like count', async () => {
  const {body} = await call('movie', {id: '8462'});
  const details = parseCatalogResponse('movie', body) as MovieDetails;
  assert.deepEqual((body as {torrents: unknown}).torrents, []);
  assert.equal(Object.hasOwn(body as object, 'downloadCount'), false);
  assert.equal(details.likeCount, 4321);
  assert.equal(details.imdbCode, 'tt4154756');
  assert.equal(details.title, 'Avengers: Infinity War');
  assert.equal(details.cast.length, 2);
  assert.equal(details.screenshotUrls.length, 3);
  assert.ok(details.posterUrls.every((poster) => poster.startsWith('https://')));
  const legacy = (await call('movie', {id: '8462'}, null)).body as Record<string, unknown>;
  assert.equal(Object.hasOwn(legacy, 'torrents'), false);
  const home = parseCatalogResponse('movie', (await call('movie', {id: '5523'})).body) as MovieDetails;
  assert.equal(home.imdbCode, 'tt2224026');
  assert.deepEqual(home.torrents, []);
});

test('a removed movie answers the 404 the 1.x client maps to its not-found state', async () => {
  const {response, body} = await call('movie', {id: '404'});
  assert.equal(response.status, 404);
  assert.deepEqual(body, {error: 'This movie is no longer available in the catalog.'});
  assert.deepEqual(parseCatalogResponse('movies', (await call('movies', {query: 'nothing'})).body), {movies: [], pageNumber: 1, movieCount: 0, hasMore: false});
});

test('lists keep pagination, sanitize hostile text and images, and never leak swarm or link fields', async () => {
  const {body} = await call('movies', {page: '1'});
  const list = parseCatalogResponse('movies', body) as ListMoviesResult;
  assert.equal(list.pageNumber, 1);
  assert.equal(list.movieCount, 3);
  assert.equal(list.hasMore, false);
  assert.equal(list.movies.length, 3);
  const hostile = list.movies.find((movie) => movie.id === 9001);
  assert.ok(hostile !== undefined);
  assert.equal(hostile.title, 'Hidden Markup');
  assert.doesNotMatch(hostile.summary, /www\.|magnet|btih|\.torrent/i);
  assert.deepEqual(hostile.posterUrls, ['https://artwork.example.org/assets/images/movie/hidden-markup-2001/medium-cover.jpg']);
  assert.equal(hostile.backgroundImageUrl, undefined);
  assert.equal(hostile.ytTrailerCode, undefined);
  assert.deepEqual(hostile.genres, ['Drama']);
  const text = JSON.stringify(body);
  assert.doesNotMatch(text, /"(?:url|hash|torrents?|magnet_url|download_count|size_bytes|seeds|peers)"/);
  assert.doesNotMatch(text, /example\.invalid|0{40}/);
});

test('suggestions, parental guides, shows and episodes keep their v1 shapes', async () => {
  const suggestions = parseCatalogResponse('suggestions', (await call('suggestions', {id: '8462'})).body) as unknown[];
  assert.equal(suggestions.length, 2);
  assert.deepEqual((await call('suggestions', {id: '404'})).body, []);
  const guides = parseCatalogResponse('parental-guides', (await call('parental-guides', {id: '8462'})).body) as ParentalGuide[];
  assert.deepEqual(guides.map((guide) => guide.type), ['Violence', 'Profanity']);
  assert.deepEqual((await call('shows', {page: '1'})).body, {shows: [], pageNumber: 1, hasMore: false});
  assert.deepEqual((await call('episodes', {imdbId: 'tt0944947'})).body, []);
});

function inProcess(rewrite?: (endpoint: string, body: unknown) => unknown) {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const endpoint = new URL(request.url).pathname.split('/').at(-1) ?? '';
    const response = await handleCatalogRequest(request, endpoint);
    if (rewrite === undefined || response.status !== 200) return response;
    return new Response(JSON.stringify(rewrite(endpoint, await response.json())), {status: 200, headers: response.headers});
  };
}

test('the HTTP contract check passes on the handler and names every rule a regression breaks', async () => {
  assert.equal(parseOrigin(['--origin', 'https://yify--v2.expo.app']), 'https://yify--v2.expo.app');
  assert.equal(parseOrigin(['--origin', 'http://127.0.0.1:8861']), 'http://127.0.0.1:8861');
  for (const bad of [[], ['--origin', 'http://yify.expo.app'], ['--origin', 'https://yify.expo.app/api'], ['--origin', 'https://user:pass@yify.expo.app']]) {
    assert.throws(() => parseOrigin(bad), Error, JSON.stringify(bad));
  }
  const passing = await checkLegacyContract('https://yify.expo.app', inProcess());
  assert.equal(passing.length, LEGACY_OPERATIONS.length + 2);
  assert.deepEqual(passing.filter((result) => result.failures.length > 0), []);
  const broken = await checkLegacyContract('https://yify.expo.app', inProcess((endpoint, body) => {
    if (endpoint === 'movie') return {...body as object, torrents: [{quality: '1080p'}], downloadCount: 5};
    if (endpoint === 'movies') return {...body as object, url: 'https://example.org'};
    if (endpoint === 'shows') return {shows: [], pageNumber: 2, hasMore: false};
    return body;
  }));
  const failures = broken.flatMap((result) => result.failures.map((failure) => `${new URL(result.url).pathname} ${failure}`));
  assert.ok(failures.includes('/api/catalog/movie movie details must carry torrents: []'));
  assert.ok(failures.includes('/api/catalog/movie movie details must not carry downloadCount'));
  assert.ok(failures.some((failure) => failure.startsWith('/api/catalog/movies the 1.x parser rejected the body')));
  assert.ok(failures.some((failure) => failure.startsWith('/api/catalog/shows expected {"shows":[]')));
});
