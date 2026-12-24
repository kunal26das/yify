import type {AnimeAccessResponse, AvailabilityResponse, FindBatchResponse, FindResponse, GeoResponse, HealthResponse, MovieFactsResponse} from '@/core/domain/api';
import {canonicalImdbIds, canonicalTitleIds, FACTS_IDS_PARAM, FIND_IDS_PARAM, MAX_FACTS_IDS, MAX_FIND_IDS} from '@/core/domain/api';
import type {
  AnimeCategory,
  AnimeResponse,
  CatalogFilters,
  CatalogHomeResponse,
  CatalogListResponse,
  CatalogSearchResponse,
  MovieReleasesResponse,
  MovieTitle,
  ShowDetails,
  ShowSeasonResponse,
  ShowsResponse,
} from '@/core/domain/catalog';
import {FRESH_SHOW_PARAM} from '@/core/domain/catalog';
import type {TitleFacts} from '@/core/domain/insights';
import type {TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {CatalogProvider, Region, RegionAvailability, RegionCode} from '@/core/domain/providers';
import {createBatcher} from './batch';
import type {ApiQuery} from './client';
import {apiGet, apiPost} from './client';
import {
  decodeAnimeAccessResponse,
  decodeAnimeResponse,
  decodeAvailabilityResponse,
  decodeCatalogHomeResponse,
  decodeCatalogListResponse,
  decodeCatalogSearchResponse,
  decodeFindBatchResponse,
  decodeFindResponse,
  decodeGeoResponse,
  decodeHealthResponse,
  decodeMovieFactsResponse,
  decodeMovieReleasesResponse,
  decodeMovieTitleResponse,
  decodeProvidersResponse,
  decodeRegionsResponse,
  decodeShowResponse,
  decodeShowSeasonResponse,
  decodeShowsResponse,
} from './decode';
import {ApiError} from './errors';

export const AVAILABILITY_BATCH_SIZE = 40;
export const AVAILABILITY_WINDOW_MS = 16;
export const FIND_WINDOW_MS = 16;
export const FACTS_WINDOW_MS = 16;
export const FACTS_RETRY_MS = 30_000;

function titleParts(key: TitleKey): {type: 'movie' | 'tv'; id: number} {
  const parsed = parseTitleKey(key);
  if (parsed === null) throw new RangeError(`Invalid title key: ${key}`);
  return parsed;
}

export function normalizeSearchQuery(q: string): string {
  return q.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function catalogApiQuery(filters: CatalogFilters, page: number): ApiQuery {
  return {
    genre: filters.genre ?? undefined,
    quality: filters.quality ?? undefined,
    rating: filters.minimumRating > 0 ? filters.minimumRating : undefined,
    sort: filters.sort,
    order: filters.order,
    page,
  };
}

export function fetchHome(signal?: AbortSignal): Promise<CatalogHomeResponse> {
  return apiGet('/home', {}, decodeCatalogHomeResponse, {signal});
}

export function fetchCatalogList(filters: CatalogFilters, page: number, signal?: AbortSignal): Promise<CatalogListResponse> {
  return apiGet('/discover', catalogApiQuery(filters, page), decodeCatalogListResponse, {signal});
}

export function fetchSearch(q: string, filters: CatalogFilters, page: number, signal?: AbortSignal): Promise<CatalogSearchResponse> {
  return apiGet('/search', {...catalogApiQuery(filters, page), q: normalizeSearchQuery(q)}, decodeCatalogSearchResponse, {signal});
}

function movieId(key: TitleKey): number {
  const {type, id} = titleParts(key);
  if (type !== 'movie') throw new RangeError(`Not a movie key: ${key}`);
  return id;
}

export async function fetchMovie(key: TitleKey, signal?: AbortSignal): Promise<MovieTitle> {
  return (await apiGet(`/title/movie/${movieId(key)}`, {}, decodeMovieTitleResponse, {signal})).title;
}

export function fetchMovieFacts(ids: readonly number[], signal?: AbortSignal): Promise<MovieFactsResponse> {
  return apiGet('/facts', {[FACTS_IDS_PARAM]: canonicalTitleIds(ids).join(',')}, decodeMovieFactsResponse, {signal});
}

export async function fetchReleases(key: TitleKey, signal?: AbortSignal): Promise<MovieReleasesResponse> {
  const {type, id} = titleParts(key);
  if (type !== 'movie') throw new RangeError(`Releases belong to movies: ${key}`);
  return apiGet(`/title/movie/${id}/releases`, {}, decodeMovieReleasesResponse, {signal});
}

export async function fetchShow(key: TitleKey, signal?: AbortSignal, fresh = false): Promise<ShowDetails> {
  const {type, id} = titleParts(key);
  if (type !== 'tv') throw new RangeError(`Not a TV key: ${key}`);
  return (await apiGet(`/title/tv/${id}`, fresh ? {[FRESH_SHOW_PARAM]: 1} : {}, decodeShowResponse, {signal})).show;
}

export async function fetchSeason(key: TitleKey, season: number, signal?: AbortSignal): Promise<ShowSeasonResponse> {
  const {type, id} = titleParts(key);
  if (type !== 'tv') throw new RangeError(`Seasons belong to TV titles: ${key}`);
  return apiGet(`/title/tv/${id}/season/${season}`, {}, decodeShowSeasonResponse, {signal});
}

export function fetchShows(page: number, signal?: AbortSignal): Promise<ShowsResponse> {
  return apiGet('/shows', {page}, decodeShowsResponse, {signal});
}

export async function fetchRegions(signal?: AbortSignal): Promise<Region[]> {
  return (await apiGet('/regions', {}, decodeRegionsResponse, {signal})).regions;
}

export async function fetchProviders(region: RegionCode, signal?: AbortSignal): Promise<CatalogProvider[]> {
  return (await apiGet('/providers', {region}, decodeProvidersResponse, {signal})).providers;
}

export function fetchAvailability(region: RegionCode, keys: readonly TitleKey[], signal?: AbortSignal): Promise<AvailabilityResponse> {
  const sorted = [...new Set(keys)].sort();
  return apiPost('/availability', {keys: sorted, region}, decodeAvailabilityResponse, {signal});
}

export function fetchFind(imdbId: string, signal?: AbortSignal): Promise<FindResponse> {
  return apiGet(`/find/${encodeURIComponent(imdbId)}`, {}, decodeFindResponse, {signal});
}

export function fetchFindBatch(imdbIds: readonly string[], signal?: AbortSignal): Promise<FindBatchResponse> {
  return apiGet('/find', {[FIND_IDS_PARAM]: canonicalImdbIds(imdbIds).join(',')}, decodeFindBatchResponse, {signal});
}

export function fetchGeo(signal?: AbortSignal): Promise<GeoResponse> {
  return apiGet('/geo', {}, decodeGeoResponse, {signal});
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiGet('/health', {}, decodeHealthResponse, {signal});
}

export interface AnimeQuery {
  category: AnimeCategory | null;
  query: string;
}

export function fetchAnime(request: AnimeQuery, idToken: string, signal?: AbortSignal): Promise<AnimeResponse> {
  return apiGet('/anime', {category: request.category ?? undefined, query: request.query.trim() || undefined}, decodeAnimeResponse, {signal, idToken});
}

export function fetchAnimeAccess(idToken: string, signal?: AbortSignal): Promise<AnimeAccessResponse> {
  return apiGet('/anime/access', {}, decodeAnimeAccessResponse, {signal, idToken});
}

const availabilityBatchers = new Map<RegionCode, (key: TitleKey) => Promise<RegionAvailability | null>>();

function availabilityBatcher(region: RegionCode): (key: TitleKey) => Promise<RegionAvailability | null> {
  let batcher = availabilityBatchers.get(region);
  if (batcher === undefined) {
    batcher = createBatcher<TitleKey, RegionAvailability | null>({
      maxBatch: AVAILABILITY_BATCH_SIZE,
      windowMs: AVAILABILITY_WINDOW_MS,
      load: async (keys) => {
        const response = await fetchAvailability(region, keys);
        const result = new Map<TitleKey, RegionAvailability | null>();
        for (const key of keys) {
          const value = response.items[key];
          if (value !== undefined && !response.failed.includes(key)) result.set(key, value);
        }
        return result;
      },
      missing: () => new ApiError(503, 'upstream_unavailable', null),
    });
    availabilityBatchers.set(region, batcher);
  }
  return batcher;
}

export function loadAvailability(region: RegionCode, key: TitleKey): Promise<RegionAvailability | null> {
  return availabilityBatcher(region)(key);
}

async function findOne(imdbId: string): Promise<FindResponse | null> {
  try {
    return await fetchFind(imdbId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

async function findMany(imdbIds: string[]): Promise<Map<string, FindResponse | null>> {
  if (imdbIds.length === 1) return new Map([[imdbIds[0], await findOne(imdbIds[0])]]);
  const response = await fetchFindBatch(imdbIds);
  const result = new Map<string, FindResponse | null>();
  for (const imdbId of imdbIds) {
    const artwork = response.items[imdbId];
    if (artwork === undefined || response.failed.includes(imdbId)) continue;
    result.set(imdbId, artwork === null ? null : {v: 2, imdbId, artwork});
  }
  return result;
}

let findBatcher: ((imdbId: string) => Promise<FindResponse | null>) | null = null;

export async function loadFind(imdbId: string): Promise<FindResponse> {
  findBatcher ??= createBatcher<string, FindResponse | null>({
    maxBatch: MAX_FIND_IDS,
    windowMs: FIND_WINDOW_MS,
    load: findMany,
    missing: () => new ApiError(503, 'upstream_unavailable', null),
  });
  const found = await findBatcher(imdbId);
  if (found === null) throw new ApiError(404, 'not_found', null);
  return found;
}

async function factsMany(ids: number[]): Promise<Map<number, TitleFacts | null>> {
  const response = await fetchMovieFacts(ids);
  const result = new Map<number, TitleFacts | null>();
  for (const id of ids) {
    const facts = response.items[String(id)];
    if (facts === undefined || response.failed.includes(id)) continue;
    result.set(id, facts);
  }
  return result;
}

let factsBatcher: ((id: number) => Promise<TitleFacts | null>) | null = null;

export async function loadMovieFacts(key: TitleKey): Promise<TitleFacts | null> {
  const id = movieId(key);
  factsBatcher ??= createBatcher<number, TitleFacts | null>({
    maxBatch: MAX_FACTS_IDS,
    windowMs: FACTS_WINDOW_MS,
    load: factsMany,
    missing: () => new ApiError(503, 'upstream_unavailable', FACTS_RETRY_MS),
  });
  return factsBatcher(id);
}
