import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import type {QueryKey} from '@tanstack/react-query';
import type {ApiError} from '@/core/api/errors';
import type {CatalogFilters, CatalogHomeResponse, ShowResponse} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import type {Region} from '@/core/domain/providers';
import {loadTs} from '../../../tests/helpers/loadTs.mts';

type Seed<T> = () => T | undefined;
type NextPage = (last: {page: number; hasMore: boolean}) => number | undefined;

const require = createRequire(import.meta.url);
const {QueryClient, QueryObserver, focusManager}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const originalFetch = globalThis.fetch;
const DEFAULT_FILTERS: CatalogFilters = {genre: null, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc'};

function memoryKv() {
  const data = new Map<string, string>();
  return {
    data,
    getItemSync: (key: string) => (data.has(key) ? data.get(key) : null),
    setItemSync: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItemSync: (key: string) => data.delete(key),
    getAllKeysSync: () => [...data.keys()],
  };
}

function load() {
  const store = memoryKv();
  const options = loadTs<typeof import('@/core/query/options')>('src/core/query/options.ts', {'expo-sqlite/kv-store': {__esModule: true, default: store}});
  return {store, options};
}

function home(generatedAt = '2026-12-20T10:00:00.000Z'): CatalogHomeResponse {
  return {v: 2, generatedAt, hero: [], rails: []};
}

function serve(handler: (url: URL) => unknown) {
  const calls: URL[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    return Response.json(handler(url));
  };
  return calls;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('the stale and garbage-collection times follow the catalog table', () => {
  const {options} = load();
  const minute = 60_000;
  assert.deepEqual(options.QUERY_TIMES.home, {staleTime: 15 * minute, gcTime: 24 * 60 * minute});
  assert.deepEqual(options.QUERY_TIMES.title, {staleTime: 30 * minute, gcTime: 60 * minute});
  assert.deepEqual(options.QUERY_TIMES.releases, {staleTime: 10 * minute, gcTime: 30 * minute});
  assert.deepEqual(options.QUERY_TIMES.regions, {staleTime: 24 * 60 * minute, gcTime: Infinity});
  assert.deepEqual(options.QUERY_TIMES.find, {staleTime: Infinity, gcTime: 24 * 60 * minute});
  assert.deepEqual(options.QUERY_TIMES.facts, {staleTime: Infinity, gcTime: 24 * 60 * minute});
  assert.deepEqual(options.QUERY_TIMES.geo, {staleTime: 7 * 24 * 60 * minute, gcTime: Infinity});
  assert.deepEqual(options.movieQueryOptions('movie:38698').queryKey, ['v2', 'title', 'movie:38698']);
  assert.deepEqual(options.movieFactsQueryOptions('movie:38698').queryKey, ['v2', 'facts', 'movie:38698']);
  assert.deepEqual(options.showQueryOptions('tv:944947').queryKey, ['v2', 'title', 'tv:944947']);
  assert.deepEqual(options.releasesQueryOptions('movie:38698').queryKey, ['v2', 'releases', 'movie:38698']);
  assert.deepEqual(options.seasonQueryOptions('tv:944947', 0).queryKey, ['v2', 'season', 'tv:944947', 0]);
});

test('a successful home fetch saves one snapshot that later seeds the query', async () => {
  const {store, options} = load();
  const calls = serve(() => home());
  const client = new QueryClient();
  assert.equal((options.homeQueryOptions().initialData as Seed<CatalogHomeResponse>)(), undefined);
  await client.fetchQuery(options.homeQueryOptions());
  assert.deepEqual(calls.map((url) => `${url.pathname}${url.search}`), ['/api/v2/home']);
  const saved = options.readHomeSnapshot()!;
  assert.deepEqual(saved.data, home());
  assert.equal((options.homeQueryOptions().initialDataUpdatedAt as Seed<number>)(), saved.savedAt);
  assert.deepEqual((options.homeQueryOptions().initialData as Seed<CatalogHomeResponse>)(), home());
  options.writeHomeSnapshot(home('2026-12-21T10:00:00.000Z'), saved.savedAt + 1);
  assert.deepEqual([...store.data.keys()].filter((key) => key.startsWith('v2.cache.home')), ['v2.cache.home']);
  store.data.set('v2.cache.home', JSON.stringify({v: 1, d: {savedAt: 1, data: {...home(), hero: {}}}}));
  assert.equal(options.readHomeSnapshot(), null);
  store.data.set('v2.cache.home', JSON.stringify({v: 1, d: {savedAt: 1, data: {...home(), generatedAt: 5}}}));
  assert.equal(options.readHomeSnapshot(), null);
  store.data.set('v2.cache.home', JSON.stringify({v: 1, d: {savedAt: 1, data: {...home(), rails: [{id: 'trending', kind: 'trending', items: []}]}}}));
  assert.deepEqual(options.readHomeSnapshot(), {savedAt: 1, data: home()});
  client.clear();
});

test('regions keep a reference snapshot that never claims to be fresher than it is', async () => {
  const {store, options} = load();
  const calls = serve(() => ({v: 2, regions: [{code: 'IN', name: 'India'}]}));
  assert.equal((options.regionsQueryOptions().initialData as Seed<Region[]>)(), undefined);
  const started = Date.now();
  const client = new QueryClient();
  assert.deepEqual(await client.fetchQuery(options.regionsQueryOptions()), [{code: 'IN', name: 'India'}]);
  assert.ok(options.readReferenceSnapshot()!.savedAt >= started);
  assert.deepEqual(calls.map((url) => url.pathname), ['/api/v2/regions']);
  store.data.set('v2.cache.reference', JSON.stringify({v: 1, d: {savedAt: 1_000, regions: [{code: 'GB', name: 'United Kingdom'}]}}));
  assert.equal((options.regionsQueryOptions().initialDataUpdatedAt as Seed<number>)(), 1_000);
  assert.deepEqual((options.regionsQueryOptions().initialData as Seed<Region[]>)(), [{code: 'GB', name: 'United Kingdom'}]);
  store.data.set('v2.cache.reference', JSON.stringify({v: 1, d: {savedAt: 1_000, regions: []}}));
  assert.equal((options.regionsQueryOptions().initialData as Seed<Region[]>)(), undefined);
  client.clear();
});

test('search waits for two characters and both infinite queries page while the catalog says there is more', () => {
  const {options} = load();
  assert.equal(options.searchQueryOptions(' d ', DEFAULT_FILTERS).enabled, false);
  const search = options.searchQueryOptions('  DUNE ', {...DEFAULT_FILTERS, quality: '2160p'});
  assert.equal(search.enabled, true);
  assert.deepEqual(search.queryKey, ['v2', 'search', 'dune', {quality: '2160p'}]);
  assert.equal((search.getNextPageParam as NextPage)({page: 1, hasMore: true}), 2);
  assert.equal((search.getNextPageParam as NextPage)({page: 3, hasMore: false}), undefined);
  const discover = options.discoverQueryOptions({...DEFAULT_FILTERS, genre: 'action', sort: 'like_count', order: 'asc'});
  assert.deepEqual(discover.queryKey, ['v2', 'discover', {genre: 'action', sort: 'like_count', order: 'asc'}]);
  assert.equal(discover.initialPageParam, 1);
  assert.equal((discover.getNextPageParam as NextPage)({page: 4, hasMore: true}), 5);
  assert.equal((discover.getNextPageParam as NextPage)({page: 500, hasMore: false}), undefined);
  const shows = options.showsQueryOptions();
  assert.deepEqual(shows.queryKey, ['v2', 'shows']);
  assert.equal((shows.getNextPageParam as NextPage)({page: 2, hasMore: true}), 3);
});

test('catalog list queries send the v1 filters as their API parameters', async () => {
  const {options} = load();
  const calls = serve((url) => ({v: 2, q: url.searchParams.get('q') ?? undefined, page: 1, totalPages: 1, totalResults: 0, hasMore: false, results: []}));
  const client = new QueryClient();
  await client.fetchInfiniteQuery(options.discoverQueryOptions({genre: 'action', quality: '2160p', minimumRating: 7, sort: 'like_count', order: 'asc'}));
  await client.fetchInfiniteQuery(options.searchQueryOptions('tt10838180', DEFAULT_FILTERS));
  const genrePage = options.discoverPageQueryOptions({...DEFAULT_FILTERS, genre: 'horror', sort: 'download_count'}, 3);
  assert.deepEqual(genrePage.queryKey, ['v2', 'discover-page', {genre: 'horror', sort: 'download_count'}, 3]);
  assert.equal(genrePage.staleTime, options.QUERY_TIMES.discover.staleTime);
  await client.fetchQuery(genrePage);
  assert.deepEqual(calls.map((url) => `${url.pathname}${url.search}`), [
    '/api/v2/discover?genre=action&order=asc&page=1&quality=2160p&rating=7&sort=like_count',
    '/api/v2/discover?genre=action&order=asc&page=2&quality=2160p&rating=7&sort=like_count',
    '/api/v2/search?order=desc&page=1&q=tt10838180&sort=date_added',
    '/api/v2/search?order=desc&page=2&q=tt10838180&sort=date_added',
    '/api/v2/discover?genre=horror&order=desc&page=3&sort=download_count',
  ]);
  client.clear();
});

function movieItem(id: number) {
  return {key: `movie:${id}`, type: 'movie', id, slug: `title-${id}`, title: `Title ${id}`, originalTitle: `Title ${id}`, year: 2001, releaseDate: null,
    overview: '', posterPath: null, backdropPath: null, rating: null, voteCount: null, genres: [], originalLanguage: 'en'};
}

function listPage(url: URL, ids: number[], hasMore: boolean) {
  const page = Number(url.searchParams.get('page'));
  const q = url.searchParams.get('q');
  return {v: 2, ...(q === null ? {} : {q}), page, totalPages: 5, totalResults: 240, hasMore, results: ids.map(movieItem)};
}

test('browse and search load two pages of 50 at once, as v1 did, and merge them into one batch', async () => {
  const {options} = load();
  const pages: Record<number, [number[], boolean]> = {1: [[1, 2, 3], true], 2: [[3, 4], true], 3: [[5], true], 4: [[], false]};
  const calls = serve((url) => listPage(url, ...pages[Number(url.searchParams.get('page'))]));
  const discover = options.discoverQueryOptions(DEFAULT_FILTERS);
  const first = new QueryClient();
  const both = new QueryClient();
  const searched = new QueryClient();
  try {
    const one = await first.fetchInfiniteQuery(discover);
    assert.deepEqual(one.pages.map((batch) => batch.results.map((movie) => movie.id)), [[1, 2, 3, 4]]);
    assert.deepEqual(one.pages.map(({v, page, totalPages, totalResults, hasMore}) => ({v, page, totalPages, totalResults, hasMore})), [{v: 2, page: 2, totalPages: 5, totalResults: 240, hasMore: true}]);
    assert.equal((discover.getNextPageParam as NextPage)(one.pages[0]), 3);
    assert.deepEqual(calls.splice(0).map((url) => url.searchParams.get('page')).sort(), ['1', '2']);
    const two = await both.fetchInfiniteQuery({...discover, pages: 2});
    assert.deepEqual(two.pageParams, [1, 3]);
    assert.deepEqual(two.pages.map((batch) => batch.results.map((movie) => movie.id)), [[1, 2, 3, 4], [5]]);
    assert.equal(two.pages[1].hasMore, false);
    assert.equal((discover.getNextPageParam as NextPage)(two.pages[1]), undefined);
    assert.deepEqual(calls.splice(0).map((url) => url.searchParams.get('page')).sort(), ['1', '2', '3', '4']);
    const search = await searched.fetchInfiniteQuery(options.searchQueryOptions('Title', DEFAULT_FILTERS));
    assert.deepEqual(search.pages.map(({q, page, results}) => ({q, page, ids: results.map((movie) => movie.id)})), [{q: 'title', page: 2, ids: [1, 2, 3, 4]}]);
    assert.deepEqual(calls.map((url) => `${url.pathname}?page=${url.searchParams.get('page')}`).sort(), ['/api/v2/search?page=1', '/api/v2/search?page=2']);
  } finally {
    for (const client of [first, both, searched]) client.clear();
  }
});

test('a batch fails when either of its pages fails, as v1 did', async () => {
  const {options} = load();
  const calls: (string | null)[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url.searchParams.get('page'));
    if (url.searchParams.get('page') === '2') return Response.json({error: {code: 'upstream_unavailable', message: 'Unavailable.'}}, {status: 502});
    return Response.json(listPage(url, [1, 2], true));
  };
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  try {
    await assert.rejects(client.fetchInfiniteQuery(options.discoverQueryOptions(DEFAULT_FILTERS)), (error) => (error as ApiError).status === 502);
    assert.deepEqual(calls.sort(), ['1', '2']);
  } finally {
    client.clear();
  }
});

test('a show query asks with fresh=1 only when it asks again after a partial answer, so no cache hands the partial answer back', async () => {
  const {options} = load();
  const partial: ShowResponse = require('../../server/fixtures/v2/title.tv.9100002.json');
  const full: ShowResponse = require('../../server/fixtures/v2/title.tv.910001.json');
  const answers: Record<string, ShowResponse[]> = {'/api/v2/title/tv/9100002': [partial, {...partial, show: {...partial.show, releaseStatus: 'available'}}, partial], '/api/v2/title/tv/910001': [full, full]};
  const calls = serve((url) => answers[url.pathname].shift());
  const client = new QueryClient();
  const fetchShow = (key: TitleKey) => client.fetchQuery({...options.showQueryOptions(key), staleTime: 0});
  assert.equal((await fetchShow('tv:9100002')).releaseStatus, 'unavailable');
  assert.equal((await fetchShow('tv:9100002')).releaseStatus, 'available');
  await fetchShow('tv:9100002');
  await fetchShow('tv:910001');
  await fetchShow('tv:910001');
  assert.deepEqual(calls.map((url) => `${url.pathname}${url.search}`), [
    '/api/v2/title/tv/9100002',
    '/api/v2/title/tv/9100002?fresh=1',
    '/api/v2/title/tv/9100002',
    '/api/v2/title/tv/910001',
    '/api/v2/title/tv/910001',
  ]);
  client.clear();
});

test('Home genre-rail pages never refetch when the window regains focus, as v1 never did, while other queries still may', async () => {
  const {options} = load();
  const calls = serve((url) => ({v: 2, page: Number(url.searchParams.get('page')), totalPages: 1, totalResults: 0, hasMore: false, results: []}));
  const client = new QueryClient();
  client.mount();
  const page = options.discoverPageQueryOptions({...DEFAULT_FILTERS, genre: 'horror'}, 1);
  assert.equal(page.refetchOnWindowFocus, false);
  const observers = [
    new QueryObserver(client, {...page, staleTime: 0}),
    new QueryObserver(client, {...(options.movieQueryOptions('movie:38698') as {queryKey: QueryKey}), queryFn: async () => {
      calls.push(new URL('https://yify.expo.app/api/v2/title/movie/38698'));
      return {key: 'movie:38698'};
    }, staleTime: 0}),
  ];
  const stops = observers.map((observer) => observer.subscribe(() => undefined));
  try {
    const settled = () => observers.every((observer) => observer.getCurrentResult().fetchStatus === 'idle');
    for (let round = 0; round < 50 && !settled(); round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    const paths = () => calls.map((url) => url.pathname);
    assert.deepEqual(paths().sort(), ['/api/v2/discover', '/api/v2/title/movie/38698']);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    for (let round = 0; round < 50 && (calls.length < 3 || !settled()); round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(paths().filter((path) => path === '/api/v2/discover'), ['/api/v2/discover']);
    assert.deepEqual(paths().filter((path) => path === '/api/v2/title/movie/38698'), ['/api/v2/title/movie/38698', '/api/v2/title/movie/38698']);
  } finally {
    for (const stop of stops) stop();
    focusManager.setFocused(undefined);
    client.unmount();
    client.clear();
  }
});
