import {memo, useCallback, useMemo} from 'react';
import type {MovieSummary} from '@/core/domain/catalog';
import type {EntryKey} from '@/core/domain/keys';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import type {RailProps} from '@/core/ui/components/Rail';
import {Rail} from '@/core/ui/components/Rail';
import type {HomeShelf, ShelfId} from '../homeSections';
import {shelfHref} from '../homeSections';
import {NO_RAIL_ITEMS, railItems} from '../railItems';
import type {ShelfStatus} from '../shelfSelection';

export interface ShelfSectionProps {
  shelf: HomeShelf;
  movies: readonly MovieSummary[];
  status: ShelfStatus;
  watched: ReadonlySet<EntryKey>;
  mounted: boolean;
  onOpen: (item: MediaCardItem) => void;
  onRetry: (id: ShelfId) => void;
}

const NO_MOVIES: readonly MovieSummary[] = [];

export function railStatus(status: ShelfStatus, mounted: boolean): RailProps['status'] {
  if (!mounted || status === 'idle' || status === 'loading') return 'loading';
  return status === 'error' ? 'error' : 'ready';
}

function ShelfSectionView({shelf, movies, status, watched, mounted, onOpen, onRetry}: ShelfSectionProps) {
  const shown = mounted ? movies : NO_MOVIES;
  const items = useMemo(() => (shown.length === 0 ? NO_RAIL_ITEMS : railItems(shown, watched)), [shown, watched]);
  const seeAll = useMemo(() => ({href: shelfHref(shelf)}), [shelf]);
  const retry = useCallback(() => onRetry(shelf.id), [onRetry, shelf.id]);
  return (
    <Rail
      title={shelf.title}
      subtitle={shelf.subtitle ?? undefined}
      variant={shelf.variant}
      markNew={shelf.markNew}
      items={items}
      status={railStatus(status, mounted)}
      onRetry={retry}
      seeAll={seeAll}
      surface="home"
      onOpen={onOpen}
    />
  );
}

export const ShelfSection = memo(ShelfSectionView);
