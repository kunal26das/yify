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

export interface CatalogQuery {
  genre: CatalogGenre | null;
  quality: CatalogQuality | null;
  minimumRating: number;
  sort: CatalogSort;
  order: CatalogOrder;
  page: number;
}

export const DEFAULT_CATALOG_QUERY: CatalogQuery = {
  genre: null,
  quality: null,
  minimumRating: 0,
  sort: 'date_added',
  order: 'desc',
  page: 1,
};

export type MovieRailId = 'just-added' | 'top-10' | 'uhd' | 'top-rated' | 'loved';
export type CatalogRailId = MovieRailId | 'latest-episodes';
export type GenreRailId = `genre-${CatalogGenre}`;

export const GENRE_RAIL_SIZE = 20;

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

export interface MovieSummary extends Omit<TitleSummary, 'type' | 'genreIds' | 'genres'> {
  type: 'movie';
  genres: MovieGenre[];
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
