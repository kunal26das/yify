import type {QueryClient, QueryState} from '@tanstack/react-query';
import {hashKey, notifyManager} from '@tanstack/react-query';
import {useMemo, useSyncExternalStore} from 'react';
import type {CatalogFilters, CatalogListResponse} from '@/core/domain/catalog';
import {queryKeys} from '@/core/query/keys';
import type {PageResult} from '../shelfSelection';

export type PageCache = ReadonlyMap<string, PageResult>;

export interface PageCacheStore {
  subscribe(listener: () => void): () => void;
  read(): PageCache;
}

const PAGE_PREFIX = ['v2', 'discover-page'] as const;
const NO_PAGES: PageCache = new Map();

export const PENDING_PAGE: PageResult = {status: 'pending', movies: [], hasMore: true};

export function pageResult(state: Pick<QueryState<CatalogListResponse, unknown>, 'status' | 'data'>): PageResult {
  if (state.status === 'success' && state.data !== undefined) return {status: 'success', movies: state.data.results, hasMore: state.data.hasMore};
  if (state.status === 'error') return {status: 'error', movies: [], hasMore: false};
  return PENDING_PAGE;
}

export function pageHash(filters: CatalogFilters, page: number): string {
  return hashKey(queryKeys.discoverPage(filters, page));
}

export function createPageCache(client: QueryClient): PageCacheStore {
  let digest = '';
  let snapshot = NO_PAGES;
  return {
    subscribe: (listener) => client.getQueryCache().subscribe(notifyManager.batchCalls(() => listener())),
    read: () => {
      const queries = client.getQueryCache().findAll({queryKey: PAGE_PREFIX});
      const next = queries.map((query) => `${query.queryHash} ${query.state.status} ${query.state.dataUpdateCount}`).join('\n');
      if (next === digest) return snapshot;
      digest = next;
      snapshot = new Map(queries.map((query) => [query.queryHash, pageResult(query.state as QueryState<CatalogListResponse, unknown>)]));
      return snapshot;
    },
  };
}

function serverPages(): PageCache {
  return NO_PAGES;
}

export function useDiscoverPages(client: QueryClient): PageCache {
  const store = useMemo(() => createPageCache(client), [client]);
  return useSyncExternalStore(store.subscribe, store.read, serverPages);
}
