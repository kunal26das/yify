import type {CatalogHeroItem, CatalogHomeResponse, CatalogRail, MovieRailId, MovieSummary, ShowSummary} from '@/core/domain/catalog';
import {CATALOG_PAGE_SIZE, MAX_SHELF_PAGES, MIN_SHELF_MOVIES} from '@/core/domain/catalog';
import {clock} from '@/server/http/clock';
import type {Cached, CachedSource} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import {startCutoff} from '@/server/http/pool';
import {UpstreamError} from '@/server/http/upstream';
import type {ListMoviesParams, ListMoviesResult, Movie} from '@/server/sources/types/movie';
import {findTitle} from '@/server/tmdb/find';
import type {CatalogContext} from './context';
import {LIST_TTL_MS} from './context';
import {movieList} from './movies';
import {heroItem, movieSummaries, movieSummary, showSummaries, showWithArtwork} from './project';
import {showsPage} from './shows';

export const HOME_ASSEMBLY_MS = 12_000;
export const HERO_SIZE = 10;
export const LATEST_EPISODES_SIZE = 12;
export const MAX_EMPTY_EPISODE_PAGES = 12;
export const HOME_FAILURE_RAILS = 4;

export interface ShelfPlan {
  id: MovieRailId;
  kind: 'landscape' | 'ranked' | 'posters';
  size: number;
  query: Pick<ListMoviesParams, 'quality' | 'minimum_rating' | 'sort_by' | 'order_by'>;
}

export interface ShelfState {
  status: 'pending' | 'loaded' | 'failed';
  movies: MovieSummary[];
  pages: number;
  hasMore: boolean;
}

export interface CatalogHomeResult {
  body: CatalogHomeResponse;
  source: CachedSource;
  pending: boolean;
}

export const HERO_PARAMS: ListMoviesParams = {page: 1, limit: HERO_SIZE, minimum_rating: 6, sort_by: 'date_added', order_by: 'desc'};

export const SHELF_PLANS: readonly ShelfPlan[] = [
  {id: 'just-added', kind: 'landscape', size: 20, query: {sort_by: 'date_added', order_by: 'desc'}},
  {id: 'top-10', kind: 'ranked', size: 10, query: {sort_by: 'download_count', order_by: 'desc'}},
  {id: 'uhd', kind: 'posters', size: 20, query: {quality: '2160p', sort_by: 'download_count', order_by: 'desc'}},
  {id: 'top-rated', kind: 'posters', size: 20, query: {minimum_rating: 7, sort_by: 'rating', order_by: 'desc'}},
  {id: 'loved', kind: 'posters', size: 20, query: {sort_by: 'like_count', order_by: 'desc'}},
];

type Outcome<T> = {state: 'done'; value: Cached<T>} | {state: 'failed'} | {state: 'pending'};

interface Settled<T> {
  promise: Promise<void>;
  outcome: () => Outcome<T>;
}

function settle<T>(work: Promise<Cached<T>>): Settled<T> {
  let outcome: Outcome<T> = {state: 'pending'};
  const promise = work.then(
    (value) => {
      outcome = {state: 'done', value};
    },
    () => {
      outcome = {state: 'failed'};
    },
  );
  return {promise, outcome: () => outcome};
}

export function shelfParams(plan: ShelfPlan, page: number): ListMoviesParams {
  return {page, limit: CATALOG_PAGE_SIZE, ...plan.query};
}

export function selectHero(movies: readonly Movie[]): CatalogHeroItem[] {
  const items: CatalogHeroItem[] = [];
  for (const movie of movies) {
    const summary = movieSummary(movie);
    if (summary !== null && !items.some((item) => item.id === summary.id)) items.push(heroItem(movie, summary));
  }
  const withArt = items.filter((item) => item.backdropPath !== null);
  return (withArt.length > 0 ? withArt : items).slice(0, HERO_SIZE);
}

export function selectShelves(heroIds: readonly number[], plans: readonly ShelfPlan[], states: readonly ShelfState[]): {items: MovieSummary[][]; thin: number[]} {
  const seen = new Set<number>(heroIds);
  const items: MovieSummary[][] = [];
  const thin: number[] = [];
  plans.forEach((plan, index) => {
    const state = states[index];
    const visible: MovieSummary[] = [];
    if (state.status === 'loaded') {
      for (const movie of state.movies) {
        if (visible.length >= plan.size) break;
        if (!seen.has(movie.id)) visible.push(movie);
      }
      const exhausted = !state.hasMore || state.pages >= MAX_SHELF_PAGES;
      if (visible.length < MIN_SHELF_MOVIES && !exhausted) thin.push(index);
    }
    for (const movie of visible) seen.add(movie.id);
    items.push(visible);
  });
  return {items, thin};
}

function applyPage(state: ShelfState, outcome: Outcome<ListMoviesResult>, sources: CachedSource[]): boolean {
  if (outcome.state === 'done') {
    const known = new Set(state.movies.map((movie) => movie.id));
    state.movies = [...state.movies, ...movieSummaries(outcome.value.value.movies).filter((movie) => !known.has(movie.id))];
    state.pages += 1;
    state.hasMore = outcome.value.value.hasMore;
    state.status = 'loaded';
    sources.push(outcome.value.source);
    return false;
  }
  if (state.pages === 0) state.status = outcome.state;
  else state.hasMore = false;
  return outcome.state === 'pending';
}

function heroOf(outcome: Outcome<ListMoviesResult>): CatalogHeroItem[] {
  return outcome.state === 'done' ? selectHero(outcome.value.value.movies) : [];
}

export async function latestShows(context: CatalogContext): Promise<Cached<ShowSummary[]>> {
  const sources: CachedSource[] = [];
  for (let page = 1; ; page += 1) {
    const listed = await showsPage(page, context);
    sources.push(listed.source);
    const shows = showSummaries(listed.value.shows);
    if (shows.length > 0 || !listed.value.hasMore || page > MAX_EMPTY_EPISODE_PAGES) {
      return {value: shows.slice(0, LATEST_EPISODES_SIZE), source: combineSources(sources)};
    }
  }
}

export async function decorateShows(shows: readonly ShowSummary[], context: CatalogContext): Promise<{shows: ShowSummary[]; sources: CachedSource[]}> {
  const found = await Promise.allSettled(shows.map((show) => findTitle(show.imdbId, context.signal, context.budget)));
  const sources: CachedSource[] = [];
  const decorated = shows.map((show, index) => {
    const outcome = found[index];
    if (outcome.status !== 'fulfilled' || outcome.value === null) return show;
    sources.push(outcome.value.source);
    return showWithArtwork(show, outcome.value.value.artwork);
  });
  return {shows: decorated, sources};
}

export async function loadCatalogHome(context: CatalogContext): Promise<CatalogHomeResult> {
  const sources: CachedSource[] = [];
  const states: ShelfState[] = SHELF_PLANS.map(() => ({status: 'pending', movies: [], pages: 0, hasMore: true}));
  const nextPage = (index: number) => ({index, page: settle(movieList(shelfParams(SHELF_PLANS[index], states[index].pages + 1), LIST_TTL_MS, context))});
  const hero = settle(movieList(HERO_PARAMS, LIST_TTL_MS, context));
  const episodes = settle(latestShows(context));
  let round = SHELF_PLANS.map((_plan, index) => nextPage(index));
  let waits: Promise<void>[] = [hero.promise];
  let pending = false;
  let late = false;
  let decorated: ShowSummary[] | null = null;
  const cutoff = startCutoff(HOME_ASSEMBLY_MS);
  try {
    for (;;) {
      const reached = await Promise.race([Promise.all([...waits, ...round.map((entry) => entry.page.promise)]).then(() => null), cutoff.reached]);
      for (const entry of round) pending = applyPage(states[entry.index], entry.page.outcome(), sources) || pending;
      if (reached !== null) {
        late = true;
        break;
      }
      const {thin} = selectShelves(heroOf(hero.outcome()).map((item) => item.id), SHELF_PLANS, states);
      if (thin.length === 0) break;
      round = thin.map(nextPage);
      waits = [];
    }
    if (!late) late = (await Promise.race([episodes.promise.then(() => null), cutoff.reached])) !== null;
    const listed = episodes.outcome();
    if (!late && listed.state === 'done' && listed.value.value.length > 0) {
      const decoration = await Promise.race([decorateShows(listed.value.value, context), cutoff.reached]);
      if (decoration !== 'cutoff') {
        decorated = decoration.shows;
        sources.push(...decoration.sources);
      }
    }
  } finally {
    cutoff.cancel();
  }
  const heroOutcome = hero.outcome();
  const episodesOutcome = episodes.outcome();
  if (heroOutcome.state === 'done') sources.push(heroOutcome.value.source);
  if (episodesOutcome.state === 'done') sources.push(episodesOutcome.value.source);
  if (heroOutcome.state === 'pending' || episodesOutcome.state === 'pending') pending = true;
  const failedRails = states.filter((state) => state.status === 'failed').length + (episodesOutcome.state === 'failed' ? 1 : 0);
  if (heroOutcome.state === 'failed' && failedRails >= HOME_FAILURE_RAILS) throw new UpstreamError('unavailable', null, null);
  const heroItems = heroOf(heroOutcome);
  const showItems: ShowSummary[] = decorated ?? (episodesOutcome.state === 'done' ? episodesOutcome.value.value : []);
  const {items} = selectShelves(heroItems.map((item) => item.id), SHELF_PLANS, states);
  const rails: CatalogRail[] = [];
  SHELF_PLANS.forEach((plan, index) => {
    if (items[index].length > 0) rails.push({id: plan.id, kind: plan.kind, items: items[index]});
    if (plan.id === 'just-added' && showItems.length > 0) rails.push({id: 'latest-episodes', kind: 'shows', items: showItems});
  });
  const body: CatalogHomeResponse = {v: 2, generatedAt: new Date(clock().now()).toISOString(), hero: heroItems, rails};
  return {body, source: combineSources(sources), pending};
}
