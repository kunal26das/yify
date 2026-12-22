import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {createFetchBudget, FETCH_BUDGET, UpstreamError} from '@/server/http/upstream';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {resetServerState} from '@/server/testing/fetchStub';
import {createLoaderFetch, loaderRecording, MOVIES_BASE, RECORDED_MOVIES, SHOWS_BASE} from '@/server/testing/loaderRecordings';
import {recordingResponse} from '@/server/sources/fixtures/fixtureFetch';
import {
  HERO_PARAMS,
  HERO_SIZE,
  HOME_ASSEMBLY_MS,
  loadCatalogHome,
  MAX_SHELF_PAGES,
  MIN_SHELF_MOVIES,
  selectHero,
  selectShelves,
  SHELF_PLANS,
  shelfParams,
} from './home';
import type {ShelfPlan, ShelfState} from './home';
import {movieListKey} from './movies';

let clock: FakeClock;

beforeEach(() => {
  resetServerState();
  clock = installFakeClock();
});

afterEach(() => {
  clock.restore();
  resetServerState();
});

const LIST = `${MOVIES_BASE}list_movies.json?`;
const TEMPLATE = RECORDED_MOVIES.get(80691) as Record<string, unknown>;

function summaries(...ids: number[]) {
  return ids.map((id) => ({id}));
}

function plan(id: ShelfPlan['id'], size: number): ShelfPlan {
  return {id, kind: 'posters', size, query: {sort_by: 'rating', order_by: 'desc'}};
}

function loaded(ids: number[], pages = 1, hasMore = true): ShelfState {
  return {status: 'loaded', movies: summaries(...ids) as ShelfState['movies'], pages, hasMore};
}

function listBody(movies: unknown[], movieCount: number, page: number) {
  return JSON.stringify({status: 'ok', status_message: 'Query was successful',
    data: {movie_count: movieCount, limit: 50, page_number: page, movies}, '@meta': {api_version: 2, execution_time: '0 ms'}});
}

test('home follows the v1 shelves: hero query, then Just Added, Top 10, 4K, Critically Acclaimed and Loved by Viewers', () => {
  assert.deepEqual(HERO_PARAMS, {page: 1, limit: 10, minimum_rating: 6, sort_by: 'date_added', order_by: 'desc'});
  assert.deepEqual(SHELF_PLANS.map((shelf) => [shelf.id, shelf.kind, shelf.size, movieListKey(shelfParams(shelf, 1))]), [
    ['just-added', 'landscape', 20, 'catalog:movies?page=1&limit=50&sort_by=date_added&order_by=desc'],
    ['top-10', 'ranked', 10, 'catalog:movies?page=1&limit=50&sort_by=download_count&order_by=desc'],
    ['uhd', 'posters', 20, 'catalog:movies?page=1&limit=50&quality=2160p&sort_by=download_count&order_by=desc'],
    ['top-rated', 'posters', 20, 'catalog:movies?page=1&limit=50&minimum_rating=7&sort_by=rating&order_by=desc'],
    ['loved', 'posters', 20, 'catalog:movies?page=1&limit=50&sort_by=like_count&order_by=desc'],
  ]);
  assert.equal(MIN_SHELF_MOVIES, 5);
  assert.equal(MAX_SHELF_PAGES, 5);
});

test('shelves skip the hero and every title an earlier shelf shows, up to their size', () => {
  const plans = [plan('just-added', 3), plan('top-10', 2), plan('uhd', 5)];
  const {items, thin} = selectShelves([1], plans, [loaded([1, 2, 3, 4, 5], 1, false), loaded([2, 6, 3, 7, 8], 1, false), loaded([6, 9], 1, false)]);
  assert.deepEqual(items.map((shelf) => shelf.map((movie) => movie.id)), [[2, 3, 4], [6, 7], [9]]);
  assert.deepEqual(thin, []);
});

test('a shelf showing fewer than 5 titles asks for its next page until it is exhausted or reaches page 5', () => {
  const plans = [plan('just-added', 20), plan('top-10', 20), plan('uhd', 20), plan('top-rated', 20), plan('loved', 20)];
  const {thin, items} = selectShelves([1, 2], plans, [
    loaded([1, 2, 3], 1, true),
    loaded([4, 5, 6], 2, false),
    loaded([7, 8], MAX_SHELF_PAGES, true),
    {status: 'failed', movies: [], pages: 0, hasMore: true},
    loaded([3, 4, 9, 10, 11, 12, 13], 1, true),
  ]);
  assert.deepEqual(thin, [0]);
  assert.deepEqual(items.map((shelf) => shelf.map((movie) => movie.id)), [[3], [4, 5, 6], [7, 8], [], [9, 10, 11, 12, 13]]);
});

test('a thin shelf still claims its visible titles, so later shelves skip them as v1 did', () => {
  const plans = [plan('just-added', 20), plan('top-10', 20)];
  const {items, thin} = selectShelves([], plans, [loaded([1, 2], 1, true), loaded([1, 2, 3, 4, 5, 6, 7], 1, true)]);
  assert.deepEqual(items.map((shelf) => shelf.map((movie) => movie.id)), [[1, 2], [3, 4, 5, 6, 7]]);
  assert.deepEqual(thin, [0]);
});

function entity(id: number, backgroundImageUrl?: string) {
  return {
    id, imdbCode: '', title: `Title ${id}`, titleLong: '', year: 2020, rating: 7, runtimeMinutes: 0, genres: [], summary: '', language: 'en', mpaRating: '',
    posterUrls: [], backgroundImageUrl,
  };
}

test('the hero keeps titles with a backdrop and falls back to every title when none has one', () => {
  const art = 'https://img.example.org/a/background.jpg';
  assert.deepEqual(selectHero([entity(1, art), entity(2), entity(3, art)]).map((item) => item.id), [1, 3]);
  assert.deepEqual(selectHero([entity(4), entity(5)]).map((item) => item.id), [4, 5]);
  assert.equal(selectHero(Array.from({length: 12}, (_, index) => entity(index + 1, art))).length, HERO_SIZE);
  assert.equal(HERO_SIZE, 10);
});

test('home assembles from six YTS lists, one EZTV page and the thin shelf follow-up, then serves itself from memory', async () => {
  const upstream = createLoaderFetch();
  const budget = createFetchBudget();
  const first = await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch, budget});
  assert.equal(first.pending, false);
  assert.equal(first.source, 'upstream');
  assert.deepEqual(upstream.urls.map((url) => url.replace(LIST, 'list?').replace(SHOWS_BASE, 'shows/')).sort(), [
    'list?page=1&limit=10&minimum_rating=6&sort_by=date_added&order_by=desc',
    'list?page=1&limit=50&minimum_rating=7&sort_by=rating&order_by=desc',
    'list?page=1&limit=50&quality=2160p&sort_by=download_count&order_by=desc',
    'list?page=1&limit=50&sort_by=date_added&order_by=desc',
    'list?page=1&limit=50&sort_by=download_count&order_by=desc',
    'list?page=1&limit=50&sort_by=like_count&order_by=desc',
    'list?page=2&limit=50&sort_by=download_count&order_by=desc',
    'shows/get-torrents?page=1&limit=50',
  ]);
  assert.equal(budget.remaining, FETCH_BUDGET - 8);
  assert.deepEqual(first.body.rails.map((rail) => rail.id), ['just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved']);
  const second = await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch, budget});
  assert.equal(second.source, 'memory');
  assert.equal(upstream.urls.length, 8);
  assert.deepEqual(second.body, first.body);
});

test('the worst case home stays within the fetch budget: 1 hero list, 5 shelves of 5 pages and 1 EZTV page', async () => {
  let next = 1_000_000;
  const upstream = createLoaderFetch((url) => {
    if (!url.startsWith(LIST) || url.includes('limit=10')) return null;
    const page = Number(new URL(url).searchParams.get('page'));
    next += 1;
    return new Response(listBody([{...TEMPLATE, id: next}], 100_000, page), {status: 200, headers: {'Content-Type': 'application/json'}});
  });
  const budget = createFetchBudget();
  const home = await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch, budget});
  const worst = 1 + SHELF_PLANS.length * MAX_SHELF_PAGES + 1;
  assert.equal(worst, 27);
  assert.equal(upstream.urls.length, worst);
  assert.equal(FETCH_BUDGET - budget.remaining, worst);
  assert.ok(worst <= FETCH_BUDGET);
  assert.equal(home.pending, false);
  for (const rail of home.body.rails.filter((item) => item.kind !== 'shows')) assert.equal(rail.items.length, MAX_SHELF_PAGES);
});

test('home answers without the hero or failed shelves, and fails only when the hero and at least four rails fail', async () => {
  const failing = (pattern: RegExp) => createLoaderFetch((url) => (pattern.test(url) ? new Response('down', {status: 404}) : null));
  const heroless = await loadCatalogHome({signal: new AbortController().signal, fetch: failing(/limit=10&/).fetch});
  assert.deepEqual(heroless.body.hero, []);
  assert.equal(heroless.body.rails.length, 6);
  resetServerState();
  const partial = await loadCatalogHome({signal: new AbortController().signal, fetch: failing(/limit=10&|like_count|rating&order|2160p/).fetch});
  assert.deepEqual(partial.body.rails.map((rail) => rail.id), ['just-added', 'latest-episodes', 'top-10']);
  resetServerState();
  await assert.rejects(loadCatalogHome({signal: new AbortController().signal, fetch: failing(/limit=10&|like_count|rating&order|2160p|get-torrents/).fetch}),
    (error) => error instanceof UpstreamError && error.failure === 'unavailable');
});

test('a slow source is left out at the assembly cutoff and marks home as pending', async () => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const upstream = createLoaderFetch(async (url) => {
    if (!url.includes('like_count')) return null;
    await held;
    const entry = loaderRecording(url);
    assert.ok(entry !== undefined);
    return recordingResponse(entry);
  });
  const assembling = loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch});
  await clock.advance(HOME_ASSEMBLY_MS);
  const home = await assembling;
  assert.equal(home.pending, true);
  assert.deepEqual(home.body.rails.map((rail) => rail.id), ['just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated']);
  release();
  await clock.advance(0);
});
