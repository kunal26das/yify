import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import React from 'react';
import type {QueryClient} from '@tanstack/react-query';
import type {CatalogHomeResponse} from '@/core/domain/catalog';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';
import {assertHydrates} from '../../../../tests/helpers/hydration.mts';
import type {HydrationView} from '../../../../tests/helpers/hydration.mts';

interface PendingRequest {
  path: string;
  resolve: (body: unknown) => void;
}

type LiveModules = ReturnType<typeof webModules>;

interface HomeRun {
  view: HydrationView;
  live: LiveModules | null;
  requests: PendingRequest[];
  clear: () => Promise<void>;
}

const require = createRequire(import.meta.url);
const {QueryClientProvider, environmentManager, onlineManager}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const h = React.createElement;
const originalFetch = globalThis.fetch;
const serverDefault = environmentManager.isServer();
const MINUTE = 60_000;
const WINDOW = {useWindowDimensions: () => ({width: 1280, height: 900, scale: 1, fontScale: 1})};
const SERVER_LINE = 'loading · no notice · no data';

afterEach(() => {
  globalThis.fetch = originalFetch;
  environmentManager.setIsServer(() => serverDefault);
  onlineManager.setOnline(true);
});

function home(generatedAt: string): CatalogHomeResponse {
  return {v: 2, generatedAt, hero: [], rails: []};
}

function stored(savedAt: number) {
  return {
    'v2.cache.home': {v: 1, d: {savedAt, data: home('snapshot')}},
  };
}

function webModules() {
  const base = {
    '@/core/storage/kv': loadTs<typeof import('@/core/storage/kv.web')>('src/core/storage/kv.web.ts'),
    '@/core/platform/hydration': loadTs<typeof import('@/core/platform/hydration.web')>('src/core/platform/hydration.web.ts'),
    'react-native': WINDOW,
  };
  const options = loadTs<typeof import('@/core/query/options')>('src/core/query/options.ts', base);
  const {useHome} = loadTs<typeof import('@/features/home/hooks/useHome')>('src/features/home/hooks/useHome.ts', {
    ...base,
    '@/core/query/options': options,
  });
  const {createQueryClient} = loadTs<typeof import('@/core/query/client')>('src/core/query/client.ts');
  return {useHome, options, client: createQueryClient()};
}

function app(live: LiveModules, savedAt: number) {
  function Home({id}: {id: string}) {
    const state = live.useHome();
    const notice = state.notice === null ? 'no notice' : `${state.notice.kind} notice${state.notice.savedAt === savedAt ? ' from the snapshot' : ''}`;
    return h('p', {id}, [state.page, notice, state.data?.generatedAt ?? 'no data'].join(' · '));
  }
  const fallback = h('p', null, 'loading');
  return h(QueryClientProvider, {client: live.client}, h('main', null,
    h(Home, {id: 'root'}),
    h(React.Suspense, {fallback}, h(Home, {id: 'outer'}), h(React.Suspense, {fallback}, h(Home, {id: 'inner'})))));
}

function deferredFetch() {
  const pending: PendingRequest[] = [];
  globalThis.fetch = (input) => new Promise((resolve) => {
    const url = new URL(String(input), 'https://yify.expo.app');
    pending.push({path: `${url.pathname}${url.search}`, resolve: (body) => resolve(Response.json(body))});
  });
  return pending;
}

function count(html: string, line: string): number {
  return html.split(line).length - 1;
}

async function hydrateHome(savedAt: number, online: boolean): Promise<HomeRun> {
  const requests = deferredFetch();
  const clients: QueryClient[] = [];
  let live: LiveModules | null = null;
  const view = await assertHydrates({
    storage: stored(savedAt),
    render: (side) => {
      environmentManager.setIsServer(() => side === 'server');
      onlineManager.setOnline(side === 'server' || online);
      live = webModules();
      clients.push(live.client);
      return app(live, savedAt);
    },
  });
  const clear = async () => {
    for (const client of clients) {
      await client.cancelQueries();
      client.clear();
    }
  };
  return {view, live, requests, clear};
}

test('web: a repeat visit to Home hydrates in every pass over the stored home snapshot, then shows the snapshot until the refetch lands', async () => {
  const savedAt = Date.now() - 20 * MINUTE;
  let run: HomeRun | null = null;
  try {
    run = await hydrateHome(savedAt, true);
    const {view, live, requests} = run;
    assert.equal(count(view.serverHtml, SERVER_LINE), 3);
    assert.doesNotMatch(view.serverHtml, /snapshot/);
    await view.settle();
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
    assert.equal(count(view.html(), 'content · no notice · snapshot'), 3);
    assert.deepEqual(requests.map((request) => request.path), ['/api/v2/home']);
    const seeded = live!.client.getQueryState(live!.options.homeQueryOptions().queryKey);
    assert.deepEqual([seeded!.dataUpdateCount, seeded!.dataUpdatedAt], [0, savedAt]);
    await view.act(async () => {
      requests[0].resolve(home('fetched'));
      for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(count(view.html(), 'content · no notice · fetched'), 3);
    assert.equal(live!.client.getQueryState(live!.options.homeQueryOptions().queryKey)!.dataUpdateCount, 1);
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    run?.view.unmount();
    await run?.clear();
  }
});

test('web: an offline repeat visit hydrates in every pass, then shows the saved Home with the offline notice and no request', async () => {
  const savedAt = Date.now() - 20 * MINUTE;
  let run: HomeRun | null = null;
  try {
    run = await hydrateHome(savedAt, false);
    const {view, requests} = run;
    assert.equal(count(view.serverHtml, SERVER_LINE), 3);
    await view.settle();
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
    assert.equal(count(view.html(), 'content · offline notice from the snapshot · snapshot'), 3);
    assert.deepEqual(requests, []);
  } finally {
    run?.view.unmount();
    await run?.clear();
  }
});
