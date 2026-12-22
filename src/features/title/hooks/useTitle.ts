import {useQuery} from '@tanstack/react-query';
import {useState} from 'react';
import {ApiError} from '@/core/api/errors';
import {getSummary} from '@/core/api/summaryCache';
import type {MovieTitle, ShowDetails} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import type {TitleSummary} from '@/core/domain/title';
import {movieQueryOptions, showQueryOptions} from '../public/titleQuery';

export type LoadStatus = 'loading' | 'ready' | 'not_found' | 'error' | 'offline';
export type SectionStatus = 'loading' | 'ready' | 'error';

export interface DetailsView<T> {
  key: TitleKey;
  details: T | null;
  summary: TitleSummary | null;
  status: LoadStatus;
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

interface DetailsQuery<T> {
  data: T | undefined;
  isPlaceholderData: boolean;
  isError: boolean;
  isPaused: boolean;
  isRefetchError: boolean;
  error: unknown;
  refetch(): unknown;
}

function useKept<T extends {key: TitleKey}>(key: TitleKey, query: DetailsQuery<T>, seed: T | null): DetailsView<T> {
  const fresh = query.data !== undefined && !query.isPlaceholderData ? query.data : null;
  const [kept, setKept] = useState<T | null>(fresh);
  if (fresh !== null && fresh !== kept) setKept(fresh);
  const fallback = kept !== null && kept.key === key ? kept : seed;
  const details = query.data ?? fallback;
  return {
    key,
    details,
    summary: getSummary(key),
    status: details !== null ? 'ready' : loadStatus(query),
    refreshFailed: query.isRefetchError,
    retry: () => {
      void query.refetch();
    },
  };
}

export function useMovie(key: TitleKey, initialData: MovieTitle | null = null): DetailsView<MovieTitle> {
  const seed = initialData !== null && initialData.key === key ? initialData : null;
  const query = useQuery({
    ...movieQueryOptions(key),
    initialData: seed ?? undefined,
    placeholderData: (previous: MovieTitle | undefined) => (previous !== undefined && previous.key === key ? previous : seed ?? undefined),
  });
  return useKept(key, query, seed);
}

export function useShow(key: TitleKey): DetailsView<ShowDetails> {
  const query = useQuery({
    ...showQueryOptions(key),
    placeholderData: (previous: ShowDetails | undefined) => (previous !== undefined && previous.key === key ? previous : undefined),
  });
  return useKept(key, query, null);
}
