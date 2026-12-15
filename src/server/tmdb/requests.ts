import type {MediaType} from '@/core/domain/keys';
import type {RegionCode} from '@/core/domain/providers';
import type {Cached} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import type {TmdbQuery} from './client';
import {tmdbGet} from './client';
import type {TmdbFindDto, TmdbListDto, TmdbProviderDto, TmdbRecord, TmdbRegionDto, TmdbWatchProvidersDto} from './dto';
import {
  decodeConfiguration,
  decodeEntity,
  decodeFind,
  decodeGenres,
  decodeList,
  decodeProviderList,
  decodeRegions,
  decodeSeason,
  decodeVideos,
  decodeWatchProviders,
} from './dto';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const TTL = {
  trending: 15 * MINUTE,
  lists: 30 * MINUTE,
  onTheAir: HOUR,
  topRated: 6 * HOUR,
  details: 6 * HOUR,
  person: DAY,
  reference: DAY,
  mapping: 30 * DAY,
  search: 15 * MINUTE,
  probe: MINUTE,
} as const;

export const MOVIE_APPEND = 'videos,credits,release_dates,recommendations,external_ids,watch/providers';
export const TV_APPEND = 'videos,aggregate_credits,content_ratings,recommendations,external_ids,watch/providers';

export type TmdbCall<T> = (signal: AbortSignal, budget?: FetchBudget) => Promise<Cached<T>>;

export function titleDetails(type: MediaType, id: number): TmdbCall<TmdbRecord> {
  return (signal, budget) => tmdbGet(`/${type}/${id}`, {append_to_response: type === 'movie' ? MOVIE_APPEND : TV_APPEND},
    TTL.details, decodeEntity, signal, budget);
}

export function titleVideos(type: MediaType, id: number, language: string = 'en-US'): TmdbCall<{results: unknown[]}> {
  return (signal, budget) => tmdbGet(`/${type}/${id}/videos`, {language}, TTL.details, decodeVideos, signal, budget);
}

export function watchProviders(type: MediaType, id: number): TmdbCall<TmdbWatchProvidersDto> {
  return (signal, budget) => tmdbGet(`/${type}/${id}/watch/providers`, {}, TTL.details, decodeWatchProviders, signal, budget);
}

export function season(id: number, number: number): TmdbCall<TmdbRecord> {
  return (signal, budget) => tmdbGet(`/tv/${id}/season/${number}`, {}, TTL.details, decodeSeason, signal, budget);
}

export function person(id: number): TmdbCall<TmdbRecord> {
  return (signal, budget) => tmdbGet(`/person/${id}`, {append_to_response: 'combined_credits,external_ids'}, TTL.person,
    decodeEntity, signal, budget);
}

export function trending(window: 'day' | 'week'): TmdbCall<TmdbListDto> {
  return (signal, budget) => tmdbGet(`/trending/all/${window}`, {}, TTL.trending, decodeList, signal, budget);
}

export function movieList(kind: 'popular' | 'now_playing' | 'top_rated', region: RegionCode | null): TmdbCall<TmdbListDto> {
  const query: Record<string, string> = {page: '1'};
  if (region !== null) query.region = region;
  const ttl = kind === 'top_rated' ? TTL.topRated : TTL.lists;
  return (signal, budget) => tmdbGet(`/movie/${kind}`, query, ttl, decodeList, signal, budget);
}

export function tvList(kind: 'popular' | 'on_the_air'): TmdbCall<TmdbListDto> {
  const ttl = kind === 'on_the_air' ? TTL.onTheAir : TTL.lists;
  return (signal, budget) => tmdbGet(`/tv/${kind}`, {page: '1'}, ttl, decodeList, signal, budget);
}

export function discoverList(type: MediaType, query: TmdbQuery): TmdbCall<TmdbListDto> {
  return (signal, budget) => tmdbGet(`/discover/${type}`, query, TTL.lists, decodeList, signal, budget);
}

export function searchList(kind: 'multi' | MediaType | 'person', query: string, page: number): TmdbCall<TmdbListDto> {
  return (signal, budget) => tmdbGet(`/search/${kind}`, {page: String(page), query}, TTL.search, decodeList, signal, budget);
}

export function popularPeopleList(page: number): TmdbCall<TmdbListDto> {
  return (signal, budget) => tmdbGet('/person/popular', {page: String(page)}, TTL.person, decodeList, signal, budget);
}

export function genreList(type: MediaType): TmdbCall<{genres: TmdbRecord[]}> {
  return (signal, budget) => tmdbGet(`/genre/${type}/list`, {language: 'en'}, TTL.reference, decodeGenres, signal, budget);
}

export function watchRegions(): TmdbCall<{results: TmdbRegionDto[]}> {
  return (signal, budget) => tmdbGet('/watch/providers/regions', {}, TTL.reference, decodeRegions, signal, budget);
}

export function providerList(type: MediaType, region: RegionCode): TmdbCall<{results: TmdbProviderDto[]}> {
  return (signal, budget) => tmdbGet(`/watch/providers/${type}`, {watch_region: region}, TTL.reference, decodeProviderList, signal, budget);
}

export function findByImdb(imdbId: string): TmdbCall<TmdbFindDto> {
  return (signal, budget) => tmdbGet(`/find/${imdbId}`, {external_source: 'imdb_id'}, TTL.mapping, decodeFind, signal, budget);
}

export function configuration(): TmdbCall<TmdbRecord> {
  return (signal, budget) => tmdbGet('/configuration', {}, TTL.probe, decodeConfiguration, signal, budget);
}
