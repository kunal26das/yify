import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import type {ShowSummary} from '@/core/domain/catalog';
import {MAX_SHELF_PAGES, MIN_SHELF_MOVIES} from '@/core/domain/catalog';
import {createFetchBudget, FETCH_BUDGET, UpstreamError} from '@/server/http/upstream';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {FetchStub} from '@/server/testing/fetchStub';
import {resetServerState, stubFetch} from '@/server/testing/fetchStub';
import {createLoaderFetch, loaderRecording, MOVIES_BASE, RECORDED_MOVIES, SHOWS_BASE} from '@/server/testing/loaderRecordings';
import {tmdbFixtures} from '@/server/testing/upstreams';
import {recordingResponse} from '@/server/sources/fixtures/fixtureFetch';
import {
  HERO_PARAMS,
  HERO_SIZE,
  HOME_ASSEMBLY_MS,
  LATEST_EPISODES_SIZE,
  loadCatalogHome,
  MAX_EMPTY_EPISODE_PAGES,
  selectHero,
  selectShelves,
  SHELF_PLANS,
  shelfParams,
} from './home';
import type {ShelfPlan, ShelfState} from './home';
import {movieListKey} from './movies';

let clock: FakeClock;
let tmdb: FetchStub;
let tmdbOverride: ((request: Request) => Response | Promise<Response> | null) | null = null;

beforeEach(() => {
  resetServerState();
  clock = installFakeClock();
  tmdbOverride = null;
  tmdb = stubFetch((request) => {
    if (new URL(request.url).hostname !== 'api.themoviedb.org') throw new TypeError(`the home loader reached ${request.url} outside its catalog fetch`);
    return tmdbOverride?.(request) ?? tmdbFixtures(request);
  });
});

afterEach(() => {
  tmdb.restore();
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

const TORRENTS = `${SHOWS_BASE}get-torrents?page=`;
const RECORDED_TORRENTS = (loaderRecording(`${TORRENTS}1&limit=50`)?.json as {torrents: Record<string, unknown>[]}).torrents;
const UNLINKED_TORRENTS = RECORDED_TORRENTS.map((torrent) => ({...torrent, imdb_id: '0'}));

function torrentPage(url: string): number | null {
  if (!url.startsWith(TORRENTS) || url.includes('imdb_id=')) return null;
  return Number(new URL(url).searchParams.get('page'));
}

function torrentsBody(page: number, torrents: unknown[]): Response {
  return new Response(JSON.stringify({torrents_count: 5000, limit: 50, page, torrents}), {status: 200, headers: {'Content-Type': 'application/json'}});
}

function episodesOf(home: {body: {rails: {id: string; items: unknown[]}[]}}): ShowSummary[] {
  return (home.body.rails.find((rail) => rail.id === 'latest-episodes')?.items ?? []) as ShowSummary[];
}

function tmdbPaths(): string[] {
  return tmdb.urls.map((url) => new URL(url).pathname.replace(/^\/3/, ''));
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

test('the hero query and the first five shelves are the ones recorded from v1 homeShelves.ts', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const v1 = JSON.parse(readFileSync(join(root, 'tests/contracts/v1-home/goldens.json'), 'utf8'));
  assert.deepEqual(HERO_PARAMS, {page: 1, limit: v1.heroLimit, ...v1.heroQuery});
  assert.deepEqual(
    SHELF_PLANS.map((shelf) => ({key: shelf.id, limit: shelf.size, query: shelf.query, pageSize: shelfParams(shelf, 1).limit})),
    v1.shelves.slice(0, SHELF_PLANS.length).map((shelf: {key: string; limit: number; query: object}) => ({key: shelf.key, limit: shelf.limit, query: shelf.query, pageSize: v1.apiMaxLimit})),
  );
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

test('home assembles from six YTS lists, one EZTV page, the thin shelf follow-up and one TMDB find per show, then serves itself from memory', async () => {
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
  const shows = episodesOf(first);
  assert.equal(shows.length, 7);
  assert.deepEqual(tmdbPaths().sort(), shows.map((show) => `/find/${show.imdbId}`).sort());
  assert.equal(budget.remaining, FETCH_BUDGET - 8 - shows.length);
  assert.deepEqual(first.body.rails.map((rail) => rail.id), ['just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved']);
  const second = await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch, budget});
  assert.equal(second.source, 'memory');
  assert.equal(upstream.urls.length, 8);
  assert.equal(tmdb.urls.length, shows.length);
  assert.deepEqual(second.body, first.body);
});

test('the worst case home stays within the fetch budget: shelves of 5 pages and 12 skipped EZTV pages leave one fetch for the TMDB finds', async () => {
  let next = 1_000_000;
  const upstream = createLoaderFetch((url) => {
    const torrents = torrentPage(url);
    if (torrents !== null) return torrentsBody(torrents, torrents > MAX_EMPTY_EPISODE_PAGES ? RECORDED_TORRENTS : UNLINKED_TORRENTS);
    if (!url.startsWith(LIST) || url.includes('limit=10')) return null;
    const page = Number(new URL(url).searchParams.get('page'));
    next += 1;
    return new Response(listBody([{...TEMPLATE, id: next}], 100_000, page), {status: 200, headers: {'Content-Type': 'application/json'}});
  });
  const budget = createFetchBudget();
  const home = await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch, budget});
  const catalog = 1 + SHELF_PLANS.length * MAX_SHELF_PAGES + 1 + MAX_EMPTY_EPISODE_PAGES;
  assert.equal(catalog, 39);
  assert.equal(upstream.urls.length, catalog);
  assert.equal(tmdb.urls.length, FETCH_BUDGET - catalog);
  assert.equal(budget.remaining, 0);
  assert.equal(home.pending, false);
  for (const rail of home.body.rails.filter((item) => item.kind !== 'shows')) assert.equal(rail.items.length, MAX_SHELF_PAGES);
  assert.equal(episodesOf(home).length, 7);
});

test('the Latest episodes strip skips empty EZTV pages, as v1 did, and keeps the first page that has shows', async () => {
  const upstream = createLoaderFetch((url) => {
    const page = torrentPage(url);
    if (page === null) return null;
    return torrentsBody(page, page < 4 ? UNLINKED_TORRENTS : RECORDED_TORRENTS);
  });
  const home = await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch});
  assert.deepEqual(upstream.urls.map(torrentPage).filter((page) => page !== null), [1, 2, 3, 4]);
  assert.deepEqual(episodesOf(home).map((show) => show.key), ['tv:9100001', 'tv:9100002', 'tv:9100003', 'tv:9100004', 'tv:9100005', 'tv:9100006', 'tv:910001']);
  assert.equal(home.pending, false);
});

test('the strip gives up after 12 empty pages after the first, or at the first page without releases, and leaves the rail out', async () => {
  const endless = createLoaderFetch((url) => {
    const page = torrentPage(url);
    return page === null ? null : torrentsBody(page, UNLINKED_TORRENTS);
  });
  const empty = await loadCatalogHome({signal: new AbortController().signal, fetch: endless.fetch});
  assert.equal(endless.urls.filter((url) => torrentPage(url) !== null).length, 1 + MAX_EMPTY_EPISODE_PAGES);
  assert.equal(empty.body.rails.some((rail) => rail.id === 'latest-episodes'), false);
  resetServerState();
  const finished = createLoaderFetch((url) => {
    const page = torrentPage(url);
    if (page === null) return null;
    return torrentsBody(page, page === 1 ? UNLINKED_TORRENTS : []);
  });
  const ended = await loadCatalogHome({signal: new AbortController().signal, fetch: finished.fetch});
  assert.deepEqual(finished.urls.map(torrentPage).filter((page) => page !== null), [1, 2]);
  assert.equal(ended.body.rails.some((rail) => rail.id === 'latest-episodes'), false);
  assert.equal(tmdb.urls.length, 0);
});

test('TMDB find names the shows and gives them a poster, then a backdrop, and a show TMDB does not know keeps its EZTV name and screenshot', async () => {
  const decorated: Readonly<Record<string, {title: string; slug: string; thumbnailPath: string}>> = {
    'tv:944947': {title: 'Game of Thrones', slug: 'game-of-thrones', thumbnailPath: '/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg'},
    'tv:910001': {title: 'Lantern Street', slug: 'lantern-street', thumbnailPath: '/fixtureLanternStreetPoster.jpg'},
  };
  const known = RECORDED_TORRENTS.map((torrent, index) => (index === 0 ? {...torrent, imdb_id: '0944947'} : torrent));
  const upstream = createLoaderFetch((url) => {
    const page = torrentPage(url);
    return page === null ? null : torrentsBody(page, page === 1 ? known : []);
  });
  tmdbOverride = () => new Response('{}', {status: 500});
  const failed = await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch});
  const plain = episodesOf(failed);
  assert.equal(failed.body.rails.length, 6);
  assert.ok(plain.some((show) => show.key === 'tv:944947' && show.title !== 'Game of Thrones'));
  resetServerState();
  tmdbOverride = null;
  const shows = episodesOf(await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch}));
  assert.deepEqual(shows.map((show) => show.key), plain.map((show) => show.key));
  assert.ok(shows.length <= LATEST_EPISODES_SIZE);
  assert.ok(shows.some((show) => show.key === 'tv:910001') && shows.some((show) => !(show.key in decorated)));
  for (const [index, show] of shows.entries()) assert.deepEqual(show, {...plain[index], ...decorated[show.key]});
  resetServerState();
  tmdbOverride = (request) => (request.url.includes('/find/tt0944947')
    ? new Response(JSON.stringify({movie_results: [], tv_results: [{id: 1399, name: 'Game of Thrones', backdrop_path: '/zZqpAXxVSBtxV9qPBcscfXBcL2w.jpg'}]}), {status: 200, headers: {'Content-Type': 'application/json'}})
    : null);
  const backdrop = episodesOf(await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch})).find((show) => show.key === 'tv:944947');
  assert.equal(backdrop?.thumbnailPath, '/zZqpAXxVSBtxV9qPBcscfXBcL2w.jpg');
  resetServerState();
  tmdbOverride = (request) => (request.url.includes('/find/tt0944947')
    ? new Response(JSON.stringify({movie_results: [], tv_results: [{id: 1399, name: 'Game of Thrones'}]}), {status: 200, headers: {'Content-Type': 'application/json'}})
    : null);
  const imageless = episodesOf(await loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch})).find((show) => show.key === 'tv:944947');
  assert.deepEqual(imageless, plain.find((show) => show.key === 'tv:944947'));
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
  assert.equal(tmdb.urls.length, 0);
  release();
  await clock.advance(0);
});

test('a TMDB find that never answers leaves the strip with its EZTV names and does not hold home past the cutoff', async () => {
  tmdbOverride = (request) => new Promise<Response>((_resolve, reject) => {
    request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true});
  });
  const upstream = createLoaderFetch();
  const assembling = loadCatalogHome({signal: new AbortController().signal, fetch: upstream.fetch});
  await clock.advance(HOME_ASSEMBLY_MS);
  const home = await assembling;
  assert.equal(home.pending, false);
  assert.deepEqual(episodesOf(home).map((show) => show.title), ['Harbor Lights', 'The Quiet Orchard', 'Signal Coast', 'Paper Moons', 'Northbound', 'Glass Harbor Files', 'Lantern Street']);
  assert.equal(tmdb.urls.length, 7);
});
