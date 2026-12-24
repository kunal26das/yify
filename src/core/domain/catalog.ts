import type {TitleKey} from './keys';
import type {Paged} from './search';
import type {TitleSummary, Video} from './title';

export const CATALOG_GENRES = [
  {slug: 'action', name: 'Action'},
  {slug: 'adventure', name: 'Adventure'},
  {slug: 'animation', name: 'Animation'},
  {slug: 'comedy', name: 'Comedy'},
  {slug: 'crime', name: 'Crime'},
  {slug: 'documentary', name: 'Documentary'},
  {slug: 'drama', name: 'Drama'},
  {slug: 'fantasy', name: 'Fantasy'},
  {slug: 'horror', name: 'Horror'},
  {slug: 'mystery', name: 'Mystery'},
  {slug: 'romance', name: 'Romance'},
  {slug: 'sci-fi', name: 'Sci-Fi'},
  {slug: 'thriller', name: 'Thriller'},
  {slug: 'war', name: 'War'},
  {slug: 'western', name: 'Western'},
] as const;

export type CatalogGenre = (typeof CATALOG_GENRES)[number]['slug'];

export const CATALOG_QUALITIES = ['480p', '720p', '1080p', '1080p.x265', '2160p', '3D'] as const;
export type CatalogQuality = (typeof CATALOG_QUALITIES)[number];

export const CATALOG_SORTS = ['date_added', 'title', 'year', 'rating', 'download_count', 'like_count', 'seeds', 'peers'] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];

export const CATALOG_ORDERS = ['desc', 'asc'] as const;
export type CatalogOrder = (typeof CATALOG_ORDERS)[number];

export const MAX_MINIMUM_RATING = 9;
export const CATALOG_PAGE_SIZE = 50;
export const CATALOG_PAGES_PER_BATCH = 2;

export const QUALITY_LABELS: Readonly<Record<CatalogQuality, string>> = {
  '480p': '480p',
  '720p': '720p',
  '1080p': '1080p',
  '1080p.x265': '1080p x265',
  '2160p': '2160p',
  '3D': '3D',
};

export const SORT_LABELS: Readonly<Record<CatalogSort, string>> = {
  date_added: 'Date added',
  title: 'Title',
  year: 'Year',
  rating: 'Rating',
  download_count: 'Downloads',
  like_count: 'Likes',
  seeds: 'Seeds',
  peers: 'Peers',
};

export const ORDER_LABELS: Readonly<Record<CatalogOrder, string>> = {
  desc: 'Descending',
  asc: 'Ascending',
};

export interface CatalogQuery {
  genre: CatalogGenre | null;
  quality: CatalogQuality | null;
  minimumRating: number;
  sort: CatalogSort;
  order: CatalogOrder;
  page: number;
}

export type CatalogFilters = Omit<CatalogQuery, 'page'>;

export const DEFAULT_CATALOG_QUERY: CatalogQuery = {
  genre: null,
  quality: null,
  minimumRating: 0,
  sort: 'date_added',
  order: 'desc',
  page: 1,
};

export const DEFAULT_CATALOG_FILTERS: CatalogFilters = {
  genre: DEFAULT_CATALOG_QUERY.genre,
  quality: DEFAULT_CATALOG_QUERY.quality,
  minimumRating: DEFAULT_CATALOG_QUERY.minimumRating,
  sort: DEFAULT_CATALOG_QUERY.sort,
  order: DEFAULT_CATALOG_QUERY.order,
};

export function isCatalogGenre(value: unknown): value is CatalogGenre {
  return typeof value === 'string' && CATALOG_GENRES.some((genre) => genre.slug === value);
}

export function isCatalogQuality(value: unknown): value is CatalogQuality {
  return typeof value === 'string' && (CATALOG_QUALITIES as readonly string[]).includes(value);
}

export function isCatalogSort(value: unknown): value is CatalogSort {
  return typeof value === 'string' && (CATALOG_SORTS as readonly string[]).includes(value);
}

export function isCatalogOrder(value: unknown): value is CatalogOrder {
  return typeof value === 'string' && (CATALOG_ORDERS as readonly string[]).includes(value);
}

export function isMinimumRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_MINIMUM_RATING;
}

export function decodeCatalogFilters(value: unknown): CatalogFilters | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const {genre, quality, minimumRating, sort, order} = value as Record<string, unknown>;
  if (!(genre === null || isCatalogGenre(genre)) || !(quality === null || isCatalogQuality(quality))) return undefined;
  if (!isMinimumRating(minimumRating) || !isCatalogSort(sort) || !isCatalogOrder(order)) return undefined;
  return {genre, quality, minimumRating, sort, order};
}

export function sameFilters(a: CatalogFilters, b: CatalogFilters): boolean {
  return a.genre === b.genre && a.quality === b.quality && a.minimumRating === b.minimumRating && a.sort === b.sort && a.order === b.order;
}

export function genreName(slug: CatalogGenre): string {
  return CATALOG_GENRES.find((genre) => genre.slug === slug)?.name ?? slug;
}

export function catalogQuery(filters: CatalogFilters, page: number = 1): CatalogQuery {
  return {genre: filters.genre, quality: filters.quality, minimumRating: filters.minimumRating, sort: filters.sort, order: filters.order, page};
}

export type MovieRailId = 'just-added' | 'top-10' | 'uhd' | 'top-rated' | 'loved';
export type CatalogRailId = MovieRailId | 'latest-episodes';
export type GenreRailId = `genre-${CatalogGenre}`;

export const GENRE_RAIL_SIZE = 20;
export const MIN_SHELF_MOVIES = 5;
export const MAX_SHELF_PAGES = 5;

export function genreForName(name: string): CatalogGenre | null {
  const value = name.trim().toLowerCase();
  return CATALOG_GENRES.find((genre) => genre.slug === value)?.slug ?? null;
}

export function genreRailId(genre: CatalogGenre): GenreRailId {
  return `genre-${genre}`;
}

export function genreRailQuery(genre: CatalogGenre): CatalogQuery {
  return {...DEFAULT_CATALOG_QUERY, genre, sort: 'download_count', order: 'desc'};
}

export interface MovieGenre {
  name: string;
  slug: CatalogGenre | null;
}

export interface MovieSummary extends Omit<TitleSummary, 'type'> {
  type: 'movie';
}

export interface CatalogHeroItem extends MovieSummary {
  trailer: Video | null;
}

export interface CatalogCastMember {
  name: string;
  character: string;
  profilePath: string | null;
}

export interface MovieTitle extends MovieSummary {
  posterLargePath: string | null;
  runtimeMinutes: number | null;
  certification: string | null;
  imdbId: string | null;
  downloadCount: number | null;
  trailer: Video | null;
  screenshots: string[];
  cast: CatalogCastMember[];
  recommendations: MovieSummary[];
}

export interface Release {
  quality: string;
  type: string;
  codec: string;
  bitDepth: string;
  audioChannels: string;
  size: string;
  seeds: number;
  peers: number;
}

export interface EpisodeRelease {
  id: number;
  season: number;
  episode: number;
  name: string;
  sizeBytes: number;
  seeds: number;
  peers: number;
  releasedAt: string;
}

export interface ShowSummary {
  key: TitleKey;
  type: 'tv';
  id: number;
  imdbId: string;
  slug: string;
  title: string;
  episodeCount: number;
  latestEpisode: EpisodeRelease;
  updatedAt: string;
  thumbnailPath: string | null;
}

export interface ShowSeasonSummary {
  season: number;
  releaseCount: number;
}

export type ShowReleaseStatus = 'available' | 'unavailable';

export const FRESH_SHOW_PARAM = 'fresh';

export interface ShowDetails {
  key: TitleKey;
  type: 'tv';
  id: number;
  imdbId: string;
  slug: string;
  title: string | null;
  thumbnailPath: string | null;
  updatedAt: string | null;
  latestEpisode: EpisodeRelease | null;
  releaseStatus: ShowReleaseStatus;
  releaseCount: number;
  seasons: ShowSeasonSummary[];
}

export type AnimeCategory = 'english' | 'non-english' | 'raw' | 'music-video';

export interface AnimeRelease {
  id: number;
  title: string;
  category: AnimeCategory;
  uploadedAt: string;
  size: string;
  seeds: number;
  peers: number;
  downloadCount: number;
}

export type CatalogRail =
  | {id: MovieRailId; kind: 'landscape' | 'ranked' | 'posters'; items: MovieSummary[]}
  | {id: 'latest-episodes'; kind: 'shows'; items: ShowSummary[]};

export interface CatalogPage<T> extends Paged<T> {
  hasMore: boolean;
}

export function catalogBatchPages(firstPage: number): number[] {
  return Array.from({length: CATALOG_PAGES_PER_BATCH}, (_, offset) => firstPage + offset);
}

export function mergeCatalogBatch<T extends {key: string}>(pages: readonly [CatalogPage<T>, ...CatalogPage<T>[]]): CatalogPage<T> {
  const first = pages[0];
  const last = pages[pages.length - 1];
  const seen = new Set<string>();
  const results: T[] = [];
  for (const page of pages) {
    for (const item of page.results) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      results.push(item);
    }
  }
  return {
    page: last.page,
    totalPages: first.totalPages,
    totalResults: first.totalResults,
    hasMore: pages.every((page) => page.results.length > 0) && last.hasMore,
    results,
  };
}

export interface CatalogHomeResponse {
  v: 2;
  generatedAt: string;
  hero: CatalogHeroItem[];
  rails: CatalogRail[];
}

export interface CatalogListResponse extends CatalogPage<MovieSummary> {
  v: 2;
}

export interface CatalogSearchResponse extends CatalogPage<MovieSummary> {
  v: 2;
  q: string;
}

export interface MovieTitleResponse {
  v: 2;
  title: MovieTitle;
}

export interface MovieReleasesResponse {
  v: 2;
  key: TitleKey;
  releases: Release[];
}

export interface ShowsResponse {
  v: 2;
  page: number;
  hasMore: boolean;
  results: ShowSummary[];
}

export interface ShowResponse {
  v: 2;
  show: ShowDetails;
}

export interface ShowSeasonResponse {
  v: 2;
  key: TitleKey;
  season: number;
  episodes: EpisodeRelease[];
}

export interface AnimeResponse {
  v: 2;
  releases: AnimeRelease[];
}
