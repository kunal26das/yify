const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const React = require('react');
const {QueryClientProvider, environmentManager} = require('@tanstack/react-query');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');
const {assertHydrates} = require('../../../../tests/helpers/hydration.cjs');
const HOME_IN = require('../../../server/fixtures/v2/home.IN.json');
const HOME_US = require('../../../server/fixtures/v2/home.US.json');

const h = React.createElement;
const originalFetch = globalThis.fetch;
const serverDefault = environmentManager.isServer();
const MINUTE = 60_000;
const WINDOW = {useWindowDimensions: () => ({width: 1280, height: 900, scale: 1, fontScale: 1})};
const SERVER_LINE = 'loading · 0 · none';

afterEach(() => {
  globalThis.fetch = originalFetch;
  environmentManager.setIsServer(() => serverDefault);
});

function trendingTitles(home) {
  return home.rails.find((rail) => rail.id === 'trending').items.slice(0, 10).map((title) => title.title);
}

function reversedTrending(home) {
  return {...home, rails: home.rails.map((rail) => (rail.id === 'trending' ? {...rail, items: [...rail.items].reverse()} : rail))};
}

function prefs(region) {
  return {v: 1, d: {
    values: {theme: 'dark', accent: 'default', region, services: {}, recentPaused: false, trailerCaptions: false},
    stamps: {theme: 0, accent: 0, region: region === null ? 0 : 6, services: 0, recentPaused: 0, trailerCaptions: 0},
    rev: 1,
  }};
}

function stored(home, region, savedAt) {
  return {'v2.prefs': prefs(region), [`v2.cache.home.${home.region}`]: {v: 1, d: {savedAt, data: home}}};
}

function webModules() {
  const quiet = () => undefined;
  const base = {
    '@/core/storage/kv': loadTs('src/core/storage/kv.web.ts'),
    '@/core/platform/hydration': loadTs('src/core/platform/hydration.web.ts'),
    'react-native': WINDOW,
    '../settingChanges': {trackPreferenceChange: quiet, trackSettingChange: quiet},
  };
  const preferences = loadTs('src/features/settings/public/preferences.ts', base);
  const region = loadTs('src/features/settings/public/region.ts', {
    ...base,
    './preferences': preferences,
    '../platform/regionProbe': {regionProbe: {geo: null, device: () => 'US'}, initialDetection: () => null},
  });
  const options = loadTs('src/core/query/options.ts', base);
  const {useTrending} = loadTs('src/features/search/hooks/useTrending.ts', {
    ...base,
    '@/core/query/options': options,
    '@/features/settings/public/region': region,
  });
  const {createQueryClient} = loadTs('src/core/query/client.ts');
  return {useTrending, options, client: createQueryClient()};
}

function app(live) {
  function Trending({id}) {
    const trending = live.useTrending();
    return h('p', {id}, [trending.status, trending.items.length, trending.items[0]?.title ?? 'none'].join(' · '));
  }
  const fallback = h('p', null, 'loading');
  return h(QueryClientProvider, {client: live.client}, h('main', null,
    h(Trending, {id: 'root'}),
    h(React.Suspense, {fallback}, h(Trending, {id: 'outer'}), h(React.Suspense, {fallback}, h(Trending, {id: 'inner'})))));
}

function deferredFetch() {
  const pending = [];
  globalThis.fetch = (input) => new Promise((resolve) => {
    const url = new URL(String(input), 'https://yify.expo.app');
    pending.push({path: `${url.pathname}${url.search}`, resolve: (body) => resolve(Response.json(body))});
  });
  return pending;
}

function count(html, line) {
  return html.split(line).length - 1;
}

async function hydrateTrending(storage, check) {
  const requests = deferredFetch();
  const clients = [];
  let view = null;
  let live = null;
  try {
    view = await assertHydrates({
      storage,
      render: (side) => {
        environmentManager.setIsServer(() => side === 'server');
        live = webModules();
        clients.push(live.client);
        return app(live);
      },
    });
    await check({view, live, requests});
  } finally {
    view?.unmount();
    for (const client of clients) {
      await client.cancelQueries();
      client.clear();
    }
  }
}

async function settleFetch(view, request, body) {
  await view.act(async () => {
    request.resolve(body);
    for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

test('web: a repeat visit to Search in the server region hydrates every trending reader, although the root seeds the snapshot before the boundaries hydrate', async () => {
  const savedAt = Date.now() - 20 * MINUTE;
  const saved = trendingTitles(HOME_US);
  const fetched = reversedTrending(HOME_US);
  await hydrateTrending(stored(HOME_US, null, savedAt), async ({view, live, requests}) => {
    assert.equal(saved.length, 10);
    assert.equal(count(view.serverHtml, SERVER_LINE), 3);
    for (const title of saved) assert.equal(view.serverHtml.includes(title), false);
    await view.settle();
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
    assert.equal(count(view.html(), `ready · 10 · ${saved[0]}`), 3);
    const seeded = live.client.getQueryState(live.options.homeQueryOptions('US').queryKey);
    assert.deepEqual([seeded.dataUpdateCount, seeded.dataUpdatedAt], [0, savedAt]);
    assert.deepEqual(requests.map((request) => request.path), ['/api/v2/home?region=US']);
    await settleFetch(view, requests[0], fetched);
    assert.notEqual(trendingTitles(fetched)[0], saved[0]);
    assert.equal(count(view.html(), `ready · 10 · ${trendingTitles(fetched)[0]}`), 3);
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  });
});

test('web: a repeat visit to Search with a stored region hydrates every trending reader, then shows that region\'s saved top 10 until the refetch lands', async () => {
  const savedAt = Date.now() - 20 * MINUTE;
  const saved = trendingTitles(HOME_IN);
  const fetched = reversedTrending(HOME_IN);
  await hydrateTrending(stored(HOME_IN, 'IN', savedAt), async ({view, live, requests}) => {
    assert.equal(count(view.serverHtml, SERVER_LINE), 3);
    for (const title of saved) assert.equal(view.serverHtml.includes(title), false);
    await view.settle();
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
    assert.equal(count(view.html(), `ready · 10 · ${saved[0]}`), 3);
    const seeded = live.client.getQueryState(live.options.homeQueryOptions('IN').queryKey);
    assert.deepEqual([seeded.dataUpdateCount, seeded.dataUpdatedAt], [0, savedAt]);
    const home = requests.filter((request) => request.path === '/api/v2/home?region=IN');
    assert.equal(home.length, 1);
    await settleFetch(view, home[0], fetched);
    assert.equal(count(view.html(), `ready · 10 · ${trendingTitles(fetched)[0]}`), 3);
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  });
});
