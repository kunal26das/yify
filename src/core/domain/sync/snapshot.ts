import {isImageRef} from '../artwork';
import type {TitleSnapshot} from '../library';
import {asRecord, canonicalJson, compareText} from './canonical';

export const SNAPSHOT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_TITLE_LENGTH = 300;
export const MAX_SLUG_LENGTH = 200;
export const MAX_GENRES = 6;
export const MAX_GENRE_LENGTH = 32;
export const UNAVAILABLE_TITLE = 'Title unavailable';
export const REMOVED_ENTRY_TITLE = 'Removed entry';

const CONTROL = /[\u0000-\u001f\u007f]/g;
const GENRE_NAME = /^[A-Za-z0-9][A-Za-z0-9 &'.-]*$/;

export type SnapshotFacts = Pick<TitleSnapshot, 'backdropPath' | 'rating' | 'genres'>;

export interface RawSnapshot {
  title?: unknown;
  year?: unknown;
  posterPath?: unknown;
  slug?: unknown;
  backdropPath?: unknown;
  rating?: unknown;
  genres?: unknown;
}

export interface SnapshotSource {
  title: string;
  year: number | null;
  posterPath: string | null;
  slug: string;
  backdropPath: string | null;
  rating: number | null;
  genres: readonly {name: string}[];
}

export interface LegacyFacts {
  backdropUrl?: string | null;
  rating?: number | null;
  genres?: readonly string[];
}

function cleanTitle(value: string): string {
  return value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH);
}

function cleanYear(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1000 && value <= 9999 ? value : null;
}

export function cleanPosterPath(value: unknown): string | null {
  return typeof value === 'string' && isImageRef(value) ? value : null;
}

function cleanSlug(value: unknown): string {
  return typeof value === 'string' && value.length <= MAX_SLUG_LENGTH && SNAPSHOT_SLUG.test(value) ? value : '';
}

export function cleanBackdropPath(value: unknown): string | null {
  return typeof value === 'string' && isImageRef(value) ? value : null;
}

export function cleanRating(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 && rounded <= 10 ? rounded : null;
}

export function cleanGenres(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const genres: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const name = item.replace(/\s+/g, ' ').trim();
    if (name.length > MAX_GENRE_LENGTH || !GENRE_NAME.test(name) || genres.includes(name)) continue;
    genres.push(name);
    if (genres.length === MAX_GENRES) break;
  }
  return genres;
}

export function snapshotFacts(data: RawSnapshot): SnapshotFacts {
  const facts: SnapshotFacts = {};
  const backdropPath = cleanBackdropPath(data.backdropPath);
  const rating = cleanRating(data.rating);
  const genres = cleanGenres(data.genres);
  if (backdropPath !== null) facts.backdropPath = backdropPath;
  if (rating !== null) facts.rating = rating;
  if (genres.length > 0) facts.genres = genres;
  return facts;
}

function snapshotFrom(data: RawSnapshot, title: string): TitleSnapshot {
  return {title, year: cleanYear(data.year), posterPath: cleanPosterPath(data.posterPath), slug: cleanSlug(data.slug), ...snapshotFacts(data)};
}

export function decodeSnapshot(value: unknown): TitleSnapshot | null {
  const data = asRecord(value);
  if (data === null || typeof data.title !== 'string') return null;
  const title = cleanTitle(data.title);
  return title.length === 0 ? null : snapshotFrom(data, title);
}

export function cleanSnapshot(snapshot: RawSnapshot): TitleSnapshot {
  return decodeSnapshot(snapshot) ?? {title: UNAVAILABLE_TITLE, year: cleanYear(snapshot.year), posterPath: null, slug: ''};
}

export function titleSnapshot(source: SnapshotSource): TitleSnapshot {
  return cleanSnapshot({
    title: source.title,
    year: source.year,
    posterPath: source.posterPath,
    slug: source.slug,
    backdropPath: source.backdropPath,
    rating: source.rating,
    genres: source.genres.map((genre) => genre.name),
  });
}

export function legacySnapshot(title: string | null | undefined, year: number | null | undefined, posterUrl: string | null = null, facts: LegacyFacts = {}): TitleSnapshot {
  const cleaned = typeof title === 'string' ? cleanTitle(title) : '';
  return snapshotFrom({year, posterPath: posterUrl, backdropPath: facts.backdropUrl, rating: facts.rating, genres: facts.genres}, cleaned.length > 0 ? cleaned : UNAVAILABLE_TITLE);
}

export function removedSnapshot(): TitleSnapshot {
  return {title: REMOVED_ENTRY_TITLE, year: null, posterPath: null, slug: ''};
}

function sameGenres(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a.length !== b.length) return false;
  return a.every((genre, index) => genre === b[index]);
}

export function sameSnapshot(a: TitleSnapshot, b: TitleSnapshot): boolean {
  return a.title === b.title
    && a.year === b.year
    && a.posterPath === b.posterPath
    && a.slug === b.slug
    && a.backdropPath === b.backdropPath
    && a.rating === b.rating
    && sameGenres(a.genres, b.genres);
}

function larger<T>(a: T | null | undefined, b: T | null | undefined, order: (x: T, y: T) => number): T | null | undefined {
  if (a === null || a === undefined) return b;
  if (b === null || b === undefined) return a;
  return order(a, b) >= 0 ? a : b;
}

function byNumber(a: number, b: number): number {
  return a - b;
}

function byGenres(a: readonly string[], b: readonly string[]): number {
  return compareText(canonicalJson(a), canonicalJson(b));
}

function known(title: string): string | null {
  return title === UNAVAILABLE_TITLE ? null : title;
}

function withOptionalFacts(base: TitleSnapshot, facts: {backdropPath: string | null | undefined; rating: number | null | undefined; genres: readonly string[] | null | undefined}): TitleSnapshot {
  if (facts.backdropPath !== null && facts.backdropPath !== undefined) base.backdropPath = facts.backdropPath;
  if (facts.rating !== null && facts.rating !== undefined) base.rating = facts.rating;
  if (facts.genres !== null && facts.genres !== undefined) base.genres = facts.genres;
  return base;
}

function reuse(result: TitleSnapshot, a: TitleSnapshot, b: TitleSnapshot): TitleSnapshot {
  if (sameSnapshot(result, a)) return a;
  return sameSnapshot(result, b) ? b : result;
}

export function joinSnapshots(a: TitleSnapshot, b: TitleSnapshot): TitleSnapshot {
  if (a === b) return a;
  const joined = withOptionalFacts({
    title: larger(known(a.title), known(b.title), compareText) ?? a.title,
    year: larger(a.year, b.year, byNumber) ?? null,
    posterPath: larger(a.posterPath, b.posterPath, compareText) ?? null,
    slug: larger(a.slug || null, b.slug || null, compareText) ?? '',
  }, {
    backdropPath: larger(a.backdropPath, b.backdropPath, compareText),
    rating: larger(a.rating, b.rating, byNumber),
    genres: larger(a.genres, b.genres, byGenres),
  });
  return reuse(joined, a, b);
}

export function fillSnapshot(current: TitleSnapshot, fresh: TitleSnapshot): TitleSnapshot {
  const filled = withOptionalFacts({
    title: known(current.title) ?? fresh.title,
    year: current.year ?? fresh.year,
    posterPath: current.posterPath ?? fresh.posterPath,
    slug: current.slug || fresh.slug,
  }, {
    backdropPath: current.backdropPath ?? fresh.backdropPath,
    rating: current.rating ?? fresh.rating,
    genres: current.genres ?? fresh.genres,
  });
  return sameSnapshot(filled, current) ? current : filled;
}
