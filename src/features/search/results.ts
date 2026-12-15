import type {Paged} from '@/core/domain/search';

export type ResultsStatus = 'idle' | 'loading' | 'ready' | 'error' | 'offline';

export interface ResultsState<T> {
  items: readonly T[];
  total: number;
  status: ResultsStatus;
  settledKey: string | null;
  placeholder: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreFailed: boolean;
  refreshFailed: boolean;
  loadMore(): void;
  retry(): void;
}

export interface InfiniteQueryView<P> {
  data: {pages: readonly P[]} | undefined;
  isError: boolean;
  isPlaceholderData: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  isRefetchError: boolean;
  fetchNextPage(): unknown;
  refetch(): unknown;
}

export interface Announcement {
  key: string | null;
  text: string;
  count: number;
}

export const NO_ANNOUNCEMENT: Announcement = {key: null, text: '', count: 0};

export function uniqueBy<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

function statusOf<P>(query: InfiniteQueryView<P>): ResultsStatus {
  if (query.data !== undefined) return 'ready';
  if (query.isError) return 'error';
  if (query.fetchStatus === 'paused') return 'offline';
  return 'loading';
}

const NOTHING = (): void => undefined;
const NO_ITEMS: readonly never[] = [];

export function pageItems<T>(pages: readonly Paged<T>[] | undefined, keyOf: (item: T) => string): readonly T[] {
  return uniqueBy((pages ?? []).flatMap((page) => page.results), keyOf);
}

export function resultsState<T>(query: InfiniteQueryView<Paged<T>>, options: {key: string; enabled: boolean; items: readonly T[]}): ResultsState<T> {
  if (!options.enabled) {
    return {
      items: NO_ITEMS,
      total: 0,
      status: 'idle',
      settledKey: null,
      placeholder: false,
      hasMore: false,
      loadingMore: false,
      loadMoreFailed: false,
      refreshFailed: false,
      loadMore: NOTHING,
      retry: NOTHING,
    };
  }
  const pages = query.data?.pages ?? [];
  const status = statusOf(query);
  const placeholder = query.data !== undefined && query.isPlaceholderData;
  return {
    items: options.items,
    total: pages[0]?.totalResults ?? 0,
    status,
    settledKey: status === 'ready' && !placeholder ? options.key : null,
    placeholder,
    hasMore: query.hasNextPage && !placeholder,
    loadingMore: query.isFetchingNextPage,
    loadMoreFailed: query.isFetchNextPageError,
    refreshFailed: query.isRefetchError && !placeholder,
    loadMore: () => {
      if (query.hasNextPage && !query.isFetchingNextPage && !placeholder) void query.fetchNextPage();
    },
    retry: () => {
      if (query.isFetchNextPageError) void query.fetchNextPage();
      else void query.refetch();
    },
  };
}

export function nextAnnouncement(current: Announcement, settledKey: string | null, text: string, count: number): Announcement {
  if (settledKey === current.key) return current;
  return settledKey === null ? NO_ANNOUNCEMENT : {key: settledKey, text, count};
}
