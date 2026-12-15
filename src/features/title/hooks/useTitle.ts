import {useQuery} from '@tanstack/react-query';
import {getSummary} from '@/core/api/summaryCache';
import {ApiError} from '@/core/api/errors';
import type {TitleKey} from '@/core/domain/keys';
import type {TitleDetails, TitleSummary} from '@/core/domain/title';
import {useEffectiveRegion} from '@/features/settings/public/region';
import {titleQueryOptions} from '../public/titleQuery';

export type LoadStatus = 'loading' | 'ready' | 'not_found' | 'error' | 'offline';

export interface TitleView {
  key: TitleKey;
  details: TitleDetails | null;
  header: TitleSummary | null;
  status: LoadStatus;
  regionPending: boolean;
  refreshFailed: boolean;
  retry(): void;
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function loadStatus(query: {data: unknown; isError: boolean; isPaused: boolean; error: unknown}): LoadStatus {
  if (query.data !== undefined) return 'ready';
  if (query.isError) return isNotFound(query.error) ? 'not_found' : 'error';
  return query.isPaused ? 'offline' : 'loading';
}

export function useTitle(key: TitleKey, initialData: TitleDetails | null = null): TitleView {
  const region = useEffectiveRegion();
  const seed = initialData !== null && initialData.key === key ? initialData : null;
  const query = useQuery({
    ...titleQueryOptions(key, region),
    initialData: seed !== null && seed.availability.region === region ? seed : undefined,
    placeholderData: (previous: TitleDetails | undefined) => (previous !== undefined && previous.key === key ? previous : seed ?? undefined),
  });
  const details = query.data ?? null;
  return {
    key,
    details,
    header: details ?? getSummary(key),
    status: loadStatus(query),
    regionPending: query.isPlaceholderData,
    refreshFailed: query.isRefetchError,
    retry: () => {
      void query.refetch();
    },
  };
}
