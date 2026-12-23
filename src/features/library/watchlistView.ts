import type {EntryKey} from '@/core/domain/keys';
import {titleKeyType} from '@/core/domain/keys';
import type {LibraryEntry} from '@/core/domain/library';
import {matchesQuery} from './textSearch';

export type WatchlistSort = 'added' | 'title' | 'year' | 'rating';

export interface WatchlistFilters {
  movies: boolean;
  tv: boolean;
  onServices: boolean;
  notWatched: boolean;
}

export const NO_FILTERS: WatchlistFilters = {movies: false, tv: false, onServices: false, notWatched: false};

export const SORT_LABELS: Readonly<Record<WatchlistSort, string>> = {
  added: 'Recently added',
  title: 'Title A–Z',
  year: 'Release year',
  rating: 'Rating',
};

export const SORT_ORDER: readonly WatchlistSort[] = ['added', 'title', 'year', 'rating'];

export interface WatchlistSelection {
  query: string;
  filters: WatchlistFilters;
  sort: WatchlistSort;
  isWatched(key: EntryKey): boolean;
  isOnServices(key: EntryKey): boolean;
  ratingOf(key: EntryKey): number | null;
}

export function hasFilters(filters: WatchlistFilters): boolean {
  return filters.movies || filters.tv || filters.onServices || filters.notWatched;
}

function typeMatches(key: EntryKey, filters: WatchlistFilters): boolean {
  if (filters.movies === filters.tv) return true;
  const type = titleKeyType(key);
  return filters.movies ? type === 'movie' : type === 'tv';
}

function compareTitles(a: LibraryEntry, b: LibraryEntry): number {
  return a.snapshot.title.localeCompare(b.snapshot.title, 'en', {sensitivity: 'base'}) || a.key.localeCompare(b.key);
}

function byAdded(a: LibraryEntry, b: LibraryEntry): number {
  return b.addedAt - a.addedAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

function nullsLast(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

export function selectWatchlist(entries: readonly LibraryEntry[], selection: WatchlistSelection): LibraryEntry[] {
  const {filters} = selection;
  const selected = entries.filter((entry) => {
    if (!matchesQuery(entry.snapshot.title, selection.query)) return false;
    if (!typeMatches(entry.key, filters)) return false;
    if (filters.notWatched && selection.isWatched(entry.key)) return false;
    if (filters.onServices && !selection.isOnServices(entry.key)) return false;
    return true;
  });
  if (selection.sort === 'title') return selected.sort(compareTitles);
  if (selection.sort === 'year') return selected.sort((a, b) => nullsLast(a.snapshot.year, b.snapshot.year) || byAdded(a, b));
  if (selection.sort === 'rating') {
    const ratings = new Map(selected.map((entry) => [entry.key, entry.snapshot.rating ?? selection.ratingOf(entry.key)]));
    return selected.sort((a, b) => nullsLast(ratings.get(a.key) ?? null, ratings.get(b.key) ?? null) || byAdded(a, b));
  }
  return selected.sort(byAdded);
}

export function titleCount(count: number): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'title' : 'titles'}`;
}
