import type {EntryKey} from '@/core/domain/keys';
import type {TitleSnapshot} from '@/core/domain/library';
import {titleSnapshot} from '@/core/domain/sync/snapshot';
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
  return {key: item.title.key, snapshot: titleSnapshot(item.title)};
}
