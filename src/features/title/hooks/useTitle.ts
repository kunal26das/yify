import {useQuery} from '@tanstack/react-query';
import {useState} from 'react';
import {ApiError} from '@/core/api/errors';
import {getSummary} from '@/core/api/summaryCache';
import type {TitleKey} from '@/core/domain/keys';
import type {TitleDetails, TitleSummary} from '@/core/domain/title';
import {useEffectiveRegion} from '@/features/settings/public/region';
import {titleQueryOptions} from '../public/titleQuery';

export type LoadStatus = 'loading' | 'ready' | 'not_found' | 'error' | 'offline';
export type SectionStatus = 'loading' | 'ready' | 'error';

export interface TitleView {
  key: TitleKey;
  details: TitleDetails | null;
  header: TitleSummary | null;
  status: LoadStatus;
  availabilityStatus: SectionStatus;
  refreshFailed: boolean;
  retry(): void;
}

interface QueryShape {
  data: unknown;
  isError: boolean;
  isPaused: boolean;
  error: unknown;
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function loadStatus(query: QueryShape): LoadStatus {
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
  const fresh = query.data !== undefined && !query.isPlaceholderData ? query.data : null;
  const [kept, setKept] = useState<TitleDetails | null>(fresh);
  if (fresh !== null && fresh !== kept) setKept(fresh);
  const fallback = kept !== null && kept.key === key ? kept : seed;
  const details = query.data ?? fallback;
  const status = details !== null ? 'ready' : loadStatus(query);
  const availabilityStatus: SectionStatus = fresh !== null ? 'ready' : query.isError ? 'error' : 'loading';
  return {
    key,
    details,
    header: details ?? getSummary(key),
    status,
    availabilityStatus,
    refreshFailed: query.isRefetchError,
    retry: () => {
      void query.refetch();
    },
  };
}
