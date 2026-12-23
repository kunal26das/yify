import {useQueries, useQueryClient} from '@tanstack/react-query';
import {useCallback, useMemo, useState} from 'react';
import type {CatalogHomeResponse} from '@/core/domain/catalog';
import {MAX_SHELF_PAGES} from '@/core/domain/catalog';
import {discoverPageQueryOptions} from '@/core/query/options';
import type {ShelfId} from '../homeSections';
import {HOME_SHELVES} from '../homeSections';
import type {PageRequest, PageResult, ShelfState, VisibleShelf} from '../shelfSelection';
import {createShelfSelector, discoverShelfState, homeShelfState, planShelfPages} from '../shelfSelection';
import type {PageCache} from './useDiscoverPages';
import {PENDING_PAGE, pageHash, useDiscoverPages} from './useDiscoverPages';

export interface Shelves {
  shelves: ReadonlyMap<ShelfId, VisibleShelf>;
  retry(id: ShelfId): void;
}

const NO_IDS: readonly number[] = [];

function observed(): null {
  return null;
}

export function shelfStates(home: CatalogHomeResponse | undefined, requests: readonly PageRequest[], cache: PageCache): ShelfState[] {
  return HOME_SHELVES.map((shelf) => {
    if (shelf.source === 'home') return homeShelfState(shelf, home);
    const pages: PageResult[] = [];
    for (const request of requests) {
      if (request.shelf.id === shelf.id) pages.push(cache.get(pageHash(shelf.filters, request.page)) ?? PENDING_PAGE);
    }
    return discoverShelfState(shelf, pages);
  });
}

export function useShelves(home: CatalogHomeResponse | undefined, reached: ReadonlySet<string>): Shelves {
  const client = useQueryClient();
  const cache = useDiscoverPages(client);
  const [select] = useState(createShelfSelector);
  const requests = useMemo(
    () => planShelfPages(home, (id) => reached.has(id), (shelf, page) => cache.get(pageHash(shelf.filters, page)) ?? PENDING_PAGE),
    [home, reached, cache],
  );
  useQueries({
    queries: requests.map((request) => discoverPageQueryOptions(request.shelf.filters, request.page)),
    combine: observed,
  });
  const heroIds = useMemo(() => home?.hero.map((item) => item.id) ?? NO_IDS, [home]);
  const selection = useMemo(() => select(shelfStates(home, requests, cache), heroIds), [select, home, requests, cache, heroIds]);
  const shelves = useMemo(() => new Map(selection.shelves.map((shelf) => [shelf.id, shelf] as const)), [selection]);
  const retry = useCallback((id: ShelfId) => {
    const shelf = HOME_SHELVES.find((candidate) => candidate.id === id);
    if (shelf === undefined || shelf.source !== 'discover') return;
    for (let page = 1; page <= MAX_SHELF_PAGES; page += 1) {
      const {queryKey} = discoverPageQueryOptions(shelf.filters, page);
      if (client.getQueryState(queryKey)?.status === 'error') void client.refetchQueries({queryKey, exact: true});
    }
  }, [client]);
  return {shelves, retry};
}
