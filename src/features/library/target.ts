import type {EntryKey, MediaType} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {TitleSnapshot} from '@/core/domain/library';
import type {MediaCardItem} from '@/core/navigation/hrefs';

export interface LibraryTarget {
  key: EntryKey;
  snapshot: TitleSnapshot;
}

export function entryItem(target: LibraryTarget): MediaCardItem {
  return {kind: 'entry', key: target.key, snapshot: target.snapshot};
}

export function targetOf(item: MediaCardItem): LibraryTarget {
  if (item.kind === 'entry') return {key: item.key, snapshot: item.snapshot};
  const {key, title, year, posterPath, slug} = item.title;
  return {key, snapshot: {title, year, posterPath, slug}};
}

export function contentTypeOf(key: EntryKey): MediaType {
  return parseTitleKey(key)?.type ?? 'movie';
}
