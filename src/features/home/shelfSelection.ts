import type {CatalogHomeResponse, MovieSummary} from '@/core/domain/catalog';
import {MAX_SHELF_PAGES, MIN_SHELF_MOVIES} from '@/core/domain/catalog';
import type {HomeShelf, ShelfId} from './homeSections';
import {HOME_SHELVES} from './homeSections';

export type ShelfStatus = 'idle' | 'loading' | 'loaded' | 'empty' | 'error';

export interface ShelfState {
  id: ShelfId;
  size: number;
  movies: readonly MovieSummary[];
  status: Exclude<ShelfStatus, 'empty'>;
  page: number;
  hasMore: boolean;
}

export interface VisibleShelf {
  id: ShelfId;
  movies: readonly MovieSummary[];
  status: ShelfStatus;
  page: number;
  needsRequest: boolean;
}

export interface ShelfRequest {
  id: ShelfId;
  next: number;
}

export interface ShelfSelection {
  shelves: readonly VisibleShelf[];
  needsMore: readonly ShelfRequest[];
}

export interface PageResult {
  status: 'pending' | 'success' | 'error';
  movies: readonly MovieSummary[];
  hasMore: boolean;
}

export type ShelfSelector = (shelves: readonly ShelfState[], heroIds: readonly number[]) => ShelfSelection;

export function homeShelfState(shelf: HomeShelf, home: CatalogHomeResponse | undefined): ShelfState {
  if (home === undefined) return {id: shelf.id, size: shelf.size, movies: [], status: 'loading', page: 0, hasMore: true};
  const rail = home.rails.find((candidate) => candidate.id === shelf.id);
  const movies = rail === undefined || rail.id === 'latest-episodes' ? [] : rail.items;
  return {id: shelf.id, size: shelf.size, movies, status: 'loaded', page: 1, hasMore: false};
}

export function discoverShelfState(shelf: HomeShelf, pages: readonly PageResult[]): ShelfState {
  const base = {id: shelf.id, size: shelf.size};
  if (pages.length === 0) return {...base, movies: [], status: 'idle', page: 0, hasMore: true};
  const seen = new Set<number>();
  const movies: MovieSummary[] = [];
  let loaded = 0;
  let hasMore = true;
  for (const page of pages) {
    if (page.status !== 'success') break;
    loaded += 1;
    hasMore = page.hasMore;
    for (const movie of page.movies) {
      if (seen.has(movie.id)) continue;
      seen.add(movie.id);
      movies.push(movie);
    }
  }
  const failed = pages.some((page) => page.status === 'error');
  const status = failed ? 'error' : loaded === pages.length ? 'loaded' : 'loading';
  return {...base, movies, status, page: loaded, hasMore};
}

function sameMovies(a: readonly MovieSummary[], b: readonly MovieSummary[]): boolean {
  return a.length === b.length && a.every((movie, index) => movie === b[index]);
}

export function pickVisible(movies: readonly MovieSummary[], size: number, seen: ReadonlySet<number>): MovieSummary[] {
  const visible: MovieSummary[] = [];
  for (const movie of movies) {
    if (visible.length >= size) break;
    if (!seen.has(movie.id)) visible.push(movie);
  }
  return visible;
}

export function isThin(shelf: ShelfState, visible: number): boolean {
  const exhausted = !shelf.hasMore || shelf.page >= MAX_SHELF_PAGES;
  return shelf.status === 'loaded' && visible < MIN_SHELF_MOVIES && !exhausted;
}

function sameSelection(previous: ShelfSelection | null, shelves: readonly VisibleShelf[], needsMore: readonly ShelfRequest[]): previous is ShelfSelection {
  return previous !== null
    && previous.shelves.length === shelves.length
    && previous.shelves.every((shelf, index) => shelf === shelves[index])
    && previous.needsMore.length === needsMore.length
    && previous.needsMore.every((request, index) => request.id === needsMore[index].id && request.next === needsMore[index].next);
}

export function createShelfSelector(): ShelfSelector {
  let previous = new Map<ShelfId, VisibleShelf>();
  let last: ShelfSelection | null = null;
  return (shelves, heroIds) => {
    const seen = new Set<number>(heroIds);
    const needsMore: ShelfRequest[] = [];
    const selected = new Map<ShelfId, VisibleShelf>();
    let aboveSettled = true;
    const visibleShelves = shelves.map((shelf) => {
      const visible = pickVisible(shelf.movies, shelf.size, seen);
      for (const movie of visible) seen.add(movie.id);
      const thin = isThin(shelf, visible.length);
      const own: ShelfStatus = shelf.status === 'loaded' ? (thin ? 'loading' : visible.length === 0 ? 'empty' : 'loaded') : shelf.status;
      if (thin && shelf.page > 0) needsMore.push({id: shelf.id, next: shelf.page + 1});
      const status: ShelfStatus = own === 'error' || aboveSettled ? own : 'loading';
      aboveSettled = aboveSettled && (own === 'loaded' || own === 'empty' || own === 'error');
      const needsRequest = shelf.status === 'idle';
      const old = previous.get(shelf.id);
      const result = old !== undefined && old.status === status && old.page === shelf.page && old.needsRequest === needsRequest && sameMovies(old.movies, visible)
        ? old
        : {id: shelf.id, movies: visible, status, page: shelf.page, needsRequest};
      selected.set(shelf.id, result);
      return result;
    });
    previous = selected;
    if (sameSelection(last, visibleShelves, needsMore)) return last;
    last = {shelves: visibleShelves, needsMore};
    return last;
  };
}

export interface PageRequest {
  shelf: HomeShelf;
  page: number;
}

export type PageLookup = (shelf: HomeShelf, page: number) => PageResult;

export function planShelfPages(
  home: CatalogHomeResponse | undefined,
  reached: (id: ShelfId) => boolean,
  lookup: PageLookup,
): PageRequest[] {
  const requests: PageRequest[] = [];
  if (home === undefined) return requests;
  const seen = new Set<number>(home.hero.map((item) => item.id));
  for (const shelf of HOME_SHELVES) {
    if (shelf.source === 'home') {
      const state = homeShelfState(shelf, home);
      for (const movie of pickVisible(state.movies, state.size, seen)) seen.add(movie.id);
      continue;
    }
    if (!reached(shelf.id)) continue;
    const pages: PageResult[] = [];
    for (let page = 1; page <= MAX_SHELF_PAGES; page += 1) {
      requests.push({shelf, page});
      const result = lookup(shelf, page);
      if (result.status === 'pending') return requests;
      pages.push(result);
      if (result.status === 'error') break;
      const state = discoverShelfState(shelf, pages);
      if (!isThin(state, pickVisible(state.movies, state.size, seen).length)) break;
    }
    const state = discoverShelfState(shelf, pages);
    for (const movie of pickVisible(state.movies, state.size, seen)) seen.add(movie.id);
  }
  return requests;
}
