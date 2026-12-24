import {useQueryClient} from '@tanstack/react-query';
import {useMemo} from 'react';
import type {CatalogHomeResponse} from '@/core/domain/catalog';
import {homeQueryOptions} from '@/core/query/options';
import {useSnapshotQuery} from '@/core/query/useSnapshotQuery';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import type {HomeNoticeKind} from '../copy';
import type {HomePage, HomeQuerySignals} from '../homeState';
import {homeNoticeKind, homePage, refreshFailed} from '../homeState';
import {useOnline} from './useOnline';

export interface HomeNotice {
  kind: HomeNoticeKind;
  savedAt: number;
}

export interface HomeState {
  data: CatalogHomeResponse | undefined;
  page: HomePage;
  notice: HomeNotice | null;
  refreshFailedAt: number | null;
  retry(): void;
}

export function useHome(): HomeState {
  const hydrated = useHydrated();
  const online = useOnline();
  const client = useQueryClient();
  const options = useMemo(() => homeQueryOptions(), []);
  const query = useSnapshotQuery({...options, enabled: hydrated});
  const data = hydrated ? query.data : undefined;
  const signals: HomeQuerySignals = {
    hasData: data !== undefined,
    fromSnapshot: data !== undefined && client.getQueryState(options.queryKey)?.dataUpdateCount === 0,
    failed: query.isError,
    paused: query.fetchStatus === 'paused',
    online,
  };
  const kind = homeNoticeKind(signals);
  const {refetch} = query;
  return {
    data,
    page: hydrated ? homePage(signals) : 'loading',
    notice: kind === null ? null : {kind, savedAt: query.dataUpdatedAt},
    refreshFailedAt: refreshFailed(signals) ? query.errorUpdatedAt : null,
    retry: () => {
      void refetch();
    },
  };
}
