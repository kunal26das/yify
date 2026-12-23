import assert from 'node:assert/strict';
import {test} from 'node:test';
import {QueryClient} from '@tanstack/react-query';
import type {CatalogListResponse} from '@/core/domain/catalog';
import {DEFAULT_CATALOG_FILTERS} from '@/core/domain/catalog';
import {queryKeys} from '@/core/query/keys';
import {createPageCache, pageHash, PENDING_PAGE} from './useDiscoverPages';

const ACTION = {...DEFAULT_CATALOG_FILTERS, genre: 'action' as const, sort: 'download_count' as const};

function list(hasMore: boolean): CatalogListResponse {
  return {v: 2, page: 1, totalPages: 1, totalResults: 0, hasMore, results: []};
}

test('the page cache reads discover pages from the query cache and keeps its snapshot until a page changes', async () => {
  const client = new QueryClient();
  const cache = createPageCache(client);
  let notified = 0;
  const unsubscribe = cache.subscribe(() => {
    notified += 1;
  });
  const empty = cache.read();
  assert.equal(empty.size, 0);
  assert.equal(cache.read(), empty);
  client.setQueryData(queryKeys.discoverPage(ACTION, 1), list(true));
  client.setQueryData(queryKeys.home(), {v: 2});
  assert.equal(notified, 0);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(notified > 0);
  const first = cache.read();
  assert.deepEqual(first.get(pageHash(ACTION, 1)), {status: 'success', movies: [], hasMore: true});
  assert.equal(first.size, 1);
  assert.equal(cache.read(), first);
  client.setQueryData(queryKeys.discoverPage(ACTION, 1), list(false));
  const second = cache.read();
  assert.notEqual(second, first);
  assert.equal(second.get(pageHash(ACTION, 1))?.hasMore, false);
  assert.equal(second.get(pageHash(ACTION, 2)) ?? PENDING_PAGE, PENDING_PAGE);
  unsubscribe();
  client.clear();
});
