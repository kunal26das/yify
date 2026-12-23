import type {ShowSummary} from '@/core/domain/catalog';
import type {DiaryEntry, LibraryEntry} from '@/core/domain/library';
import type {EntryKey, TitleKey} from '@/core/domain/keys';
import type {Provider} from '@/core/domain/providers';
import type {TitleSummary} from '@/core/domain/title';
import type {RailItem} from '@/core/ui/components/Rail';
import {showTitleSummary} from '@/features/title/public/showArtwork';
import {episodeCaption} from './copy';

export const NO_RAIL_ITEMS: readonly RailItem[] = [];
export const NO_ENTRIES: readonly LibraryEntry[] = [];

export function railItems(titles: readonly TitleSummary[], watched: ReadonlySet<EntryKey>, providerFor?: (key: TitleKey) => Provider | null): RailItem[] {
  return titles.map((title) => ({
    kind: 'media',
    media: {kind: 'title', title},
    watched: watched.has(title.key),
    provider: providerFor?.(title.key) ?? null,
  }));
}

export function showItems(shows: readonly ShowSummary[], watched: ReadonlySet<EntryKey>): RailItem[] {
  return shows.map((show) => ({
    kind: 'media',
    media: {kind: 'title', title: showTitleSummary(show, null)},
    watched: watched.has(show.key),
    subtitle: episodeCaption(show.latestEpisode.season, show.latestEpisode.episode),
  }));
}

export function entryItems(entries: readonly LibraryEntry[], watched: ReadonlySet<EntryKey>): RailItem[] {
  return entries.map((entry) => ({
    kind: 'media',
    media: {kind: 'entry', key: entry.key, snapshot: entry.snapshot},
    watched: watched.has(entry.key),
  }));
}

export function libraryEntries(entries: readonly LibraryEntry[]): readonly LibraryEntry[] {
  return entries.length === 0 ? NO_ENTRIES : entries;
}

export function sameEntries(a: readonly LibraryEntry[], b: readonly LibraryEntry[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry.key === b[index].key && entry.snapshot === b[index].snapshot);
}

export function watchedKeys(entries: readonly DiaryEntry[]): ReadonlySet<EntryKey> {
  return new Set(entries.map((entry) => entry.key));
}

export function sameKeys(a: ReadonlySet<EntryKey>, b: ReadonlySet<EntryKey>): boolean {
  if (a.size !== b.size) return false;
  for (const key of a) if (!b.has(key)) return false;
  return true;
}
