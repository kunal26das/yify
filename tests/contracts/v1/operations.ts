import type {CatalogEndpoint} from './webCatalogParsers';

export interface LegacyOperation {
  endpoint: CatalogEndpoint;
  query: Readonly<Record<string, string>>;
}

export const LEGACY_OPERATIONS: readonly LegacyOperation[] = [
  {endpoint: 'movies', query: {page: '1', limit: '20', sort_by: 'date_added', order_by: 'desc'}},
  {endpoint: 'movies', query: {page: '1', limit: '20', quality: '1080p', minimum_rating: '7', genre: 'action', sort_by: 'seeds'}},
  {endpoint: 'movies', query: {page: '1', query: 'avengers'}},
  {endpoint: 'movie', query: {id: '8462'}},
  {endpoint: 'suggestions', query: {id: '8462'}},
  {endpoint: 'parental-guides', query: {id: '8462'}},
  {endpoint: 'shows', query: {page: '1', limit: '20'}},
  {endpoint: 'shows', query: {imdbId: '944947'}},
  {endpoint: 'episodes', query: {imdbId: 'tt0944947'}},
];

export const FIXTURE_OPERATIONS: readonly LegacyOperation[] = [
  {endpoint: 'movies', query: {query: 'nothing'}},
  {endpoint: 'movie', query: {id: '5523'}},
  {endpoint: 'suggestions', query: {id: '404'}},
];

export const EMPTY_BODIES: Readonly<Partial<Record<CatalogEndpoint, unknown>>> = {
  shows: {shows: [], pageNumber: 1, hasMore: false},
  episodes: [],
};

export function operationUrl(base: string, operation: LegacyOperation, version: string | null = '2'): string {
  const params = new URLSearchParams(operation.query);
  if (version !== null) params.set('v', version);
  return `${base}/${operation.endpoint}?${params}`;
}
