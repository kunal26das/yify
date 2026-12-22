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

export const RECORDED_OPERATIONS: readonly LegacyOperation[] = [
  {endpoint: 'movies', query: {limit: '4'}},
  {endpoint: 'movies', query: {page: '2', limit: '4', quality: '1080p', minimum_rating: '7', genre: 'action', sort_by: 'seeds', order_by: 'asc'}},
  {endpoint: 'movies', query: {limit: '4', query: 'matrix'}},
  {endpoint: 'movie', query: {id: '38698'}},
  {endpoint: 'suggestions', query: {id: '38698'}},
  {endpoint: 'parental-guides', query: {id: '38698'}},
  {endpoint: 'shows', query: {limit: '10'}},
  {endpoint: 'shows', query: {imdbId: '9100001'}},
  {endpoint: 'episodes', query: {imdbId: 'tt9100001'}},
];

export const MISSING_MOVIE_ID = '999999';

export function operationUrl(base: string, operation: LegacyOperation, version: string | null = '2'): string {
  const params = new URLSearchParams(operation.query);
  if (version !== null) params.set('v', version);
  const search = params.toString();
  return search ? `${base}/${operation.endpoint}?${search}` : `${base}/${operation.endpoint}`;
}
