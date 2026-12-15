const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const React = require('react');
const {QueryClientProvider, QueryObserver, environmentManager, useQuery} = require('@tanstack/react-query');
const {loadTs} = require('../../../tests/helpers/loadTs.cjs');
const {assertHydrates, renderHydration} = require('../../../tests/helpers/hydration.cjs');
const {render} = require('../../../tests/helpers/render.cjs');

const h = React.createElement;
const originalFetch = globalThis.fetch;
const serverDefault = environmentManager.isServer();
const ACTION = [{id: 28, name: 'Action', types: ['movie']}];
const REGIONS = [{code: 'IN', name: 'India'}, {code: 'US', name: 'United States'}];
const WINDOW = {'react-native': {useWindowDimensions: () => ({width: 1280, height: 900, scale: 1, fontScale: 1})}};

afterEach(() => {
  globalThis.fetch = originalFetch;
  environmentManager.setIsServer(() => serverDefault);
  delete globalThis.window;
});

function home(region, generatedAt) {
  return {v: 2, region, generatedAt, hero: [], rails: []};
}

function snapshots(savedAt, homeSavedAt = savedAt) {
  return {
    'v2.cache.home.IN': {v: 1, d: {savedAt: homeSavedAt, data: home('IN', 'snapshot')}},
    'v2.cache.reference': {v: 1, d: {savedAt, genres: ACTION, regions: REGIONS}},
  };
}

function memoryStorage(entries) {
  const data = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

function webModules() {
  const kv = loadTs('src/core/storage/kv.web.ts');
  const hydration = loadTs('src/core/platform/hydration.web.ts');
  const options = loadTs('src/core/query/options.ts', {'@/core/storage/kv': kv, '@/core/platform/hydration': hydration});
  const {createQueryClient} = loadTs('src/core/query/client.ts');
  const {useSnapshotQuery} = loadTs('src/core/query/useSnapshotQuery.ts', WINDOW);
  return {options, useSnapshotQuery, client: createQueryClient()};
}

function nativeModules(entries) {
  const data = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  const store = {
    getItemSync: (key) => (data.has(key) ? data.get(key) : null),
    setItemSync: (key, value) => data.set(key, value),
    removeItemSync: (key) => data.delete(key),
    getAllKeysSync: () => [...data.keys()],
  };
  const options = loadTs('src/core/query/options.ts', {'expo-sqlite/kv-store': {__esModule: true, default: store}});
  const {createQueryClient} = loadTs('src/core/query/client.ts');
  const {useSnapshotQuery} = loadTs('src/core/query/useSnapshotQuery.ts', WINDOW);
  return {options, useSnapshotQuery, client: createQueryClient()};
}

function app({options, client}) {
  function Genres() {
    const {data} = useQuery(options.genresQueryOptions());
    return h('p', {id: 'genres'}, data === undefined ? 'genres pending' : data.map((genre) => genre.name).join(', '));
  }
  function Regions() {
    const {data} = useQuery(options.regionsQueryOptions());
    return h('p', {id: 'regions'}, data === undefined ? 'regions pending' : data.map((region) => region.name).join(', '));
  }
  function Home() {
    const {data} = useQuery(options.homeQueryOptions('IN'));
    return h('p', {id: 'home'}, data === undefined ? 'home pending' : `home ${data.region} ${data.generatedAt}`);
  }
  const fallback = h('p', null, 'loading');
  return h(QueryClientProvider, {client}, h('main', null,
    h(Genres),
    h(React.Suspense, {fallback}, h(Regions), h(React.Suspense, {fallback}, h(Home)))));
}

function deferredFetch() {
  const pending = [];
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
  const seen = [];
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
  const clients = [];
  let live = null;
  let view = null;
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
    assertSeeded(view, live, savedAt, requests);
  } finally {
    view?.unmount();
    for (const client of clients) client.clear();
  }
});

function assertSeeded(view, live, savedAt, requests) {
  assert.equal(view.serverHtml, '<main><p id="genres">genres pending</p><!--$--><p id="regions">regions pending</p><!--$--><p id="home">home pending</p><!--/$--><!--/$--></main>');
  assert.equal(view.html(), '<main><p id="genres">Action</p><!--$--><p id="regions">India, United States</p><!--$--><p id="home">home IN snapshot</p><!--/$--><!--/$--></main>');
  for (const options of [live.options.genresQueryOptions(), live.options.regionsQueryOptions(), live.options.homeQueryOptions('IN')]) {
    const state = live.client.getQueryState(options.queryKey);
    assert.deepEqual([state.status, state.dataUpdateCount, state.dataUpdatedAt], ['success', 0, savedAt], options.queryKey.join('/'));
  }
  assert.deepEqual(requests, []);
}

test('web seeds only a query that still has no data, and loader, fetched and in-flight data always win', async () => {
  const savedAt = Date.now() - 60 * 60_000;
  globalThis.window = {localStorage: memoryStorage(snapshots(Date.now() - 60_000, savedAt))};
  const requests = deferredFetch();
  const {options, client} = webModules();
  const stop = [];
  try {
    const loaded = [{code: 'GB', name: 'United Kingdom'}];
    client.setQueryData(options.regionsQueryOptions().queryKey, loaded, {updatedAt: savedAt});
    const regions = new QueryObserver(client, options.regionsQueryOptions());
    stop.push(regions.subscribe(() => undefined));
    assert.deepEqual(regions.getCurrentResult().data, loaded);

    const genres = new QueryObserver(client, options.genresQueryOptions());
    assert.equal(genres.getCurrentResult().data, undefined);
    stop.push(genres.subscribe(() => undefined));
    assert.deepEqual(genres.getCurrentResult().data, ACTION);
    assert.equal(client.getQueryState(options.genresQueryOptions().queryKey).dataUpdateCount, 0);

    const prefetch = client.prefetchQuery(options.homeQueryOptions('IN'));
    await drain();
    assert.deepEqual(requests.map((request) => request.url.pathname), ['/api/v2/home']);
    const homeObserver = new QueryObserver(client, options.homeQueryOptions('IN'));
    stop.push(homeObserver.subscribe(() => undefined));
    assert.equal(homeObserver.getCurrentResult().data.generatedAt, 'snapshot');
    assert.equal(homeObserver.getCurrentResult().dataUpdatedAt, savedAt);
    assert.equal(homeObserver.getCurrentResult().fetchStatus, 'fetching');
    requests[0].resolve(home('IN', 'fetched'));
    await prefetch;
    await drain();
    assert.equal(homeObserver.getCurrentResult().data.generatedAt, 'fetched');
    assert.equal(client.getQueryState(options.homeQueryOptions('IN').queryKey).dataUpdateCount, 1);

    const later = new QueryObserver(client, options.homeQueryOptions('IN'));
    stop.push(later.subscribe(() => undefined));
    assert.equal(later.getCurrentResult().data.generatedAt, 'fetched');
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
    const homeObserver = new QueryObserver(client, options.homeQueryOptions('IN'));
    assert.equal(homeObserver.getCurrentResult().data.generatedAt, 'snapshot');
    for (const query of [options.regionsQueryOptions(), options.homeQueryOptions('IN')]) {
      const state = client.getQueryState(query.queryKey);
      assert.deepEqual([state.status, state.dataUpdateCount, state.dataUpdatedAt], ['success', 0, savedAt]);
    }
  } finally {
    client.clear();
  }
});

const SHAPES = {
  'at the root and inside a Suspense boundary': (reader, fallback) => [
    h(reader, {key: 'a', id: 'a'}),
    h(React.Suspense, {key: 'b', fallback}, h(reader, {id: 'b'})),
  ],
  'in two nested Suspense boundaries': (reader, fallback) => [
    h(React.Suspense, {key: 'a', fallback}, h(reader, {id: 'a'}), h(React.Suspense, {fallback}, h(reader, {id: 'b'}))),
  ],
};

function sharedRegions(live, shape, read) {
  function Regions({id}) {
    const query = read(live)(live.options.regionsQueryOptions());
    const names = query.data === undefined ? 'none' : query.data.map((region) => region.name).join(', ');
    return h('p', {id}, `${query.status} ${query.fetchStatus} ${query.isError} ${names}`);
  }
  return h(QueryClientProvider, {client: live.client}, h('main', null, ...SHAPES[shape](Regions, h('p', null, 'loading'))));
}

async function hydrateShared(shape, read, hydrate) {
  const savedAt = Date.now() - 60_000;
  const requests = deferredFetch();
  const clients = [];
  let live = null;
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

const snapshotReader = (live) => live.useSnapshotQuery;
const rawReader = () => useQuery;

for (const shape of Object.keys(SHAPES)) {
  test(`web useSnapshotQuery read ${shape} hydrates in every pass, then both readers show the snapshot`, async () => {
    let run = null;
    try {
      run = await hydrateShared(shape, snapshotReader, assertHydrates);
      const {view, live, savedAt, requests} = run;
      assert.doesNotMatch(view.serverHtml, /India/);
      assert.equal((view.serverHtml.match(/pending fetching false none/g) ?? []).length, 2);
      await view.settle();
      assert.deepEqual(view.errors, []);
      assert.deepEqual(view.warnings, []);
      assert.equal((view.html().match(/success idle false India, United States/g) ?? []).length, 2);
      const state = live.client.getQueryState(live.options.regionsQueryOptions().queryKey);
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
    let run = null;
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
