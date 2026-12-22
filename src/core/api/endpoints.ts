import type {
  AvailabilityResponse,
  FindResponse,
  GeoResponse,
  HealthResponse,
  LegacyMovieResponse,
  ResolveRequest,
  ResolveResponse,
} from '@/core/domain/api';
import type {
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
import type {TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {CatalogProvider, Region, RegionAvailability, RegionCode} from '@/core/domain/providers';
import {createBatcher} from './batch';
import type {ApiQuery} from './client';
import {apiGet, apiPost} from './client';
import {
  decodeAvailabilityResponse,
  decodeCatalogHomeResponse,
  decodeCatalogListResponse,
  decodeCatalogSearchResponse,
  decodeFindResponse,
  decodeGeoResponse,
  decodeHealthResponse,
  decodeLegacyMovieResponse,
  decodeMovieReleasesResponse,
  decodeMovieTitleResponse,
  decodeProvidersResponse,
  decodeRegionsResponse,
  decodeResolveResponse,
  decodeShowResponse,
  decodeShowSeasonResponse,
  decodeShowsResponse,
} from './decode';
import {ApiError} from './errors';

export const AVAILABILITY_BATCH_SIZE = 40;
export const AVAILABILITY_WINDOW_MS = 16;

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

export async function fetchMovie(key: TitleKey, signal?: AbortSignal): Promise<MovieTitle> {
  const {type, id} = titleParts(key);
  if (type !== 'movie') throw new RangeError(`Not a movie key: ${key}`);
  return (await apiGet(`/title/movie/${id}`, {}, decodeMovieTitleResponse, {signal})).title;
}

export async function fetchReleases(key: TitleKey, signal?: AbortSignal): Promise<MovieReleasesResponse> {
  const {type, id} = titleParts(key);
  if (type !== 'movie') throw new RangeError(`Releases belong to movies: ${key}`);
  return apiGet(`/title/movie/${id}/releases`, {}, decodeMovieReleasesResponse, {signal});
}

export async function fetchShow(key: TitleKey, signal?: AbortSignal): Promise<ShowDetails> {
  const {type, id} = titleParts(key);
  if (type !== 'tv') throw new RangeError(`Not a TV key: ${key}`);
  return (await apiGet(`/title/tv/${id}`, {}, decodeShowResponse, {signal})).show;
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

export function fetchLegacyMovie(v1Id: number, signal?: AbortSignal): Promise<LegacyMovieResponse> {
  return apiGet(`/legacy/movie/${v1Id}`, {}, decodeLegacyMovieResponse, {signal});
}

export function postResolve(request: ResolveRequest, signal?: AbortSignal): Promise<ResolveResponse> {
  const body: ResolveRequest = {
    imdb: [...new Set(request.imdb)].sort(),
    v1: [...request.v1].sort((a, b) => a.id - b.id),
  };
  return apiPost('/resolve', body, decodeResolveResponse, {signal});
}

export function fetchGeo(signal?: AbortSignal): Promise<GeoResponse> {
  return apiGet('/geo', {}, decodeGeoResponse, {signal});
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiGet('/health', {}, decodeHealthResponse, {signal});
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
