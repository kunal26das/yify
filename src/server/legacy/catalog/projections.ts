import {decoded, HASH, text} from '@/server/http/text';
import type {YtsRecord} from '@/server/legacy/yts/dto';
import {ytsRecord} from '@/server/legacy/yts/dto';
import type {ListMoviesParams} from './parameters';

export interface CatalogProjectionOptions {
  version: 1 | 2;
}

const UNSAFE_IMAGE = /(?:magnet\s*:|urn\s*:|btih|btmh|bittorrent|\.torrent(?:\b|$)|(?:^|[/_.?&=-])downloads?(?:[/_.?&=-]|$))/i;
const IMAGE_EXTENSION = /\.(?:avif|gif|jpe?g|png|webp)$/i;
const TORRENT_FILE = /\b[^\s<>"']+\.torrent(?:[?#][^\s<>"']*)?/gi;

export const SHOWS_RESPONSE = {shows: [], pageNumber: 1, hasMore: false} as const;
export const EPISODES_RESPONSE: readonly never[] = [];

function catalogText(value: unknown, maximum: number = 20_000): string {
  return text(value, maximum, TORRENT_FILE);
}

function identifier(value: unknown, pattern: RegExp): string {
  return typeof value === 'string' && pattern.test(value) ? value : '';
}

function number(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function list<T>(value: unknown, project: (item: T) => T | unknown, maximum: number): unknown[] {
  return Array.isArray(value) ? value.slice(0, maximum).map((item) => project(item as T)) : [];
}

function publicImageHost(hostname: string): boolean {
  return /^[a-z\d](?:[a-z\d.-]*[a-z\d])?\.[a-z]{2,}$/i.test(hostname)
    && !/(?:^|\.)(?:localhost|local|internal|test|invalid|example)$/i.test(hostname);
}

export function artworkUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'https:') return trimmed;
    if (url.protocol !== 'http:') return undefined;
    url.protocol = 'https:';
    return url.href;
  } catch {
    return undefined;
  }
}

export function safeImageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4096 || /[\s\\]/.test(value)) return undefined;
  const inspected = decoded(value);
  HASH.lastIndex = 0;
  if (UNSAFE_IMAGE.test(inspected) || HASH.test(inspected) || /%[a-f\d]{2}/i.test(inspected)) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || !publicImageHost(url.hostname)) return undefined;
    if (url.search || !IMAGE_EXTENSION.test(url.pathname)) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function present(value: string | undefined): value is string {
  return value !== undefined;
}

function imageList(values: readonly (string | undefined)[]): string[] {
  return values.slice(0, 30).map((value) => safeImageUrl(value)).filter(present);
}

function posterUrls(dto: YtsRecord): string[] {
  const ladder = [dto.medium_cover_image, dto.large_cover_image].map(artworkUrl).filter(present);
  if (ladder.length > 0) return imageList([...new Set(ladder)]);
  return imageList([artworkUrl(dto.small_cover_image)]);
}

function backdropUrl(dto: YtsRecord): string | undefined {
  return artworkUrl(dto.background_image_original) ?? artworkUrl(dto.background_image);
}

function screenshotUrls(dto: YtsRecord): string[] {
  return imageList([
    artworkUrl(dto.large_screenshot_image1) ?? artworkUrl(dto.medium_screenshot_image1),
    artworkUrl(dto.large_screenshot_image2) ?? artworkUrl(dto.medium_screenshot_image2),
    artworkUrl(dto.large_screenshot_image3) ?? artworkUrl(dto.medium_screenshot_image3),
  ]);
}

function genres(value: unknown): string[] {
  const names = Array.isArray(value) ? value.filter((genre): genre is string => typeof genre === 'string' && genre.trim().length > 0) : [];
  return names.slice(0, 30).map((genre) => catalogText(genre, 60));
}

export function projectMovie(value: unknown) {
  const dto = ytsRecord(value) ? value : {};
  const backdrop = backdropUrl(dto);
  return {
    id: number(dto.id),
    imdbCode: identifier(dto.imdb_code, /^tt\d{1,12}$/),
    title: catalogText(dto.title, 300),
    titleLong: catalogText(dto.title_long, 400),
    year: number(dto.year),
    rating: number(dto.rating),
    runtimeMinutes: number(dto.runtime),
    genres: genres(dto.genres),
    summary: catalogText(dto.summary),
    language: catalogText(dto.language, 60),
    mpaRating: catalogText(dto.mpa_rating, 60),
    posterUrls: posterUrls(dto),
    backgroundImageUrl: safeImageUrl(backdrop),
    ytTrailerCode: identifier(dto.yt_trailer_code, /^[a-zA-Z\d_-]{11}$/) || undefined,
    thumbnailUrls: backdrop === undefined ? undefined : imageList([backdrop]),
  };
}

function projectCastMember(value: unknown) {
  const dto = ytsRecord(value) ? value : {};
  return {
    name: catalogText(dto.name, 200),
    character: catalogText(dto.character_name, 300),
    imdbCode: identifier(dto.imdb_code, /^(?:nm)?\d{1,12}$/) || undefined,
    imageUrl: safeImageUrl(artworkUrl(dto.url_small_image)),
  };
}

export function projectMovieDetails(value: unknown, options: CatalogProjectionOptions) {
  const dto = ytsRecord(value) ? value : {};
  const screenshots = screenshotUrls(dto);
  return {
    ...projectMovie(dto),
    descriptionIntro: dto.description_intro === undefined ? undefined : catalogText(dto.description_intro),
    descriptionFull: catalogText(dto.description_full),
    synopsis: catalogText(dto.synopsis),
    ytTrailerCode: identifier(dto.yt_trailer_code, /^[a-zA-Z\d_-]{11}$/),
    likeCount: dto.like_count === undefined ? undefined : number(dto.like_count),
    screenshotUrls: screenshots,
    screenshotThumbUrls: screenshots,
    cast: list(dto.cast, projectCastMember, 100),
    ...(options.version === 2 ? {torrents: []} : {}),
  };
}

export function projectParentalGuides(value: unknown) {
  return list(value, (guide: unknown) => {
    const dto = ytsRecord(guide) ? guide : {};
    return {type: catalogText(dto.type, 100), text: catalogText(dto.parental_guide_text)};
  }, 100);
}

export function projectMovieList(data: YtsRecord, params: ListMoviesParams) {
  const movies = Array.isArray(data.movies) ? data.movies : [];
  const pageNumber = number(data.page_number);
  const movieCount = number(data.movie_count);
  const limit = number(data.limit);
  const limitUsed = params.limit ?? 20;
  const hasMore = movies.length > 0 && (pageNumber * limit < movieCount || movies.length >= limitUsed);
  return {movies: list(movies, projectMovie, 50), pageNumber, movieCount, hasMore};
}

export function projectSuggestions(data: YtsRecord) {
  return list(Array.isArray(data.movies) ? data.movies : [], projectMovie, 50);
}
