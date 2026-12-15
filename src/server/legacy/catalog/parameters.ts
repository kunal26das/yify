export const MOVIE_PARAMETERS = ['page', 'limit', 'query', 'quality', 'minimum_rating', 'genre', 'sort_by', 'order_by'] as const;
export const QUALITIES = ['', '480p', '720p', '1080p', '1080p.x265', '2160p', '3D'] as const;
export const GENRES = ['', 'action', 'adventure', 'animation', 'comedy', 'crime', 'documentary', 'drama', 'fantasy', 'horror',
  'mystery', 'romance', 'sci-fi', 'thriller', 'war', 'western'] as const;
export const SORTS = ['date_added', 'title', 'year', 'rating', 'download_count', 'like_count', 'seeds', 'peers'] as const;
export const SWARM_SORTS: ReadonlySet<string> = new Set(['download_count', 'seeds', 'peers']);

export class InvalidCatalogRequest extends Error {
  constructor() {
    super('Invalid catalog request');
    this.name = 'InvalidCatalogRequest';
  }
}

export interface ListMoviesParams {
  page: number;
  limit?: number;
  query?: string;
  quality?: string;
  minimum_rating?: number;
  genre?: string;
  sort_by?: string;
  order_by?: 'asc' | 'desc';
}

export type CatalogRequest = (
  | {operation: 'movies'; params: ListMoviesParams}
  | {operation: 'movie' | 'suggestions' | 'parental-guides'; id: number}
  | {operation: 'shows'}
  | {operation: 'episodes'}
  | {operation: 'anime'}
  | {operation: 'access'}
) & {version: 1 | 2};

function integer(value: string | null, maximum: number, fallback?: number): number {
  if (value === null && fallback !== undefined) return fallback;
  if (value === null || !/^[1-9]\d*$/.test(value)) throw new InvalidCatalogRequest();
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) throw new InvalidCatalogRequest();
  return parsed;
}

function choice(value: string | null, values: readonly string[]): string | undefined {
  if (value === null) return undefined;
  if (!values.includes(value)) throw new InvalidCatalogRequest();
  return value;
}

function imdb(value: string | null): string {
  if (!value || !/^(?:tt)?\d{1,12}$/.test(value)) throw new InvalidCatalogRequest();
  const digits = value.replace(/^tt/, '');
  if (!/[1-9]/.test(digits)) throw new InvalidCatalogRequest();
  return digits;
}

function freeText(value: string | null): string | undefined {
  if (value !== null && (value.length > 200 || /[\u0000-\u001f\u007f]/.test(value))) throw new InvalidCatalogRequest();
  return value?.trim() || undefined;
}

function allowedParameters(operation: string): readonly string[] | null {
  switch (operation) {
    case 'movies':
      return MOVIE_PARAMETERS;
    case 'access':
      return [];
    case 'anime':
      return ['query', 'category'];
    case 'shows':
      return ['page', 'limit', 'imdbId'];
    case 'episodes':
      return ['imdbId'];
    case 'movie':
    case 'suggestions':
    case 'parental-guides':
      return ['id'];
    default:
      return null;
  }
}

export function parseCatalogRequest(operation: string, params: URLSearchParams): CatalogRequest {
  const allowed = allowedParameters(operation);
  const keys = [...params.keys()];
  if (allowed === null || keys.some((key) => key !== 'v' && !allowed.includes(key)) || new Set(keys).size !== keys.length) {
    throw new InvalidCatalogRequest();
  }
  const requestedVersion = params.get('v');
  if (requestedVersion !== null && requestedVersion !== '2') throw new InvalidCatalogRequest();
  const version = requestedVersion === '2' ? 2 : 1;
  switch (operation) {
    case 'access':
      return {operation, version};
    case 'anime':
      freeText(params.get('query'));
      choice(params.get('category'), ['all', 'english', 'non-english', 'raw', 'music-video']);
      return {operation, version};
    case 'movies': {
      const minimumRating = params.get('minimum_rating');
      if (minimumRating !== null && !/^(?:[0-9](?:\.\d)?|10(?:\.0)?)$/.test(minimumRating)) throw new InvalidCatalogRequest();
      return {operation, version, params: {
        page: integer(params.get('page'), 10_000, 1),
        limit: params.has('limit') ? integer(params.get('limit'), 50) : undefined,
        query: freeText(params.get('query')),
        quality: choice(params.get('quality'), QUALITIES),
        minimum_rating: minimumRating === null ? undefined : Number(minimumRating),
        genre: choice(params.get('genre'), GENRES),
        sort_by: choice(params.get('sort_by'), SORTS),
        order_by: choice(params.get('order_by'), ['asc', 'desc']) as 'asc' | 'desc' | undefined,
      }};
    }
    case 'shows':
      integer(params.get('page'), 10_000, 1);
      if (params.has('limit')) integer(params.get('limit'), 50);
      if (params.has('imdbId')) imdb(params.get('imdbId'));
      return {operation, version};
    case 'episodes':
      imdb(params.get('imdbId'));
      return {operation, version};
    default:
      return {operation: operation as 'movie' | 'suggestions' | 'parental-guides', version, id: integer(params.get('id'), 2_147_483_647)};
  }
}

export function upstreamListParams(params: ListMoviesParams): Record<string, string> {
  const query: Record<string, string> = {page: String(params.page), limit: String(params.limit ?? 20)};
  if (params.query?.trim()) query.query_term = params.query.trim();
  if (params.quality) query.quality = params.quality;
  if (params.minimum_rating != null && params.minimum_rating > 0) query.minimum_rating = String(params.minimum_rating);
  if (params.genre?.trim()) query.genre = params.genre.trim();
  if (params.sort_by) query.sort_by = SWARM_SORTS.has(params.sort_by) ? 'like_count' : params.sort_by;
  if (params.order_by) query.order_by = params.order_by;
  return query;
}
