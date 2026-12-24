import {infiniteQueryOptions, keepPreviousData, queryOptions} from '@tanstack/react-query';
import {decodeCatalogHomeResponse} from '@/core/api/decode';
import {
  fetchCatalogList,
  fetchGeo,
  fetchHome,
  fetchMovie,
  fetchProviders,
  fetchRegions,
  fetchReleases,
  fetchSearch,
  fetchSeason,
  fetchShow,
  fetchShows,
  loadAvailability,
  loadFind,
  loadMovieFacts,
  normalizeSearchQuery,
} from '@/core/api/endpoints';
import type {
  CatalogFilters, CatalogHomeResponse, CatalogListResponse, CatalogPage, CatalogSearchResponse, MovieSummary, MovieTitle, ShowDetails, ShowsResponse,
} from '@/core/domain/catalog';
import {catalogBatchPages, mergeCatalogBatch} from '@/core/domain/catalog';
import {titleFacts} from '@/core/domain/insights';
import type {TitleKey} from '@/core/domain/keys';
import type {Region, RegionCode} from '@/core/domain/providers';
import {HYDRATES} from '@/core/platform/hydration';
import {readValue, writeValue} from '@/core/storage/json';
import type {HomeCache, ReferenceCache} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import {queryKeys} from './keys';
import type {QuerySnapshot} from './snapshots';
import {snapshotMeta} from './snapshots';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface QueryTimes {
  staleTime: number;
  gcTime: number;
}

export const QUERY_TIMES = {
  home: {staleTime: 15 * MINUTE, gcTime: DAY},
  discover: {staleTime: 10 * MINUTE, gcTime: 30 * MINUTE},
  search: {staleTime: 10 * MINUTE, gcTime: 30 * MINUTE},
  title: {staleTime: 30 * MINUTE, gcTime: HOUR},
  facts: {staleTime: Infinity, gcTime: DAY},
  releases: {staleTime: 10 * MINUTE, gcTime: 30 * MINUTE},
  season: {staleTime: 10 * MINUTE, gcTime: HOUR},
  shows: {staleTime: 10 * MINUTE, gcTime: 30 * MINUTE},
  regions: {staleTime: DAY, gcTime: Infinity},
  providers: {staleTime: DAY, gcTime: DAY},
  availability: {staleTime: 6 * HOUR, gcTime: 6 * HOUR},
  find: {staleTime: Infinity, gcTime: DAY},
  geo: {staleTime: 7 * DAY, gcTime: Infinity},
} as const satisfies Record<string, QueryTimes>;

export const SEARCH_MIN_LENGTH = 2;

function attempt<T>(work: () => T): T | null {
  try {
    return work();
  } catch {
    return null;
  }
}

export function readHomeSnapshot(): HomeCache | null {
  const cached = attempt(() => readValue(kv, KEYS.homeCache, CODECS.homeCache));
  if (cached === null) return null;
  const data = attempt(() => decodeCatalogHomeResponse(cached.data));
  return data === null ? null : {savedAt: cached.savedAt, data};
}

export function writeHomeSnapshot(data: CatalogHomeResponse, now: number = Date.now()): void {
  attempt(() => writeValue(kv, KEYS.homeCache, CODECS.homeCache, {savedAt: now, data}));
}

export function readReferenceSnapshot(): ReferenceCache | null {
  return attempt(() => readValue(kv, KEYS.referenceCache, CODECS.referenceCache));
}

function writeReferenceSnapshot(regions: Region[], now: number = Date.now()): void {
  attempt(() => writeValue(kv, KEYS.referenceCache, CODECS.referenceCache, {savedAt: now, regions}));
}

function nonEmpty<T>(items: readonly T[] | undefined): items is readonly T[] {
  return items !== undefined && items.length > 0;
}

function once<T>(read: () => T): () => T {
  let value: {current: T} | null = null;
  return () => {
    value ??= {current: read()};
    return value.current;
  };
}

function snapshotSeed<T>(read: () => QuerySnapshot<T> | null) {
  const snapshot = once(read);
  return {
    initialData: (): T | undefined => (HYDRATES ? undefined : snapshot()?.data),
    initialDataUpdatedAt: (): number | undefined => (HYDRATES ? undefined : snapshot()?.savedAt),
    meta: HYDRATES ? snapshotMeta(snapshot) : undefined,
  };
}

function referenceSnapshot<T>(list: (cache: ReferenceCache) => readonly T[]): QuerySnapshot<T[]> | null {
  const cached = readReferenceSnapshot();
  if (cached === null) return null;
  const items = list(cached);
  return nonEmpty(items) ? {data: [...items], savedAt: cached.savedAt} : null;
}

export function homeQueryOptions() {
  return queryOptions({
    queryKey: queryKeys.home(),
    queryFn: async ({signal}) => {
      const data = await fetchHome(signal);
      writeHomeSnapshot(data);
      return data;
    },
    ...snapshotSeed(() => readHomeSnapshot()),
    ...QUERY_TIMES.home,
  });
}

async function fetchBatch<P extends CatalogPage<MovieSummary>>(firstPage: number, fetchPage: (page: number) => Promise<P>): Promise<P> {
  const [first, ...rest] = await Promise.all(catalogBatchPages(firstPage).map(fetchPage));
  return {...first, ...mergeCatalogBatch([first, ...rest])};
}

export function discoverQueryOptions(filters: CatalogFilters) {
  return infiniteQueryOptions({
    queryKey: queryKeys.discover(filters),
    queryFn: ({pageParam, signal}) => fetchBatch(pageParam, (page) => fetchCatalogList(filters, page, signal)),
    initialPageParam: 1,
    getNextPageParam: (last: CatalogListResponse) => (last.hasMore ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    ...QUERY_TIMES.discover,
  });
}

export function discoverPageQueryOptions(filters: CatalogFilters, page: number) {
  return queryOptions({
    queryKey: queryKeys.discoverPage(filters, page),
    queryFn: ({signal}) => fetchCatalogList(filters, page, signal),
    ...QUERY_TIMES.discover,
    refetchOnWindowFocus: false,
  });
}

export function searchQueryOptions(q: string, filters: CatalogFilters) {
  const query = normalizeSearchQuery(q);
  return infiniteQueryOptions({
    queryKey: queryKeys.search(query, filters),
    queryFn: ({pageParam, signal}) => fetchBatch(pageParam, (page) => fetchSearch(query, filters, page, signal)),
    initialPageParam: 1,
    getNextPageParam: (last: CatalogSearchResponse) => (last.hasMore ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    enabled: query.length >= SEARCH_MIN_LENGTH,
    ...QUERY_TIMES.search,
  });
}

export function movieQueryOptions(key: TitleKey) {
  return queryOptions({
    queryKey: queryKeys.title(key),
    queryFn: ({signal}) => fetchMovie(key, signal),
    ...QUERY_TIMES.title,
  });
}

export function movieFactsQueryOptions(key: TitleKey) {
  return queryOptions({
    queryKey: queryKeys.facts(key),
    queryFn: ({client}) => {
      const movie = client.getQueryData<MovieTitle>(queryKeys.title(key));
      return movie === undefined ? loadMovieFacts(key) : titleFacts(movie);
    },
    ...QUERY_TIMES.facts,
  });
}

export function showQueryOptions(key: TitleKey) {
  return queryOptions({
    queryKey: queryKeys.title(key),
    queryFn: ({signal, client, queryKey}) => fetchShow(key, signal, client.getQueryData<ShowDetails>(queryKey)?.releaseStatus === 'unavailable'),
    ...QUERY_TIMES.title,
  });
}

export function releasesQueryOptions(key: TitleKey) {
  return queryOptions({
    queryKey: queryKeys.releases(key),
    queryFn: ({signal}) => fetchReleases(key, signal),
    ...QUERY_TIMES.releases,
  });
}

export function seasonQueryOptions(key: TitleKey, season: number) {
  return queryOptions({
    queryKey: queryKeys.season(key, season),
    queryFn: ({signal}) => fetchSeason(key, season, signal),
    ...QUERY_TIMES.season,
  });
}

export function showsQueryOptions() {
  return infiniteQueryOptions({
    queryKey: queryKeys.shows(),
    queryFn: ({pageParam, signal}) => fetchShows(pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (last: ShowsResponse) => (last.hasMore ? last.page + 1 : undefined),
    ...QUERY_TIMES.shows,
  });
}

export function regionsQueryOptions() {
  return queryOptions({
    queryKey: queryKeys.regions(),
    queryFn: async ({signal}) => {
      const regions = await fetchRegions(signal);
      writeReferenceSnapshot(regions);
      return regions;
    },
    ...snapshotSeed(() => referenceSnapshot((cache) => cache.regions)),
    ...QUERY_TIMES.regions,
  });
}

export function providersQueryOptions(region: RegionCode) {
  return queryOptions({
    queryKey: queryKeys.providers(region),
    queryFn: ({signal}) => fetchProviders(region, signal),
    ...QUERY_TIMES.providers,
  });
}

export function availabilityQueryOptions(region: RegionCode, key: TitleKey) {
  return queryOptions({
    queryKey: queryKeys.availability(region, key),
    queryFn: () => loadAvailability(region, key),
    ...QUERY_TIMES.availability,
  });
}

export function findQueryOptions(imdbId: string) {
  return queryOptions({
    queryKey: queryKeys.find(imdbId),
    queryFn: () => loadFind(imdbId),
    ...QUERY_TIMES.find,
  });
}

export function geoQueryOptions() {
  return queryOptions({
    queryKey: queryKeys.geo(),
    queryFn: ({signal}) => fetchGeo(signal),
    ...QUERY_TIMES.geo,
  });
}
