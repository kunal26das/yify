import type {TitleFacts} from './insights';
import type {CatalogProvider, Region, RegionAvailability, RegionCode} from './providers';
import type {MediaType, TitleKey} from './keys';

export interface RegionsResponse { v: 2; regions: Region[] }
export interface ProvidersResponse { v: 2; region: RegionCode; providers: CatalogProvider[] }
export interface AvailabilityRequest { region: RegionCode; keys: TitleKey[] }
export interface AvailabilityResponse { v: 2; region: RegionCode; items: Partial<Record<TitleKey, RegionAvailability | null>>; failed: TitleKey[] }

export interface TitleArtwork {
  type: MediaType;
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  rating: number | null;
}

export interface FindResponse { v: 2; imdbId: string; artwork: TitleArtwork }
export interface FindBatchResponse { v: 2; items: Partial<Record<string, TitleArtwork | null>>; failed: string[] }

export const FIND_IDS_PARAM = 'ids';
export const MAX_FIND_IDS = 40;

export function canonicalImdbIds(imdbIds: readonly string[]): string[] {
  return [...new Set(imdbIds)].sort();
}

export interface MovieFactsResponse { v: 2; items: Partial<Record<string, TitleFacts | null>>; failed: number[] }

export const FACTS_IDS_PARAM = 'ids';
export const MAX_FACTS_IDS = 20;

export function canonicalTitleIds(ids: readonly number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

export interface GeoResponse { v: 2; country: RegionCode | null }
export interface HealthResponse { v: 2; ok: true; upstream: 'ok' }
export interface AnimeAccessResponse { v: 2; allowed: true }

export type ApiErrorCode =
  | 'invalid_request' | 'not_found' | 'method_not_allowed' | 'payload_too_large'
  | 'unauthorized' | 'subscription_required' | 'verification_unavailable'
  | 'rate_limited' | 'upstream_rate_limited' | 'upstream_unavailable' | 'upstream_timeout' | 'internal';

export interface ApiErrorBody { error: {code: ApiErrorCode; message: string; retryAfterSeconds?: number} }
