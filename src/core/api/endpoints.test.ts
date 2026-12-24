import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {QueryClient} from '@tanstack/react-query';
import {MAX_FACTS_IDS, MAX_FIND_IDS} from '@/core/domain/api';
import type {CatalogFilters} from '@/core/domain/catalog';
import {DEFAULT_CATALOG_FILTERS} from '@/core/domain/catalog';
import {retryDelay, shouldRetry} from '@/core/query/retry';
import {
  catalogApiQuery,
  FACTS_RETRY_MS,
  FACTS_WINDOW_MS,
  fetchAnime,
  fetchAnimeAccess,
  fetchAvailability,
  fetchCatalogList,
  fetchFind,
  fetchFindBatch,
  fetchHome,
  fetchMovie,
  fetchMovieFacts,
  fetchReleases,
  fetchSearch,
  fetchSeason,
  fetchShow,
  fetchShows,
  loadAvailability,
  loadFind,
  loadMovieFacts,
  normalizeSearchQuery,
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
      updatedAt: null, latestEpisode: null, releaseStatus: 'available', releaseCount: 0, seasons: []}}),
    '/title/tv/910001/season/2': () => ({v: 2, key: 'tv:910001', season: 2, episodes: []}),
    '/find/tt0944947': () => ({v: 2, imdbId: 'tt0944947', artwork: {type: 'tv', title: 'T', overview: '', posterPath: null, backdropPath: null, rating: null}}),
  });
  assert.equal((await fetchMovie('movie:38698')).id, 38698);
  assert.ok(requests[0].url.endsWith('/api/v2/title/movie/38698'));
  assert.equal(new URL(requests[0].url).search, '');
  assert.equal((await fetchReleases('movie:38698')).key, 'movie:38698');
  assert.equal((await fetchShow('tv:910001')).imdbId, 'tt0910001');
  assert.equal((await fetchSeason('tv:910001', 2)).season, 2);
  assert.equal((await fetchFind('tt0944947')).artwork.type, 'tv');
  await assert.rejects(fetchSeason('movie:38698', 1), RangeError);
  await assert.rejects(fetchShow('movie:38698'), RangeError);
  await assert.rejects(fetchReleases('tv:910001'), RangeError);
  await assert.rejects(fetchMovie('tv:910001'), RangeError);
  await assert.rejects(fetchMovie('movie:9'), (error: unknown) => error instanceof ApiError && error.status === 404);
});

test('POST bodies are sorted so equal requests share one edge cache entry', async () => {
  serve({'/availability': () => ({v: 2, region: 'IN', items: {}, failed: []})});
  await fetchAvailability('IN', ['tv:944947', 'movie:38698', 'tv:944947']);
  assert.equal(requests[0].body, '{"keys":["movie:38698","tv:944947"],"region":"IN"}');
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

function artwork(title: string) {
  return {type: 'tv', title, overview: '', posterPath: `/${title.toLowerCase()}poster.jpg`, backdropPath: null, rating: null};
}

function serveFind(answer: (imdbIds: string[]) => Response): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    urls.push(`${url.pathname}${url.search}`);
    const single = /^\/api\/v2\/find\/(tt\d+)$/.exec(url.pathname);
    if (single !== null) return answer([single[1]]);
    return answer(url.searchParams.get('ids')?.split(',') ?? []);
  }) as typeof fetch;
  return urls;
}

test('lookups asked for in one tick share one request with the ids sorted, and each answer seeds its own lookup', async () => {
  const urls = serveFind((imdbIds) => Response.json({
    v: 2,
    items: Object.fromEntries(imdbIds.filter((imdbId) => imdbId !== 'tt9100003').map((imdbId) => [imdbId, imdbId === 'tt9100002' ? null : artwork(imdbId)])),
    failed: imdbIds.includes('tt9100003') ? ['tt9100003'] : [],
  }));
  const results = await Promise.allSettled([loadFind('tt9100004'), loadFind('tt9100001'), loadFind('tt9100002'), loadFind('tt9100003'), loadFind('tt9100001')]);
  assert.deepEqual(urls, ['/api/v2/find?ids=tt9100001,tt9100002,tt9100003,tt9100004']);
  assert.deepEqual(results[0], {status: 'fulfilled', value: {v: 2, imdbId: 'tt9100004', artwork: artwork('tt9100004')}});
  assert.deepEqual(results[1], {status: 'fulfilled', value: {v: 2, imdbId: 'tt9100001', artwork: artwork('tt9100001')}});
  assert.deepEqual(results[4], results[1]);
  assert.ok(results[2].status === 'rejected' && results[2].reason instanceof ApiError && results[2].reason.status === 404 && results[2].reason.code === 'not_found');
  assert.ok(results[3].status === 'rejected' && results[3].reason instanceof ApiError && results[3].reason.status === 503);
});

test('a lookup alone in its tick keeps the per-title route, whose cache installed apps share', async () => {
  const urls = serveFind(([imdbId]) => (imdbId === 'tt0944947'
    ? Response.json({v: 2, imdbId, artwork: artwork('Thrones')})
    : Response.json({error: {code: 'not_found', message: 'x'}}, {status: 404})));
  assert.deepEqual(await loadFind('tt0944947'), {v: 2, imdbId: 'tt0944947', artwork: artwork('Thrones')});
  await assert.rejects(loadFind('tt7654321'), (error: unknown) => error instanceof ApiError && error.status === 404 && error.code === 'not_found');
  assert.deepEqual(urls, ['/api/v2/find/tt0944947', '/api/v2/find/tt7654321']);
});

test('more ids than one request may carry are split, and a failed request rejects every lookup in it', async () => {
  const ids = Array.from({length: MAX_FIND_IDS + 5}, (_, index) => `tt${9_100_000 + index}`);
  const urls = serveFind((imdbIds) => Response.json({v: 2, items: Object.fromEntries(imdbIds.map((imdbId) => [imdbId, artwork(imdbId)])), failed: []}));
  const found = await Promise.all([...ids].reverse().map((imdbId) => loadFind(imdbId)));
  assert.deepEqual(found.map((response) => response.imdbId), [...ids].reverse());
  assert.deepEqual(urls.map((url) => new URL(url, 'https://x').searchParams.get('ids')?.split(',').length), [MAX_FIND_IDS, 5]);
  assert.deepEqual(urls.flatMap((url) => new URL(url, 'https://x').searchParams.get('ids')?.split(',') ?? []).sort(), ids);
  for (const url of urls) {
    const sent = new URL(url, 'https://x').searchParams.get('ids')?.split(',') ?? [];
    assert.deepEqual(sent, [...sent].sort());
  }
  serveFind(() => Response.json({error: {code: 'upstream_unavailable', message: 'x', retryAfterSeconds: 30}}, {status: 502}));
  const failed = await Promise.allSettled([loadFind('tt9100001'), loadFind('tt9100002')]);
  for (const result of failed) assert.ok(result.status === 'rejected' && result.reason instanceof ApiError && result.reason.status === 502 && result.reason.retryAfterMs === 30_000);
});

test('the batch request names each id once in canonical order and keeps only valid answers', async () => {
  const urls = serveFind(() => Response.json({v: 2, items: {tt0944947: artwork('Thrones'), tt0133093: null, nm0000206: artwork('x'), tt9100001: {type: 'tv'}}, failed: ['tt9100002', 7]}));
  assert.deepEqual(await fetchFindBatch(['tt0944947', 'tt0133093', 'tt0944947']), {v: 2, items: {tt0944947: artwork('Thrones'), tt0133093: null}, failed: ['tt9100002']});
  assert.deepEqual(urls, ['/api/v2/find?ids=tt0133093,tt0944947']);
});

function facts(id: number) {
  return {runtimeMinutes: 80 + (id % 60), genres: id % 2 === 0 ? ['Drama'] : ['Action', 'Sci-Fi']};
}

function serveFacts(answer: (ids: number[]) => Response): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    urls.push(`${url.pathname}${url.search}`);
    return answer((url.searchParams.get('ids') ?? '').split(',').map(Number));
  }) as typeof fetch;
  return urls;
}

function sentIds(url: string): number[] {
  return (new URL(url, 'https://x').searchParams.get('ids') ?? '').split(',').map(Number);
}

test('a year of insight lookups asked for in one tick goes out as requests of at most MAX_FACTS_IDS movies, ids ascending', async () => {
  const ids = Array.from({length: 60}, (_, index) => 100_001 + index);
  const urls = serveFacts((asked) => Response.json({
    v: 2,
    items: Object.fromEntries(asked.filter((id) => id !== 100_013).map((id) => [String(id), id === 100_007 ? null : facts(id)])),
    failed: asked.includes(100_013) ? [100_013] : [],
  }));
  const order = [...ids].reverse();
  const results = await Promise.allSettled([order[0], ...order].map((id) => loadMovieFacts(`movie:${id}`)));
  assert.equal(urls.length, Math.ceil(ids.length / MAX_FACTS_IDS));
  assert.ok(urls.every((url) => url.startsWith('/api/v2/facts?ids=')));
  assert.deepEqual(urls.map((url) => sentIds(url).length), [MAX_FACTS_IDS, MAX_FACTS_IDS, MAX_FACTS_IDS]);
  assert.deepEqual(urls.flatMap(sentIds).sort((a, b) => a - b), ids);
  for (const url of urls) assert.deepEqual(sentIds(url), [...sentIds(url)].sort((a, b) => a - b));
  const byId = new Map(order.map((id, index) => [id, results[index + 1]]));
  assert.deepEqual(byId.get(100_060), {status: 'fulfilled', value: facts(100_060)});
  assert.deepEqual(results[0], byId.get(100_060));
  assert.deepEqual(byId.get(100_007), {status: 'fulfilled', value: null});
  const failed = byId.get(100_013);
  assert.ok(failed?.status === 'rejected' && failed.reason instanceof ApiError && failed.reason.status === 503 && failed.reason.code === 'upstream_unavailable');
  assert.equal(failed.reason.retryAfterMs, FACTS_RETRY_MS);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, ids.length);
});

test('a lone lookup still goes to the facts route, a show is refused before any request and a failed request rejects every lookup in it', async () => {
  const urls = serveFacts((asked) => Response.json({v: 2, items: Object.fromEntries(asked.map((id) => [String(id), facts(id)])), failed: []}));
  assert.deepEqual(await loadMovieFacts('movie:38698'), facts(38698));
  await assert.rejects(loadMovieFacts('tv:944947'), RangeError);
  assert.deepEqual(urls, ['/api/v2/facts?ids=38698']);
  serveFacts(() => Response.json({error: {code: 'upstream_unavailable', message: 'x', retryAfterSeconds: 30}}, {status: 502}));
  const rejected = await Promise.allSettled([loadMovieFacts('movie:23'), loadMovieFacts('movie:24')]);
  for (const result of rejected) assert.ok(result.status === 'rejected' && result.reason instanceof ApiError && result.reason.status === 502 && result.reason.retryAfterMs === 30_000);
});

async function drain(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

async function advance(timers: {tick(ms: number): void}, ms: number): Promise<void> {
  for (let elapsed = 0; elapsed < ms; elapsed += FACTS_WINDOW_MS) {
    timers.tick(Math.min(FACTS_WINDOW_MS, ms - elapsed));
    await drain();
  }
}

test('movies the facts route could not answer are asked for again together in one request, FACTS_RETRY_MS later', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const ids = Array.from({length: 2 * MAX_FACTS_IDS}, (_, index) => 200_001 + index);
  const unanswered = ids.filter((id) => id % 3 === 0);
  const asked = new Set<number>();
  const urls = serveFacts((batch) => {
    const failed = batch.filter((id) => unanswered.includes(id) && !asked.has(id));
    for (const id of batch) asked.add(id);
    return Response.json({v: 2, items: Object.fromEntries(batch.filter((id) => !failed.includes(id)).map((id) => [String(id), facts(id)])), failed});
  });
  const client = new QueryClient({defaultOptions: {queries: {retry: shouldRetry, retryDelay}}});
  const results = Promise.all(ids.map((id) => client.fetchQuery({queryKey: ['facts', id], queryFn: () => loadMovieFacts(`movie:${id}`)})));
  await drain();
  assert.equal(urls.length, 2);
  await advance(t.mock.timers, FACTS_RETRY_MS - FACTS_WINDOW_MS);
  assert.equal(urls.length, 2);
  await advance(t.mock.timers, 3 * FACTS_WINDOW_MS);
  assert.equal(urls.length, 3);
  assert.deepEqual(sentIds(urls[2]), unanswered);
  assert.deepEqual(await results, ids.map(facts));
  client.clear();
});

test('the facts request names each movie once in canonical order and keeps only valid answers', async () => {
  const urls = serveFacts(() => Response.json({v: 2, items: {23: facts(23), 24: null, 28: {runtimeMinutes: 'long'}, x: facts(1)}, failed: [29, 'x']}));
  assert.deepEqual(await fetchMovieFacts([38698, 23, 38698, 9]), {v: 2, items: {23: facts(23), 24: null}, failed: [29]});
  assert.deepEqual(urls, ['/api/v2/facts?ids=9,23,38698']);
});

test('the anime endpoints send the ID token, drop empty filters and keep only valid releases', async () => {
  const seen: {url: string; headers: Record<string, string>}[] = [];
  const release = {id: 1912345, title: 'Moonlight Party - 01 (1080p)', category: 'english', uploadedAt: '2026-12-20T08:00:00.000Z', size: '1.4 GiB', seeds: 40, peers: 3, downloadCount: 900};
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push({url, headers: init?.headers as Record<string, string>});
    if (url.includes('/anime/access')) return Response.json({v: 2, allowed: true});
    return Response.json({v: 2, releases: [release, {...release, id: 0}, {...release, category: 'all'}, {...release, title: ''}]});
  }) as typeof fetch;
  assert.deepEqual(await fetchAnimeAccess('header.payload.signature'), {v: 2, allowed: true});
  const all = await fetchAnime({category: null, query: '   '}, 'header.payload.signature');
  assert.deepEqual(all.releases, [release]);
  await fetchAnime({category: 'raw', query: ' moonlight '}, 'header.payload.signature');
  assert.deepEqual(seen.map(({url}) => url), [
    'https://yify.expo.app/api/v2/anime/access',
    'https://yify.expo.app/api/v2/anime',
    'https://yify.expo.app/api/v2/anime?category=raw&query=moonlight',
  ]);
  assert.ok(seen.every(({headers}) => headers.Authorization === 'Bearer header.payload.signature' && headers['X-Yify-Client'] !== undefined));
  globalThis.fetch = (async () => Response.json({v: 2, allowed: false})) as typeof fetch;
  await assert.rejects(fetchAnimeAccess('header.payload.signature'), (error: unknown) => error instanceof Error && error.name === 'ApiDecodeError');
  globalThis.fetch = (async () => Response.json({error: {code: 'subscription_required', message: 'x'}}, {status: 403})) as typeof fetch;
  await assert.rejects(fetchAnimeAccess('header.payload.signature'), (error: unknown) => error instanceof ApiError && error.status === 403 && error.code === 'subscription_required');
});
