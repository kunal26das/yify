import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import React from 'react';
import type {ReactElement} from 'react';
import type {QueryClient} from '@tanstack/react-query';
import type {CatalogHomeResponse} from '@/core/domain/catalog';
import {loadTs} from '../../../tests/helpers/loadTs.mts';
import {assertHydrates, renderHydration} from '../../../tests/helpers/hydration.mts';
import type {HydrationOptions, HydrationView} from '../../../tests/helpers/hydration.mts';
import {render} from '../../../tests/helpers/render.mts';

interface PendingRequest {
  url: URL;
  resolve: (body: unknown) => void;
}

type Live = ReturnType<typeof webModules>;
type Read = (live: Live) => Live['useSnapshotQuery'];
type Reader = (props: {id: string}) => ReactElement;
type Shape = (reader: Reader, fallback: ReactElement) => ReactElement[];
type SharedRun = Awaited<ReturnType<typeof hydrateShared>>;

const require = createRequire(import.meta.url);
const {QueryClientProvider, QueryObserver, environmentManager, useQuery}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');
const scope = globalThis as {window?: {localStorage: unknown}};

const h = React.createElement;
const originalFetch = globalThis.fetch;
const serverDefault = environmentManager.isServer();
const REGIONS = [{code: 'IN', name: 'India'}, {code: 'US', name: 'United States'}];
const WINDOW = {'react-native': {useWindowDimensions: () => ({width: 1280, height: 900, scale: 1, fontScale: 1})}};

afterEach(() => {
  globalThis.fetch = originalFetch;
  environmentManager.setIsServer(() => serverDefault);
  delete scope.window;
});

function home(generatedAt: string): CatalogHomeResponse {
  return {v: 2, generatedAt, hero: [], rails: []};
}

function snapshots(savedAt: number, homeSavedAt = savedAt) {
  return {
    'v2.cache.home': {v: 1, d: {savedAt: homeSavedAt, data: home('snapshot')}},
    'v2.cache.reference': {v: 1, d: {savedAt, regions: REGIONS}},
  };
}

function memoryStorage(entries: Record<string, unknown>) {
  const data = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    get length() {
      return data.size;
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => (data.has(key) ? data.get(key) : null),
    setItem: (key: string, value: unknown) => data.set(key, String(value)),
    removeItem: (key: string) => data.delete(key),
  };
}

function webModules() {
  const kv = loadTs<typeof import('@/core/storage/kv.web')>('src/core/storage/kv.web.ts');
  const hydration = loadTs<typeof import('@/core/platform/hydration.web')>('src/core/platform/hydration.web.ts');
  const options = loadTs<typeof import('@/core/query/options')>('src/core/query/options.ts', {'@/core/storage/kv': kv, '@/core/platform/hydration': hydration});
  const {createQueryClient} = loadTs<typeof import('@/core/query/client')>('src/core/query/client.ts');
  const {useSnapshotQuery} = loadTs<typeof import('@/core/query/useSnapshotQuery')>('src/core/query/useSnapshotQuery.ts', WINDOW);
  return {options, useSnapshotQuery, client: createQueryClient()};
}

function nativeModules(entries: Record<string, unknown>) {
  const data = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  const store = {
    getItemSync: (key: string) => (data.has(key) ? data.get(key) : null),
    setItemSync: (key: string, value: string) => data.set(key, value),
    removeItemSync: (key: string) => data.delete(key),
    getAllKeysSync: () => [...data.keys()],
  };
  const options = loadTs<typeof import('@/core/query/options')>('src/core/query/options.ts', {'expo-sqlite/kv-store': {__esModule: true, default: store}});
  const {createQueryClient} = loadTs<typeof import('@/core/query/client')>('src/core/query/client.ts');
  const {useSnapshotQuery} = loadTs<typeof import('@/core/query/useSnapshotQuery')>('src/core/query/useSnapshotQuery.ts', WINDOW);
  return {options, useSnapshotQuery, client: createQueryClient()};
}

function app({options, client}: Live) {
  function Regions() {
    const {data} = useQuery(options.regionsQueryOptions());
    return h('p', {id: 'regions'}, data === undefined ? 'regions pending' : data.map((region) => region.name).join(', '));
  }
  function Home() {
    const {data} = useQuery(options.homeQueryOptions());
    return h('p', {id: 'home'}, data === undefined ? 'home pending' : `home ${data.generatedAt}`);
  }
  const fallback = h('p', null, 'loading');
  return h(QueryClientProvider, {client}, h('main', null,
    h(Regions),
    h(React.Suspense, {fallback}, h(React.Suspense, {fallback}, h(Home)))));
}

function deferredFetch() {
  const pending: PendingRequest[] = [];
  globalThis.fetch = (input) => new Promise((resolve) => {
    pending.push({url: new URL(String(input)), resolve: (body) => resolve(Response.json(body))});
  });
  return pending;
}

async function drain() {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

test('native useSnapshotQuery shows the snapshot on the first render, with no hydration pass to wait for', () => {
  const savedAt = Date.now() - 60_000;
  const live = nativeModules(snapshots(savedAt));
  const seen: [string, number, string | undefined][] = [];
  function Regions() {
    const query = live.useSnapshotQuery(live.options.regionsQueryOptions());
    seen.push([query.status, query.dataUpdatedAt, query.data?.map((region) => region.name).join(', ')]);
    return null;
  }
  const view = render(h(QueryClientProvider, {client: live.client}, h(Regions)));
  try {
    assert.deepEqual(seen[0], ['success', savedAt, 'India, United States']);
    assert.deepEqual(seen.at(-1), seen[0]);
  } finally {
    view.unmount();
    live.client.clear();
  }
});

test('web renders the server markup while hydrating with stored snapshots, then seeds each snapshot as its reader hydrates', async () => {
  const savedAt = Date.now() - 60_000;
  const requests = deferredFetch();
  const clients: QueryClient[] = [];
  let live = null as Live | null;
  let view: HydrationView | null = null;
  try {
    view = await assertHydrates({
      storage: snapshots(savedAt),
      render: (side) => {
        environmentManager.setIsServer(() => side === 'server');
        live = webModules();
        clients.push(live.client);
        return app(live);
      },
    });
    assertSeeded(view, live!, savedAt, requests);
  } finally {
    view?.unmount();
    for (const client of clients) client.clear();
  }
});

function assertSeeded(view: HydrationView, live: Live, savedAt: number, requests: PendingRequest[]) {
  assert.equal(view.serverHtml, '<main><p id="regions">regions pending</p><!--$--><!--$--><p id="home">home pending</p><!--/$--><!--/$--></main>');
  assert.equal(view.html(), '<main><p id="regions">India, United States</p><!--$--><!--$--><p id="home">home snapshot</p><!--/$--><!--/$--></main>');
  for (const options of [live.options.regionsQueryOptions(), live.options.homeQueryOptions()]) {
    const state = live.client.getQueryState(options.queryKey)!;
    assert.deepEqual([state.status, state.dataUpdateCount, state.dataUpdatedAt], ['success', 0, savedAt], options.queryKey.join('/'));
  }
  assert.deepEqual(requests, []);
}

test('web seeds only a query that still has no data, and loader, fetched and in-flight data always win', async () => {
  const savedAt = Date.now() - 60 * 60_000;
  scope.window = {localStorage: memoryStorage(snapshots(Date.now() - 60_000, savedAt))};
  const requests = deferredFetch();
  const {options, client} = webModules();
  const stop: (() => void)[] = [];
  try {
    const loaded = [{code: 'GB', name: 'United Kingdom'}];
    client.setQueryData(options.regionsQueryOptions().queryKey, loaded, {updatedAt: savedAt});
    const regions = new QueryObserver(client, options.regionsQueryOptions());
    stop.push(regions.subscribe(() => undefined));
    assert.deepEqual(regions.getCurrentResult().data, loaded);

    const second = webModules();
    const seeded = new QueryObserver(second.client, second.options.regionsQueryOptions());
    assert.equal(seeded.getCurrentResult().data, undefined);
    stop.push(seeded.subscribe(() => undefined));
    assert.deepEqual(seeded.getCurrentResult().data, REGIONS);
    assert.equal(second.client.getQueryState(second.options.regionsQueryOptions().queryKey)!.dataUpdateCount, 0);
    stop.push(() => second.client.clear());

    const prefetch = client.prefetchQuery(options.homeQueryOptions());
    await drain();
    assert.deepEqual(requests.map((request) => request.url.pathname), ['/api/v2/home']);
    const homeObserver = new QueryObserver(client, options.homeQueryOptions());
    stop.push(homeObserver.subscribe(() => undefined));
    assert.equal(homeObserver.getCurrentResult().data!.generatedAt, 'snapshot');
    assert.equal(homeObserver.getCurrentResult().dataUpdatedAt, savedAt);
    assert.equal(homeObserver.getCurrentResult().fetchStatus, 'fetching');
    requests[0].resolve(home('fetched'));
    await prefetch;
    await drain();
    assert.equal(homeObserver.getCurrentResult().data!.generatedAt, 'fetched');
    assert.equal(client.getQueryState(options.homeQueryOptions().queryKey)!.dataUpdateCount, 1);

    const later = new QueryObserver(client, options.homeQueryOptions());
    stop.push(later.subscribe(() => undefined));
    assert.equal(later.getCurrentResult().data!.generatedAt, 'fetched');
    assert.equal(requests.length, 1);
  } finally {
    for (const unsubscribe of stop) unsubscribe();
    client.clear();
  }
});

test('native still applies the snapshot when the query is created, before any observer subscribes', () => {
  const savedAt = Date.now() - 60_000;
  const {options, client} = nativeModules(snapshots(savedAt));
  try {
    assert.equal(options.regionsQueryOptions().meta, undefined);
    const regions = new QueryObserver(client, options.regionsQueryOptions());
    assert.deepEqual(regions.getCurrentResult().data, REGIONS);
    const homeObserver = new QueryObserver(client, options.homeQueryOptions());
    assert.equal(homeObserver.getCurrentResult().data!.generatedAt, 'snapshot');
    for (const query of [options.regionsQueryOptions(), options.homeQueryOptions()]) {
      const state = client.getQueryState(query.queryKey)!;
      assert.deepEqual([state.status, state.dataUpdateCount, state.dataUpdatedAt], ['success', 0, savedAt]);
    }
  } finally {
    client.clear();
  }
});

const SHAPES: Record<string, Shape> = {
  'at the root and inside a Suspense boundary': (reader, fallback) => [
    h(reader, {key: 'a', id: 'a'}),
    h(React.Suspense, {key: 'b', fallback}, h(reader, {id: 'b'})),
  ],
  'in two nested Suspense boundaries': (reader, fallback) => [
    h(React.Suspense, {key: 'a', fallback}, h(reader, {id: 'a'}), h(React.Suspense, {fallback}, h(reader, {id: 'b'}))),
  ],
};

function sharedRegions(live: Live, shape: string, read: Read) {
  function Regions({id}: {id: string}) {
    const query = read(live)(live.options.regionsQueryOptions());
    const names = query.data === undefined ? 'none' : query.data.map((region) => region.name).join(', ');
    return h('p', {id}, `${query.status} ${query.fetchStatus} ${query.isError} ${names}`);
  }
  return h(QueryClientProvider, {client: live.client}, h('main', null, ...SHAPES[shape](Regions, h('p', null, 'loading'))));
}

async function hydrateShared(shape: string, read: Read, hydrate: (options: HydrationOptions) => Promise<HydrationView>) {
  const savedAt = Date.now() - 60_000;
  const requests = deferredFetch();
  const clients: QueryClient[] = [];
  let live = null as Live | null;
  const view = await hydrate({
    storage: snapshots(savedAt),
    render: (side) => {
      environmentManager.setIsServer(() => side === 'server');
      live = webModules();
      clients.push(live.client);
      return sharedRegions(live, shape, read);
    },
  });
  return {view, live, savedAt, requests, clear: () => clients.forEach((client) => client.clear())};
}

const snapshotReader = (live: Live) => live.useSnapshotQuery;
const rawReader = () => useQuery;

for (const shape of Object.keys(SHAPES)) {
  test(`web useSnapshotQuery read ${shape} hydrates in every pass, then both readers show the snapshot`, async () => {
    let run: SharedRun | null = null;
    try {
      run = await hydrateShared(shape, snapshotReader, assertHydrates);
      const {view, live, savedAt, requests} = run;
      assert.doesNotMatch(view.serverHtml, /India/);
      assert.equal((view.serverHtml.match(/pending fetching false none/g) ?? []).length, 2);
      await view.settle();
      assert.deepEqual(view.errors, []);
      assert.deepEqual(view.warnings, []);
      assert.equal((view.html().match(/success idle false India, United States/g) ?? []).length, 2);
      const state = live!.client.getQueryState(live!.options.regionsQueryOptions().queryKey)!;
      assert.deepEqual([state.status, state.dataUpdateCount, state.dataUpdatedAt], ['success', 0, savedAt]);
      assert.deepEqual(requests, []);
    } finally {
      run?.view.unmount();
      run?.clear();
    }
  });
}

for (const shape of Object.keys(SHAPES)) {
  test(`web raw useQuery read ${shape} fails hydration in the later pass, which is why readers use useSnapshotQuery`, async () => {
    let run: SharedRun | null = null;
    try {
      run = await hydrateShared(shape, rawReader, renderHydration);
      await run.view.settle();
      assert.equal(run.view.errors.length, 1);
      assert.match(run.view.errors[0], /Hydration failed because the server rendered text didn't match the client/);
    } finally {
      run?.view.unmount();
      run?.clear();
    }
  });
}
