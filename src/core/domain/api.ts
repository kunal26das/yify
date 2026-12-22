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

export interface ResolvedTitle {
  key: TitleKey;
  slug: string;
  title: string;
  year: number | null;
  posterPath: string | null;
  imdbId: string | null;
}

export interface LegacyMovieResponse { v: 2; v1Id: number; imdbId: string; match: ResolvedTitle; path: string }
export interface V1Candidate { id: number; title: string | null; year: number | null }
export interface ResolveRequest { imdb: string[]; v1: V1Candidate[] }
export interface ResolveResponse {
  v: 2;
  imdb: Record<string, ResolvedTitle | null>;
  v1: Record<string, ResolvedTitle | null>;
  failed: {imdb: string[]; v1: number[]};
}
export interface GeoResponse { v: 2; country: RegionCode | null }
export interface HealthResponse { v: 2; ok: true; upstream: 'ok' }

export type ApiErrorCode =
  | 'invalid_request' | 'not_found' | 'method_not_allowed' | 'payload_too_large'
  | 'rate_limited' | 'upstream_rate_limited' | 'upstream_unavailable' | 'upstream_timeout' | 'internal';

export interface ApiErrorBody { error: {code: ApiErrorCode; message: string; retryAfterSeconds?: number} }
