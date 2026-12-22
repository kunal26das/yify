import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import type {CatalogFilters} from '@/core/domain/catalog';
import {DEFAULT_CATALOG_FILTERS} from '@/core/domain/catalog';
import {
  catalogApiQuery,
  fetchAvailability,
  fetchCatalogList,
  fetchFind,
  fetchHome,
  fetchLegacyMovie,
  fetchMovie,
  fetchReleases,
  fetchSearch,
  fetchSeason,
  fetchShow,
  fetchShows,
  loadAvailability,
  normalizeSearchQuery,
  postResolve,
} from './endpoints';
import {ApiError} from './errors';

const originalFetch = globalThis.fetch;
let requests: {url: string; body: string | undefined}[] = [];

function serve(routes: Record<string, (body: string | undefined) => unknown>): void {
  requests = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : undefined;
    requests.push({url, body});
    const path = new URL(url).pathname.replace('/api/v2', '');
    const route = routes[path];
    return route ? Response.json(route(body)) : Response.json({error: {code: 'not_found', message: 'x'}}, {status: 404});
  }) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const FILTERS: CatalogFilters = {genre: 'action', quality: '2160p', minimumRating: 7, sort: 'like_count', order: 'asc'};

function movie(id: number) {
  return {key: `movie:${id}`, type: 'movie', id, slug: '', title: 'T', originalTitle: 'T', year: null, releaseDate: null, overview: '',
    posterPath: null, backdropPath: null, rating: null, voteCount: null, genres: [], originalLanguage: 'en'};
}

function page(results: unknown[]) {
  return {page: 1, totalPages: 1, totalResults: results.length, hasMore: false, results};
}

test('every v1 filter maps to its catalog parameter and defaults stay explicit', () => {
  assert.deepEqual(catalogApiQuery(FILTERS, 2), {genre: 'action', quality: '2160p', rating: 7, sort: 'like_count', order: 'asc', page: 2});
  assert.deepEqual(catalogApiQuery(DEFAULT_CATALOG_FILTERS, 1), {genre: undefined, quality: undefined, rating: undefined, sort: 'date_added', order: 'desc', page: 1});
});

test('list endpoints resolve the full response and send normalised search queries with the filters', async () => {
  serve({
    '/home': () => ({v: 2, generatedAt: '2026-12-22T12:00:00.000Z', hero: [], rails: []}),
    '/discover': () => ({v: 2, ...page([movie(1)])}),
    '/search': () => ({v: 2, q: 'dune part', ...page([])}),
    '/shows': () => ({v: 2, page: 2, hasMore: false, results: []}),
  });
  assert.deepEqual((await fetchHome()).rails, []);
  assert.equal((await fetchCatalogList(FILTERS, 1)).results.length, 1);
  assert.deepEqual(Object.fromEntries(new URL(requests[1].url).searchParams), {genre: 'action', order: 'asc', page: '1', quality: '2160p', rating: '7', sort: 'like_count'});
  assert.equal((await fetchSearch('  Dune   Part  ', DEFAULT_CATALOG_FILTERS, 1)).q, 'dune part');
  assert.equal(new URL(requests[2].url).searchParams.get('q'), 'dune part');
  assert.equal((await fetchShows(2)).page, 2);
  assert.equal(new URL(requests[3].url).searchParams.get('page'), '2');
  assert.equal(normalizeSearchQuery('  The   MATRIX '), 'the matrix');
});

test('detail endpoints build the documented paths and unwrap the payload', async () => {
  const details = {...movie(38698), posterLargePath: null, runtimeMinutes: null, certification: null, imdbId: null, downloadCount: null,
    trailer: null, screenshots: [], cast: [], recommendations: []};
  serve({
    '/title/movie/38698': () => ({v: 2, title: details}),
    '/title/movie/38698/releases': () => ({v: 2, key: 'movie:38698', releases: []}),
    '/title/tv/910001': () => ({v: 2, show: {key: 'tv:910001', type: 'tv', id: 910001, imdbId: 'tt0910001', slug: '', title: null, thumbnailPath: null,
      updatedAt: null, latestEpisode: null, releaseCount: 0, seasons: []}}),
    '/title/tv/910001/season/2': () => ({v: 2, key: 'tv:910001', season: 2, episodes: []}),
    '/find/tt0944947': () => ({v: 2, imdbId: 'tt0944947', artwork: {type: 'tv', title: 'T', overview: '', posterPath: null, backdropPath: null, rating: null}}),
    '/legacy/movie/38698': () => ({v: 2, v1Id: 38698, imdbId: 'tt10838180', path: '/title/movie/38698',
      match: {key: 'movie:38698', slug: '', title: 'T', year: null, posterPath: null, imdbId: 'tt10838180'}}),
  });
  assert.equal((await fetchMovie('movie:38698')).id, 38698);
  assert.ok(requests[0].url.endsWith('/api/v2/title/movie/38698'));
  assert.equal(new URL(requests[0].url).search, '');
  assert.equal((await fetchReleases('movie:38698')).key, 'movie:38698');
  assert.equal((await fetchShow('tv:910001')).imdbId, 'tt0910001');
  assert.equal((await fetchSeason('tv:910001', 2)).season, 2);
  assert.equal((await fetchFind('tt0944947')).artwork.type, 'tv');
  assert.equal((await fetchLegacyMovie(38698)).path, '/title/movie/38698');
  await assert.rejects(fetchSeason('movie:38698', 1), RangeError);
  await assert.rejects(fetchShow('movie:38698'), RangeError);
  await assert.rejects(fetchReleases('tv:910001'), RangeError);
  await assert.rejects(fetchMovie('tv:910001'), RangeError);
  await assert.rejects(fetchMovie('movie:9'), (error: unknown) => error instanceof ApiError && error.status === 404);
});

test('POST bodies are sorted so equal requests share one edge cache entry', async () => {
  serve({
    '/availability': () => ({v: 2, region: 'IN', items: {}, failed: []}),
    '/resolve': () => ({v: 2, imdb: {}, v1: {}, failed: {imdb: [], v1: []}}),
  });
  await fetchAvailability('IN', ['tv:944947', 'movie:38698', 'tv:944947']);
  assert.equal(requests[0].body, '{"keys":["movie:38698","tv:944947"],"region":"IN"}');
  await postResolve({imdb: ['tt2', 'tt1'], v1: [{id: 9, title: null, year: null}, {id: 3, title: 'A', year: 2000}]});
  assert.equal(requests[1].body, '{"imdb":["tt1","tt2"],"v1":[{"id":3,"title":"A","year":2000},{"id":9,"title":null,"year":null}]}');
});

test('availability loads batch per region and reject keys the server could not finish', async () => {
  const offers = {stream: [], free: [], ads: [], rent: [], buy: []};
  serve({
    '/availability': (body) => {
      const {region, keys} = JSON.parse(body ?? '{}') as {region: string; keys: string[]};
      const items: Record<string, unknown> = {};
      for (const key of keys) if (key !== 'movie:2') items[key] = key === 'movie:3' ? null : {region, offers, link: null, attribution: 'JustWatch'};
      return {v: 2, region, items, failed: keys.includes('movie:2') ? ['movie:2'] : []};
    },
  });
  const results = await Promise.allSettled([
    loadAvailability('IN', 'movie:1'), loadAvailability('IN', 'movie:2'), loadAvailability('IN', 'movie:3'), loadAvailability('US', 'movie:1'),
  ]);
  assert.equal(requests.length, 2);
  assert.equal(results[0].status === 'fulfilled' ? results[0].value?.region : null, 'IN');
  assert.ok(results[1].status === 'rejected' && results[1].reason instanceof ApiError && results[1].reason.status === 503);
  assert.deepEqual(results[2], {status: 'fulfilled', value: null});
  assert.equal(results[3].status === 'fulfilled' ? results[3].value?.region : null, 'US');
});
