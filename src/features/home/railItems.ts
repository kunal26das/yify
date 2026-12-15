import type {DiaryEntry} from '@/core/domain/library';
import type {EntryKey, TitleKey} from '@/core/domain/keys';
import type {Provider} from '@/core/domain/providers';
import type {TitleSummary} from '@/core/domain/title';
import type {RailItem} from '@/core/ui/components/Rail';

export const NO_RAIL_ITEMS: readonly RailItem[] = [];

export function railItems(titles: readonly TitleSummary[], watched: ReadonlySet<EntryKey>, providerFor?: (key: TitleKey) => Provider | null): RailItem[] {
  return titles.map((title) => ({
    kind: 'media',
    media: {kind: 'title', title},
    watched: watched.has(title.key),
    provider: providerFor?.(title.key) ?? null,
  }));
}

export function watchedKeys(entries: readonly DiaryEntry[]): ReadonlySet<EntryKey> {
  return new Set(entries.map((entry) => entry.key));
}

export function sameKeys(a: ReadonlySet<EntryKey>, b: ReadonlySet<EntryKey>): boolean {
  if (a.size !== b.size) return false;
  for (const key of a) if (!b.has(key)) return false;
  return true;
}
