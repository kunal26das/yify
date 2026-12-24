import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import React from 'react';
import type {QueryClient} from '@tanstack/react-query';
import type {UrlParams} from '@/core/navigation/urlState';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';
import {assertHydrates} from '../../../../tests/helpers/hydration.mts';
import type {HydrationView} from '../../../../tests/helpers/hydration.mts';
import LISTS from '../../../server/fixtures/v2/lists.json' with {type: 'json'};

interface PendingRequest {
  url: URL;
  resolve: (body: unknown) => void;
}

type LiveModules = ReturnType<typeof webModules>;

const require = createRequire(import.meta.url);
const {QueryClientProvider, environmentManager}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const h = React.createElement;
const originalFetch = globalThis.fetch;
const serverDefault = environmentManager.isServer();
const WINDOW = {useWindowDimensions: () => ({width: 1280, height: 900, scale: 1, fontScale: 1})};
const SERVER_LINE = 'loading · 0';
const FILTERED = {genre: 'action', quality: '2160p', rating: '7', sort: 'like_count', order: 'asc'};
const DISCOVER = LISTS['page=1&limit=50&sort_by=like_count&order_by=desc'];
const DISCOVER_END = {...DISCOVER, page: 2, hasMore: false, results: []};

afterEach(() => {
  globalThis.fetch = originalFetch;
  environmentManager.setIsServer(() => serverDefault);
});

function webModules() {
  const base = {
    '@/core/storage/kv': loadTs<typeof import('@/core/storage/kv.web')>('src/core/storage/kv.web.ts'),
    '@/core/platform/hydration': loadTs<typeof import('@/core/platform/hydration.web')>('src/core/platform/hydration.web.ts'),
    'react-native': WINDOW,
  };
  const options = loadTs<typeof import('@/core/query/options')>('src/core/query/options.ts', base);
  const {useDiscoverResults} = loadTs<typeof import('@/features/search/hooks/useDiscoverResults')>('src/features/search/hooks/useDiscoverResults.ts', {...base, '@/core/query/options': options});
  const {effectiveFilters} = loadTs<typeof import('@/features/search/searchState')>('src/features/search/searchState.ts');
  const {searchUrlCodec} = loadTs<typeof import('@/core/navigation/searchUrl')>('src/core/navigation/searchUrl.ts');
  const {createQueryClient} = loadTs<typeof import('@/core/query/client')>('src/core/query/client.ts');
  return {useDiscoverResults, effectiveFilters, searchUrlCodec, client: createQueryClient()};
}

function app(live: LiveModules, params: UrlParams) {
  const state = live.searchUrlCodec.parse(params);
  function Browse({id}: {id: string}) {
    const results = live.useDiscoverResults(live.effectiveFilters(state));
    return h('p', {id}, [results.status, results.items.length].join(' · '));
  }
  const fallback = h('p', null, 'loading');
  return h(QueryClientProvider, {client: live.client}, h('main', null,
    h(Browse, {id: 'root'}),
    h(React.Suspense, {fallback}, h(Browse, {id: 'outer'}), h(React.Suspense, {fallback}, h(Browse, {id: 'inner'})))));
}

function deferredFetch() {
  const pending: PendingRequest[] = [];
  globalThis.fetch = (input) => new Promise((resolve) => {
    const url = new URL(String(input), 'https://yify.expo.app');
    pending.push({url, resolve: (body) => resolve(Response.json(body))});
  });
  return pending;
}

function count(html: string, line: string): number {
  return html.split(line).length - 1;
}

test('web: a document load of a filtered Browse URL hydrates every reader and requests one v1 batch of two catalog pages with the v1 filters', async () => {
  const requests = deferredFetch();
  const clients: QueryClient[] = [];
  let view: HydrationView | null = null;
  try {
    view = await assertHydrates({
      storage: {},
      render: (side) => {
        environmentManager.setIsServer(() => side === 'server');
        const live = webModules();
        clients.push(live.client);
        return app(live, FILTERED);
      },
    });
    assert.equal(count(view.serverHtml, SERVER_LINE), 3);
    await view.settle();
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
    assert.equal(count(view.html(), SERVER_LINE), 3);
    assert.deepEqual(requests.map(({url}) => `${url.pathname}${url.search}`), [
      '/api/v2/discover?genre=action&order=asc&page=1&quality=2160p&rating=7&sort=like_count',
      '/api/v2/discover?genre=action&order=asc&page=2&quality=2160p&rating=7&sort=like_count',
    ]);
    await view.act(async () => {
      requests[0].resolve(DISCOVER);
      requests[1].resolve(DISCOVER_END);
      for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(count(view.html(), `ready · ${DISCOVER.results.length}`), 3);
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    view?.unmount();
    for (const client of clients) {
      await client.cancelQueries();
      client.clear();
    }
  }
});
