import {memo, useMemo} from 'react';
import type {LibraryEntry} from '@/core/domain/library';
import type {EntryKey} from '@/core/domain/keys';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {Rail} from '@/core/ui/components/Rail';
import {entryItems, NO_RAIL_ITEMS} from '../railItems';

export interface WatchlistSectionProps {
  title: string;
  seeAll: string;
  entries: readonly LibraryEntry[];
  watched: ReadonlySet<EntryKey>;
  mounted: boolean;
  onOpen: (item: MediaCardItem) => void;
}

function WatchlistSectionView({title, seeAll, entries, watched, mounted, onOpen}: WatchlistSectionProps) {
  const items = useMemo(() => (mounted ? entryItems(entries, watched) : NO_RAIL_ITEMS), [mounted, entries, watched]);
  const link = useMemo(() => ({href: seeAll}), [seeAll]);
  return (
    <Rail
      title={title}
      variant="landscape"
      posterFallback
      items={items}
      status={mounted ? 'ready' : 'loading'}
      seeAll={link}
      surface="home"
      onOpen={onOpen}
    />
  );
}

export const WatchlistSection = memo(WatchlistSectionView);
