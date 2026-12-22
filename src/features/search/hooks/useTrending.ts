import type {Rail} from '@/core/domain/api';
import type {TitleSummary} from '@/core/domain/title';
import {homeQueryOptions} from '@/core/query/options';
import {useSnapshotQuery} from '@/core/query/useSnapshotQuery';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import {useEffectiveRegion} from '@/features/settings/public/region';

export const TRENDING_LIMIT = 10;

const NO_TITLES: readonly TitleSummary[] = [];

export interface Trending {
  items: readonly TitleSummary[];
  status: 'loading' | 'ready' | 'error';
  retry(): void;
}

export function trendingItems(rails: readonly Rail[] | undefined): readonly TitleSummary[] {
  return rails?.find((rail) => rail.id === 'trending')?.items.slice(0, TRENDING_LIMIT) ?? NO_TITLES;
}

export function useTrending(): Trending {
  const region = useEffectiveRegion();
  const hydrated = useHydrated();
  const query = useSnapshotQuery({...homeQueryOptions(region), enabled: hydrated});
  let status: Trending['status'] = 'loading';
  if (query.data !== undefined) status = 'ready';
  else if (query.isError) status = 'error';
  return {
    items: trendingItems(query.data?.rails),
    status,
    retry: () => {
      void query.refetch();
    },
  };
}
