import type {QueryKey, QueryObserverLoadingResult, UseQueryOptions, UseQueryResult} from '@tanstack/react-query';
import {useQuery} from '@tanstack/react-query';
import {useHydrated} from '@/core/ui/layout/useWindowClass';

const SERVER_RESULT = {
  data: undefined,
  dataUpdatedAt: 0,
  error: null,
  errorUpdatedAt: 0,
  errorUpdateCount: 0,
  failureCount: 0,
  failureReason: null,
  fetchStatus: 'fetching',
  isError: false,
  isFetched: false,
  isFetchedAfterMount: false,
  isFetching: true,
  isInitialLoading: true,
  isLoading: true,
  isLoadingError: false,
  isPaused: false,
  isPending: true,
  isPlaceholderData: false,
  isRefetchError: false,
  isRefetching: false,
  isStale: true,
  isSuccess: false,
  status: 'pending',
} as const;

function serverResult<TData, TError>(query: UseQueryResult<TData, TError>): QueryObserverLoadingResult<TData, TError> {
  return {
    ...SERVER_RESULT,
    refetch: (options) => query.refetch(options),
    get isEnabled() {
      return query.isEnabled;
    },
  };
}

export function useSnapshotQuery<TQueryFnData, TError, TData, TQueryKey extends QueryKey>(
  options: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>,
): UseQueryResult<TData, TError> {
  const hydrated = useHydrated();
  const query = useQuery(options);
  return hydrated ? query : serverResult(query);
}
