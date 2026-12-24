import type {MovieFactsResponse} from '@/core/domain/api';
import type {
  CatalogListResponse,
  CatalogPage,
  CatalogQuery,
  CatalogSearchResponse,
  MovieReleasesResponse,
  MovieSummary,
  MovieTitleResponse,
} from '@/core/domain/catalog';
import {CATALOG_PAGE_SIZE} from '@/core/domain/catalog';
import type {TitleFacts} from '@/core/domain/insights';
import {hasOwn} from '@/core/domain/objects';
import {createMovieRepository} from '@/server/catalog/sourceRepositories';
import type {Cached, CachedSource} from '@/server/http/lastGood';
import {cached, combineSources} from '@/server/http/lastGood';
import {runPool, startCutoff} from '@/server/http/pool';
import {isUpstreamError, UpstreamError} from '@/server/http/upstream';
import type {ListMoviesParams, ListMoviesResult, Movie, MovieDetails} from '@/server/sources/types/movie';
import type {CatalogContext, CatalogResult, CatalogSource} from './context';
import {catalogCached, DETAIL_TTL_MS, LIST_TTL_MS, MAPPING_TTL_MS, SEARCH_TTL_MS} from './context';
import {imdbTitleId, movieFacts, movieSummaries, movieTitle, releasesOf} from './project';

export const FACTS_CONCURRENCY = 6;
export const FACTS_CUTOFF_MS = 10_000;

function repository(source: CatalogSource) {
  return createMovieRepository(source.environment, {signal: source.signal, fetch: source.fetch});
}

export function listParams(query: CatalogQuery, term: string | null = null): ListMoviesParams {
  return {
    page: query.page,
    limit: CATALOG_PAGE_SIZE,
    query: term ?? undefined,
    quality: query.quality ?? undefined,
    minimum_rating: query.minimumRating > 0 ? query.minimumRating : undefined,
    genre: query.genre ?? undefined,
    sort_by: query.sort,
    order_by: query.order,
  };
}

export function movieListKey(params: ListMoviesParams): string {
  const search = new URLSearchParams({page: String(params.page), limit: String(params.limit ?? 20)});
  if (params.query?.trim()) search.set('query_term', params.query.trim());
  if (params.quality) search.set('quality', params.quality);
  if (params.minimum_rating != null && params.minimum_rating > 0) search.set('minimum_rating', String(params.minimum_rating));
  if (params.genre) search.set('genre', params.genre);
  if (params.sort_by) search.set('sort_by', params.sort_by);
  if (params.order_by) search.set('order_by', params.order_by);
  return `catalog:movies?${search.toString()}`;
}

export function listQueryKey(query: CatalogQuery, term: string | null = null): string {
  const key = movieListKey(listParams(query, term));
  return key.slice(key.indexOf('?') + 1);
}

export function movieImdbKey(id: number): string {
  return `catalog:imdb:movie:${id}`;
}

export function movieList(params: ListMoviesParams, ttlMs: number, context: CatalogContext): Promise<Cached<ListMoviesResult>> {
  return catalogCached(movieListKey(params), ttlMs, 'movies', context, (source) => repository(source).listMovies(params));
}

function rememberImdbId(id: number, imdbCode: string): void {
  const imdbId = imdbTitleId(imdbCode);
  if (imdbId === null) return;
  void cached(movieImdbKey(id), MAPPING_TTL_MS, async () => ({value: imdbId, bytes: imdbId.length})).catch(() => undefined);
}

export function movieDetails(id: number, context: CatalogContext): Promise<Cached<MovieDetails>> {
  return catalogCached(`catalog:movie:${id}`, DETAIL_TTL_MS, 'movies', context, async (source) => {
    const details = await repository(source).getMovieDetails(id);
    rememberImdbId(id, details.imdbCode);
    return details;
  });
}

export function movieSuggestions(id: number, context: CatalogContext): Promise<Cached<Movie[]>> {
  return catalogCached(`catalog:suggestions:${id}`, DETAIL_TTL_MS, 'movies', context, (source) => repository(source).getMovieSuggestions(id));
}

export function catalogPage(result: ListMoviesResult): CatalogPage<MovieSummary> {
  return {
    page: result.pageNumber,
    totalPages: Math.ceil(result.movieCount / CATALOG_PAGE_SIZE),
    totalResults: result.movieCount,
    hasMore: result.hasMore,
    results: movieSummaries(result.movies),
  };
}

export async function loadCatalogList(query: CatalogQuery, context: CatalogContext): Promise<CatalogResult<CatalogListResponse>> {
  const params = listParams(query);
  const list = await movieList(params, LIST_TTL_MS, context);
  return {body: {v: 2, ...catalogPage(list.value)}, source: list.source};
}

export async function loadCatalogSearch(q: string, query: CatalogQuery, context: CatalogContext): Promise<CatalogResult<CatalogSearchResponse>> {
  const term = q.trim();
  const params = listParams(query, term);
  const list = await movieList(params, SEARCH_TTL_MS, context);
  return {body: {v: 2, q: term, ...catalogPage(list.value)}, source: list.source};
}

export async function loadMovieTitle(id: number, context: CatalogContext): Promise<CatalogResult<MovieTitleResponse>> {
  const pendingSuggestions = movieSuggestions(id, context).catch(() => null);
  const details = await movieDetails(id, context);
  const suggestions = await pendingSuggestions;
  const title = movieTitle(details.value, suggestions?.value ?? []);
  if (title === null) throw new UpstreamError('invalid', 200, null);
  return {body: {v: 2, title}, source: combineSources(suggestions === null ? [details.source] : [details.source, suggestions.source])};
}

export async function loadMovieReleases(id: number, context: CatalogContext): Promise<CatalogResult<MovieReleasesResponse>> {
  const details = await movieDetails(id, context);
  return {body: {v: 2, key: `movie:${id}`, releases: releasesOf(details.value)}, source: details.source};
}

async function factsOf(id: number, context: CatalogContext): Promise<Cached<TitleFacts | null>> {
  let details: Cached<MovieDetails>;
  try {
    details = await movieDetails(id, context);
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) return {value: null, source: 'upstream'};
    throw error;
  }
  const facts = movieFacts(details.value);
  if (facts === null) throw new UpstreamError('invalid', 200, null);
  return {value: facts, source: details.source};
}

export async function loadMovieFacts(ids: readonly number[], context: CatalogContext): Promise<CatalogResult<MovieFactsResponse>> {
  const {signal} = context;
  const items: MovieFactsResponse['items'] = {};
  const sources: CachedSource[] = [];
  const cutoff = startCutoff(FACTS_CUTOFF_MS);
  try {
    await Promise.race([
      runPool(ids, {limit: FACTS_CONCURRENCY, stop: () => cutoff.signal.aborted || signal.aborted}, async (id) => {
        const facts = await factsOf(id, context);
        if (cutoff.signal.aborted) return;
        if (facts.value !== null) sources.push(facts.source);
        items[String(id)] = facts.value;
      }),
      cutoff.reached,
    ]);
  } finally {
    cutoff.cancel();
  }
  const settled = {...items};
  const failed = ids.filter((id) => !hasOwn(settled, String(id)));
  return {body: {v: 2, items: settled, failed}, source: combineSources(sources)};
}
