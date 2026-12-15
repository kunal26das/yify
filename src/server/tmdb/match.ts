import type {TitleSummary} from '@/core/domain/title';
import type {TmdbRecord} from './dto';
import {record} from './dto';
import {dateOf, summary, yearOf} from './project';

export const YEAR_TOLERANCE = 1;

export function normalizeTitle(value: string): string {
  return value.normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function searchTerm(title: string): string {
  return title.trim().replace(/\s+/g, ' ');
}

function names(raw: TmdbRecord): string[] {
  return [raw.title, raw.original_title].filter((name): name is string => typeof name === 'string').map(normalizeTitle);
}

export function uniqueTitleMatch(results: readonly unknown[], title: string, year: number): TitleSummary | null {
  const wanted = normalizeTitle(title);
  if (!wanted) return null;
  const matches: TmdbRecord[] = [];
  for (const value of results) {
    const raw = record(value);
    if (raw === null || raw.adult === true) continue;
    const released = yearOf(dateOf(raw.release_date));
    if (released === null || Math.abs(released - year) > YEAR_TOLERANCE) continue;
    if (names(raw).includes(wanted)) matches.push(raw);
  }
  return matches.length === 1 ? summary(matches[0], 'movie') : null;
}
