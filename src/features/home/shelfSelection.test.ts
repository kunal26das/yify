import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import type {CatalogHomeResponse, MovieSummary} from '@/core/domain/catalog';
import {MAX_SHELF_PAGES, MIN_SHELF_MOVIES} from '@/core/domain/catalog';
import {SELECTION_CASES} from '../../../tests/contracts/v1-home/cases.mts';
import type {HomeShelf, ShelfId} from './homeSections';
import {HOME_SHELVES} from './homeSections';
import type {PageRequest, PageResult, ShelfState} from './shelfSelection';
import {createShelfSelector, discoverShelfState, homeShelfState, planShelfPages} from './shelfSelection';

interface CaseShelf {
  key: string;
  limit: number;
  movies: number[];
  status: ShelfState['status'];
  page: number;
  hasMore: boolean;
}

interface GoldenStep {
  shelves: {key: string; ids: number[]; status: string; needsRequest: boolean}[];
  needsMore: {key: string; next: number}[];
}

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const goldens = JSON.parse(readFileSync(join(ROOT, 'tests/contracts/v1-home/goldens.json'), 'utf8')) as {minShelfMovies: number; selection: {name: string; steps: GoldenStep[]}[]};

const MOVIES = new Map<number, MovieSummary>();

function movie(id: number): MovieSummary {
  let summary = MOVIES.get(id);
  if (summary === undefined) {
    summary = {
      key: `movie:${id}`, type: 'movie', id, slug: `movie-${id}`, title: `Movie ${id}`, originalTitle: `Movie ${id}`, year: 2026, releaseDate: null,
      overview: '', posterPath: null, backdropPath: null, rating: 7, voteCount: null, genres: [], originalLanguage: 'en',
    };
    MOVIES.set(id, summary);
  }
  return summary;
}

function state(shelf: CaseShelf): ShelfState {
  return {id: shelf.key as ShelfId, size: shelf.limit, movies: shelf.movies.map(movie), status: shelf.status, page: shelf.page, hasMore: shelf.hasMore};
}

function shelfOf(id: ShelfId) {
  const shelf = HOME_SHELVES.find((candidate) => candidate.id === id);
  assert.ok(shelf);
  return shelf;
}

function page(ids: number[], hasMore: boolean, status: PageResult['status'] = 'success'): PageResult {
  return {status, movies: ids.map(movie), hasMore};
}

test('the thresholds are v1: five titles make a shelf, and a thin shelf reads at most five pages', () => {
  assert.equal(MIN_SHELF_MOVIES, goldens.minShelfMovies);
  assert.equal(MAX_SHELF_PAGES, 5);
});

test('every v1 selection golden replays: de-duplication across hero, shelves and genre rails, thin pages and statuses', () => {
  assert.deepEqual(goldens.selection.map((entry) => entry.name), SELECTION_CASES.map((entry) => entry.name));
  SELECTION_CASES.forEach((testCase, index) => {
    const select = createShelfSelector();
    testCase.steps.forEach((step, stepIndex) => {
      const result = select(step.shelves.map((shelf) => state(shelf as CaseShelf)), step.hero);
      const actual: GoldenStep = {
        shelves: result.shelves.map((shelf) => ({key: shelf.id, ids: shelf.movies.map((item) => item.id), status: shelf.status, needsRequest: shelf.needsRequest})),
        needsMore: result.needsMore.map((request) => ({key: request.id, next: request.next})),
      };
      assert.deepEqual(actual, goldens.selection[index].steps[stepIndex], `${testCase.name}, step ${stepIndex}`);
    });
  });
});

test('unchanged shelves keep their identity between selections so rails do not re-render', () => {
  const select = createShelfSelector();
  const first = select([state({key: 'just-added', limit: 3, movies: [1, 2, 3, 4], status: 'loaded', page: 1, hasMore: false})], []);
  const second = select([state({key: 'just-added', limit: 3, movies: [1, 2, 3, 4], status: 'loaded', page: 1, hasMore: false})], []);
  assert.equal(second.shelves[0], first.shelves[0]);
  const third = select([state({key: 'just-added', limit: 3, movies: [1, 2, 3, 4], status: 'loaded', page: 1, hasMore: false})], [2]);
  assert.notEqual(third.shelves[0], first.shelves[0]);
  assert.deepEqual(third.shelves[0].movies.map((item) => item.id), [1, 3, 4]);
});

test('the home response fills the first five shelves; before it arrives they load', () => {
  const justAdded = shelfOf('just-added');
  assert.deepEqual(homeShelfState(justAdded, undefined), {id: 'just-added', size: 20, movies: [], status: 'loading', page: 0, hasMore: true});
  const home: CatalogHomeResponse = {v: 2, generatedAt: 'now', hero: [], rails: [{id: 'just-added', kind: 'landscape', items: [movie(1), movie(2)]}]};
  assert.deepEqual(homeShelfState(justAdded, home), {id: 'just-added', size: 20, movies: [movie(1), movie(2)], status: 'loaded', page: 1, hasMore: false});
  assert.deepEqual(homeShelfState(shelfOf('loved'), home).movies, []);
});

test('a genre rail joins its discover pages in order, dropping repeats, and reports the first failure', () => {
  const action = shelfOf('genre-action');
  assert.deepEqual(discoverShelfState(action, []), {id: 'genre-action', size: 20, movies: [], status: 'idle', page: 0, hasMore: true});
  const loading = discoverShelfState(action, [page([], true, 'pending')]);
  assert.equal(loading.status, 'loading');
  const joined = discoverShelfState(action, [page([1, 2, 3], true), page([3, 4], false)]);
  assert.deepEqual(joined.movies.map((item) => item.id), [1, 2, 3, 4]);
  assert.deepEqual([joined.status, joined.page, joined.hasMore], ['loaded', 2, false]);
  const second = discoverShelfState(action, [page([1, 2], true), page([], true, 'pending')]);
  assert.deepEqual([second.status, second.page, second.hasMore, second.movies.length], ['loading', 1, true, 2]);
  const failed = discoverShelfState(action, [page([1, 2], true), page([], true, 'error')]);
  assert.deepEqual([failed.status, failed.page], ['error', 1]);
});

function ids(from: number, count: number): number[] {
  return Array.from({length: count}, (_, index) => from + index);
}

function homeResponse(heroIds: number[], railIds: Partial<Record<ShelfId, number[]>> = {}): CatalogHomeResponse {
  return {
    v: 2,
    generatedAt: 'now',
    hero: heroIds.map((id) => ({...movie(id), trailer: null})),
    rails: Object.entries(railIds).map(([id, items]) => ({id, kind: 'poster', items: (items ?? []).map(movie)})) as CatalogHomeResponse['rails'],
  };
}

function lookupFrom(pages: Record<string, PageResult>) {
  return (shelf: HomeShelf, number: number): PageResult => pages[`${shelf.id}:${number}`] ?? {status: 'pending', movies: [], hasMore: true};
}

function planned(requests: PageRequest[]): string[] {
  return requests.map((request) => `${request.shelf.id}:${request.page}`);
}

test('unchanged selections keep their identity, so Home does not rebuild its sections', () => {
  const select = createShelfSelector();
  const shelves = () => [state({key: 'just-added', limit: 3, movies: [1, 2, 3], status: 'loaded', page: 1, hasMore: false})];
  const first = select(shelves(), []);
  assert.equal(select(shelves(), []), first);
  assert.notEqual(select(shelves(), [1]), first);
});

test('genre rails ask for their first page only once they are near the viewport, one request at a time in shelf order', () => {
  const home = homeResponse([1], {'just-added': ids(100, 20)});
  const full = (from: number): PageResult => page(ids(from, 20), true);
  assert.deepEqual(planShelfPages(undefined, () => true, lookupFrom({})), []);
  assert.deepEqual(planShelfPages(home, () => false, lookupFrom({})), []);
  const near = new Set<ShelfId>(['genre-action', 'genre-adventure']);
  const reached = (id: ShelfId) => near.has(id);
  assert.deepEqual(planned(planShelfPages(home, reached, lookupFrom({}))), ['genre-action:1']);
  assert.deepEqual(planned(planShelfPages(home, reached, lookupFrom({'genre-action:1': full(200)}))), ['genre-action:1', 'genre-adventure:1']);
  assert.deepEqual(planned(planShelfPages(home, reached, lookupFrom({'genre-action:1': full(200), 'genre-adventure:1': full(300)}))), ['genre-action:1', 'genre-adventure:1']);
  assert.deepEqual(planned(planShelfPages(home, reached, lookupFrom({'genre-action:1': page([], false, 'error')}))), ['genre-action:1', 'genre-adventure:1']);
});

test('thin genre rails read their next page before rails further down, never past page five, skipping titles shown above', () => {
  const reached = (id: ShelfId) => id === 'genre-action' || id === 'genre-adventure';
  const home = homeResponse([1, 2], {'just-added': [3, 4, 5]});
  const echo = page([1, 2, 3, 6, 7, 8], true);
  assert.deepEqual(planned(planShelfPages(home, reached, lookupFrom({'genre-action:1': echo}))), ['genre-action:1', 'genre-action:2']);
  const thin: Record<string, PageResult> = {};
  for (let number = 1; number <= MAX_SHELF_PAGES; number += 1) thin[`genre-action:${number}`] = page([1000 + number], true);
  assert.deepEqual(planned(planShelfPages(home, reached, lookupFrom(thin))), [
    'genre-action:1', 'genre-action:2', 'genre-action:3', 'genre-action:4', 'genre-action:5', 'genre-adventure:1',
  ]);
  const exhausted = page([10, 11], false);
  assert.deepEqual(planned(planShelfPages(home, reached, lookupFrom({'genre-action:1': exhausted}))), ['genre-action:1', 'genre-adventure:1']);
  const claimed = {'genre-action:1': page(ids(10, 20), true), 'genre-adventure:1': page(ids(10, 24), true)};
  assert.deepEqual(planned(planShelfPages(home, reached, lookupFrom(claimed))), ['genre-action:1', 'genre-adventure:1', 'genre-adventure:2']);
});
