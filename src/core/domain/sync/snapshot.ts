import {isImageRef} from '../artwork';
import type {TitleSnapshot} from '../library';
import {asRecord} from './canonical';

export const SNAPSHOT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_TITLE_LENGTH = 300;
export const MAX_SLUG_LENGTH = 200;
export const UNAVAILABLE_TITLE = 'Title unavailable';
export const REMOVED_ENTRY_TITLE = 'Removed entry';

const CONTROL = /[\u0000-\u001f\u007f]/g;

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

export function decodeSnapshot(value: unknown): TitleSnapshot | null {
  const data = asRecord(value);
  if (data === null || typeof data.title !== 'string') return null;
  const title = cleanTitle(data.title);
  if (title.length === 0) return null;
  return {title, year: cleanYear(data.year), posterPath: cleanPosterPath(data.posterPath), slug: cleanSlug(data.slug)};
}

export function cleanSnapshot(snapshot: TitleSnapshot): TitleSnapshot {
  return decodeSnapshot(snapshot) ?? {title: UNAVAILABLE_TITLE, year: cleanYear(snapshot.year), posterPath: null, slug: ''};
}

export function legacySnapshot(title: string | null | undefined, year: number | null | undefined, posterUrl: string | null = null): TitleSnapshot {
  const cleaned = typeof title === 'string' ? cleanTitle(title) : '';
  return {title: cleaned.length > 0 ? cleaned : UNAVAILABLE_TITLE, year: cleanYear(year), posterPath: cleanPosterPath(posterUrl), slug: ''};
}

export function removedSnapshot(): TitleSnapshot {
  return {title: REMOVED_ENTRY_TITLE, year: null, posterPath: null, slug: ''};
}

export function sameSnapshot(a: TitleSnapshot, b: TitleSnapshot): boolean {
  return a.title === b.title && a.year === b.year && a.posterPath === b.posterPath && a.slug === b.slug;
}
