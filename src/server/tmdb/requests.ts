import type {MediaType} from '@/core/domain/keys';
import type {RegionCode} from '@/core/domain/providers';
import type {Cached} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import {tmdbGet} from './client';
import type {TmdbFindDto, TmdbProviderDto, TmdbRegionDto, TmdbWatchProvidersDto} from './dto';
import {decodeFind, decodeProviderList, decodeRegions, decodeWatchProviders} from './dto';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const TTL = {
  providers: 6 * HOUR,
  reference: DAY,
  mapping: 30 * DAY,
} as const;

export type TmdbCall<T> = (signal: AbortSignal, budget?: FetchBudget) => Promise<Cached<T>>;

export function watchProviders(type: MediaType, id: number): TmdbCall<TmdbWatchProvidersDto> {
  return (signal, budget) => tmdbGet(`/${type}/${id}/watch/providers`, {}, TTL.providers, decodeWatchProviders, signal, budget);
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
