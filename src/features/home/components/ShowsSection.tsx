import {memo, useMemo} from 'react';
import type {ShowSummary} from '@/core/domain/catalog';
import type {EntryKey} from '@/core/domain/keys';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {Rail} from '@/core/ui/components/Rail';
import {NO_RAIL_ITEMS, showItems} from '../railItems';

export interface ShowsSectionProps {
  title: string;
  seeAll: string;
  shows: readonly ShowSummary[] | null;
  watched: ReadonlySet<EntryKey>;
  mounted: boolean;
  onOpen: (item: MediaCardItem) => void;
}

function ShowsSectionView({title, seeAll, shows, watched, mounted, onOpen}: ShowsSectionProps) {
  const list = mounted ? shows : null;
  const items = useMemo(() => (list === null ? NO_RAIL_ITEMS : showItems(list, watched)), [list, watched]);
  const link = useMemo(() => ({href: seeAll}), [seeAll]);
  return (
    <Rail
      title={title}
      variant="landscape"
      items={items}
      status={list === null ? 'loading' : 'ready'}
      seeAll={link}
      surface="home"
      onOpen={onOpen}
    />
  );
}

export const ShowsSection = memo(ShowsSectionView);
