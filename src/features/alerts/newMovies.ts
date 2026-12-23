import type {CatalogQuality, MovieSummary} from '@/core/domain/catalog';

export interface AlertMovie {
  id: number;
  title: string;
  year: number | null;
  rating: number;
  genres: string[];
}

export type AlertData = {movieId: number; kind?: 'daily-pick'; dateKey?: string} | {count: number};

export interface AlertContent {
  title: string;
  body: string;
  data: AlertData;
}

export interface AlertFilter {
  minimumRating: number;
  genre: string | null;
}

export const NOTIFICATION_BURST_LIMIT = 5;
export const MAX_CATALOG_MOVIES = 200;
const MAX_MOVIE_ID = 2_147_483_647;
const MAX_GENRES = 20;

export function isAlertMovieId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_MOVIE_ID;
}

export function alertMoviesFrom(results: readonly MovieSummary[]): AlertMovie[] {
  return results.map((movie) => ({
    id: movie.id,
    title: movie.title,
    year: movie.year,
    rating: movie.rating ?? 0,
    genres: movie.genres.map((genre) => genre.name),
  }));
}

function finiteRating(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function movieYear(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

export function catalogMovies(value: unknown): AlertMovie[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const movies: AlertMovie[] = [];
  for (const item of value.slice(0, MAX_CATALOG_MOVIES)) {
    if (typeof item !== 'object' || item === null) continue;
    const movie = item as Record<string, unknown>;
    const {id, title, genres} = movie;
    if (!isAlertMovieId(id) || typeof title !== 'string' || !Array.isArray(genres) || seen.has(id)) continue;
    if (genres.some((genre) => typeof genre !== 'string')) continue;
    seen.add(id);
    movies.push({id, title, year: movieYear(movie.year), rating: finiteRating(movie.rating), genres: (genres as string[]).slice(0, MAX_GENRES)});
  }
  return movies;
}

export function selectNewMovies(cachedIds: ReadonlySet<number>, movies: readonly AlertMovie[]): AlertMovie[] {
  return movies.filter((movie) => !cachedIds.has(movie.id));
}

export function buildNotificationContent(newMovies: readonly AlertMovie[]): AlertContent {
  if (newMovies.length === 1) {
    const movie = newMovies[0];
    return {title: 'New movie added', body: movie.title, data: {movieId: movie.id}};
  }
  return {
    title: `${newMovies.length} new movies`,
    body: newMovies.slice(0, 3).map((movie) => movie.title).join(', '),
    data: {count: newMovies.length},
  };
}

export function filterNotifiableMovies(movies: readonly AlertMovie[], filter: AlertFilter): AlertMovie[] {
  const genre = (filter.genre ?? '').trim().toLowerCase();
  return movies.filter((movie) => {
    if (filter.minimumRating > 0 && movie.rating < filter.minimumRating) return false;
    if (!genre) return true;
    return movie.genres.some((value) => value.trim().toLowerCase() === genre);
  });
}

export function isWithinQuietHours(now: Date, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false;
  const hour = now.getHours();
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export function quietHoursEndAt(now: Date, startHour: number, endHour: number): Date | null {
  if (!isWithinQuietHours(now, startHour, endHour)) return null;
  const end = new Date(now.getTime());
  end.setMinutes(0, 0, 0);
  if (now.getHours() >= endHour) end.setDate(end.getDate() + 1);
  end.setHours(endHour);
  return end;
}

export function buildNotificationBatch(newMovies: readonly AlertMovie[], perTitle: boolean, limit: number): AlertContent[] {
  if (!perTitle || newMovies.length > limit) return [buildNotificationContent(newMovies)];
  return newMovies.map((movie) => buildNotificationContent([movie]));
}

export function qualityKey(quality: CatalogQuality | null): string {
  return quality ?? 'all';
}

export function notificationQuerySignature(quality: CatalogQuality | null): string {
  return `q:${qualityKey(quality)}`;
}
