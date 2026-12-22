import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {DEFAULT_CATALOG_QUERY, genreRailQuery} from '@/core/domain/catalog';
import {cached} from '@/server/http/lastGood';
import {createFetchBudget, UpstreamError} from '@/server/http/upstream';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {resetServerState} from '@/server/testing/fetchStub';
import {createLoaderFetch, MOVIES_BASE} from '@/server/testing/loaderRecordings';
import {metadataViolations} from '@/server/testing/metadataOnly';
import {DETAIL_TTL_MS, LIST_TTL_MS, SEARCH_TTL_MS} from './context';
import {listParams, loadCatalogList, loadCatalogSearch, loadMovieReleases, loadMovieTitle, movieImdbKey, movieListKey} from './movies';

let clock: FakeClock;

beforeEach(() => {
  resetServerState();
  clock = installFakeClock();
});

afterEach(() => {
  clock.restore();
  resetServerState();
});

function context(upstream: {fetch: typeof fetch}, budget = createFetchBudget()) {
  return {signal: new AbortController().signal, fetch: upstream.fetch, budget};
}

test('a catalog query becomes the v1 list request: limit 50, v1 parameter order, no rating filter at 0', () => {
  assert.deepEqual(listParams(DEFAULT_CATALOG_QUERY), {
    page: 1, limit: 50, query: undefined, quality: undefined, minimum_rating: undefined, genre: undefined, sort_by: 'date_added', order_by: 'desc',
  });
  assert.equal(movieListKey(listParams({genre: 'sci-fi', quality: '1080p.x265', minimumRating: 9, sort: 'peers', order: 'asc', page: 3}, 'tt0133093')),
    'catalog:movies?page=3&limit=50&query_term=tt0133093&quality=1080p.x265&minimum_rating=9&genre=sci-fi&sort_by=peers&order_by=asc');
});

test('discover serves the browse defaults and the genre rails from the YTS list with v1 filters', async () => {
  const upstream = createLoaderFetch();
  const list = await loadCatalogList(DEFAULT_CATALOG_QUERY, context(upstream));
  const rail = await loadCatalogList(genreRailQuery('sci-fi'), context(upstream));
  assert.deepEqual(upstream.urls, [
    `${MOVIES_BASE}list_movies.json?page=1&limit=50&sort_by=date_added&order_by=desc`,
    `${MOVIES_BASE}list_movies.json?page=1&limit=50&genre=sci-fi&sort_by=download_count&order_by=desc`,
  ]);
  assert.deepEqual(list.body.results.map((item) => item.id), [80691, 80689, 80688, 80687, 59406, 38130]);
  assert.equal(list.body.totalResults, 6);
  assert.equal(list.body.hasMore, false);
  assert.ok(rail.body.results.every((item) => item.genres.some((genre) => genre.slug === 'sci-fi')));
});

test('lists stay fresh for 300 s and then refresh from the source', async () => {
  const upstream = createLoaderFetch();
  await loadCatalogList(DEFAULT_CATALOG_QUERY, context(upstream));
  await clock.advance(LIST_TTL_MS - 1);
  assert.equal((await loadCatalogList(DEFAULT_CATALOG_QUERY, context(upstream))).source, 'memory');
  await clock.advance(2);
  assert.equal((await loadCatalogList(DEFAULT_CATALOG_QUERY, context(upstream))).source, 'upstream');
  assert.equal(upstream.urls.length, 2);
});

test('search sends the trimmed text or IMDb code as query_term with the filters and stays fresh for 60 s', async () => {
  const upstream = createLoaderFetch();
  const text = await loadCatalogSearch(' matrix  ', DEFAULT_CATALOG_QUERY, context(upstream));
  const code = await loadCatalogSearch('tt10838180', DEFAULT_CATALOG_QUERY, context(upstream));
  assert.equal(text.body.q, 'matrix');
  assert.deepEqual(text.body.results.map((item) => item.id), [59406, 38698, 38130, 26977]);
  assert.deepEqual(code.body.results.map((item) => item.key), ['movie:38698']);
  await clock.advance(SEARCH_TTL_MS + 1);
  assert.equal((await loadCatalogSearch('matrix', DEFAULT_CATALOG_QUERY, context(upstream))).source, 'upstream');
  assert.deepEqual(upstream.urls.map((url) => new URL(url).searchParams.get('query_term')), ['matrix', 'tt10838180', 'matrix']);
});

test('a movie title combines details and suggestions, and the releases reuse the same cached details', async () => {
  const upstream = createLoaderFetch();
  const budget = createFetchBudget();
  const title = await loadMovieTitle(38698, context(upstream, budget));
  const releases = await loadMovieReleases(38698, context(upstream, budget));
  assert.deepEqual(upstream.urls, [
    `${MOVIES_BASE}movie_suggestions.json?movie_id=38698`,
    `${MOVIES_BASE}movie_details.json?movie_id=38698&with_images=true&with_cast=true`,
  ]);
  assert.equal(budget.remaining, 38);
  assert.equal(title.body.title.imdbId, 'tt10838180');
  assert.equal(releases.source, 'memory');
  assert.deepEqual(releases.body.releases.map((release) => release.quality), ['720p', '1080p', '720p', '1080p', '2160p']);
  assert.deepEqual(metadataViolations([title.body, releases.body]), []);
  await clock.advance(DETAIL_TTL_MS + 1);
  assert.equal((await loadMovieReleases(38698, context(upstream, budget))).source, 'upstream');
});

test('loading details remembers the IMDb code for the availability key mapping', async () => {
  const upstream = createLoaderFetch();
  await loadMovieReleases(38698, context(upstream));
  const mapped = await cached(movieImdbKey(38698), 1, () => assert.fail('the mapping is already cached'));
  assert.deepEqual(mapped, {value: 'tt10838180', source: 'memory'});
});

test('More like this is left empty when suggestions fail, as v1 ignored their errors', async () => {
  const upstream = createLoaderFetch((url) => (url.includes('movie_suggestions') ? new Response('{}', {status: 500}) : null));
  const title = await loadMovieTitle(38698, context(upstream));
  assert.deepEqual(title.body.title.recommendations, []);
  assert.equal(title.body.title.id, 38698);
});

test('a title YTS reports as missing is not found and stays not found without another request', async () => {
  const upstream = createLoaderFetch();
  const missing = (error: unknown) => error instanceof UpstreamError && error.failure === 'not_found';
  await assert.rejects(loadMovieTitle(999999, context(upstream)), missing);
  await assert.rejects(loadMovieReleases(999999, context(upstream)), missing);
  assert.equal(upstream.urls.filter((url) => url.includes('movie_details')).length, 1);
});

test('list failures without a last good value surface as upstream failures', async () => {
  const upstream = createLoaderFetch(() => new Response('{"status":"error","status_message":"down"}', {status: 200}));
  await assert.rejects(loadCatalogList(DEFAULT_CATALOG_QUERY, context(upstream)), (error) =>
    error instanceof UpstreamError && error.failure === 'unavailable');
});
