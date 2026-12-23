const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {QueryClient} = require('@tanstack/react-query');
const {loadTs} = require('../../../tests/helpers/loadTs.cjs');

const originalFetch = globalThis.fetch;
const DEFAULT_FILTERS = {genre: null, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc'};

function memoryKv() {
  const data = new Map();
  return {
    data,
    getItemSync: (key) => (data.has(key) ? data.get(key) : null),
    setItemSync: (key, value) => {
      data.set(key, value);
    },
    removeItemSync: (key) => data.delete(key),
    getAllKeysSync: () => [...data.keys()],
  };
}

function load() {
  const store = memoryKv();
  const options = loadTs('src/core/query/options.ts', {'expo-sqlite/kv-store': {__esModule: true, default: store}});
  return {store, options};
}

function home(generatedAt = '2026-12-20T10:00:00.000Z') {
  return {v: 2, generatedAt, hero: [], rails: []};
}

function serve(handler) {
  const calls = [];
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
  assert.deepEqual(options.QUERY_TIMES.geo, {staleTime: 7 * 24 * 60 * minute, gcTime: Infinity});
  assert.deepEqual(options.movieQueryOptions('movie:38698').queryKey, ['v2', 'title', 'movie:38698']);
  assert.deepEqual(options.showQueryOptions('tv:944947').queryKey, ['v2', 'title', 'tv:944947']);
  assert.deepEqual(options.releasesQueryOptions('movie:38698').queryKey, ['v2', 'releases', 'movie:38698']);
  assert.deepEqual(options.seasonQueryOptions('tv:944947', 0).queryKey, ['v2', 'season', 'tv:944947', 0]);
});

test('a successful home fetch saves one snapshot that later seeds the query', async () => {
  const {store, options} = load();
  const calls = serve(() => home());
  const client = new QueryClient();
  assert.equal(options.homeQueryOptions().initialData(), undefined);
  await client.fetchQuery(options.homeQueryOptions());
  assert.deepEqual(calls.map((url) => `${url.pathname}${url.search}`), ['/api/v2/home']);
  const saved = options.readHomeSnapshot();
  assert.deepEqual(saved.data, home());
  assert.equal(options.homeQueryOptions().initialDataUpdatedAt(), saved.savedAt);
  assert.deepEqual(options.homeQueryOptions().initialData(), home());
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
  assert.equal(options.regionsQueryOptions().initialData(), undefined);
  const started = Date.now();
  const client = new QueryClient();
  assert.deepEqual(await client.fetchQuery(options.regionsQueryOptions()), [{code: 'IN', name: 'India'}]);
  assert.ok(options.readReferenceSnapshot().savedAt >= started);
  assert.deepEqual(calls.map((url) => url.pathname), ['/api/v2/regions']);
  store.data.set('v2.cache.reference', JSON.stringify({v: 1, d: {savedAt: 1_000, regions: [{code: 'GB', name: 'United Kingdom'}]}}));
  assert.equal(options.regionsQueryOptions().initialDataUpdatedAt(), 1_000);
  assert.deepEqual(options.regionsQueryOptions().initialData(), [{code: 'GB', name: 'United Kingdom'}]);
  store.data.set('v2.cache.reference', JSON.stringify({v: 1, d: {savedAt: 1_000, regions: []}}));
  assert.equal(options.regionsQueryOptions().initialData(), undefined);
  client.clear();
});

test('search waits for two characters and both infinite queries page while the catalog says there is more', () => {
  const {options} = load();
  assert.equal(options.searchQueryOptions(' d ', DEFAULT_FILTERS).enabled, false);
  const search = options.searchQueryOptions('  DUNE ', {...DEFAULT_FILTERS, quality: '2160p'});
  assert.equal(search.enabled, true);
  assert.deepEqual(search.queryKey, ['v2', 'search', 'dune', {quality: '2160p'}]);
  assert.equal(search.getNextPageParam({page: 1, hasMore: true}), 2);
  assert.equal(search.getNextPageParam({page: 3, hasMore: false}), undefined);
  const discover = options.discoverQueryOptions({...DEFAULT_FILTERS, genre: 'action', sort: 'like_count', order: 'asc'});
  assert.deepEqual(discover.queryKey, ['v2', 'discover', {genre: 'action', sort: 'like_count', order: 'asc'}]);
  assert.equal(discover.initialPageParam, 1);
  assert.equal(discover.getNextPageParam({page: 4, hasMore: true}), 5);
  assert.equal(discover.getNextPageParam({page: 500, hasMore: false}), undefined);
  const shows = options.showsQueryOptions();
  assert.deepEqual(shows.queryKey, ['v2', 'shows']);
  assert.equal(shows.getNextPageParam({page: 2, hasMore: true}), 3);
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
    '/api/v2/search?order=desc&page=1&q=tt10838180&sort=date_added',
    '/api/v2/discover?genre=horror&order=desc&page=3&sort=download_count',
  ]);
  client.clear();
});
