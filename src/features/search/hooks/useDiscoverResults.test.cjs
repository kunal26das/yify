const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const React = require('react');
const {QueryClientProvider, environmentManager} = require('@tanstack/react-query');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');
const {assertHydrates} = require('../../../../tests/helpers/hydration.cjs');
const DISCOVER = require('../../../server/fixtures/v2/discover.movie.json');

const h = React.createElement;
const originalFetch = globalThis.fetch;
const serverDefault = environmentManager.isServer();
const WINDOW = {useWindowDimensions: () => ({width: 1280, height: 900, scale: 1, fontScale: 1})};
const SERVER_LINE = 'loading · 0';
const NEW_ON_STREAMING = {type: 'movie', monetization: 'stream', sort: 'release'};

afterEach(() => {
  globalThis.fetch = originalFetch;
  environmentManager.setIsServer(() => serverDefault);
});

function prefs(region) {
  return {v: 1, d: {
    values: {theme: 'dark', accent: 'default', region, services: {}, recentPaused: false, trailerCaptions: false},
    stamps: {theme: 0, accent: 0, region: 6, services: 0, recentPaused: 0, trailerCaptions: 0},
    rev: 1,
  }};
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
  const {useDiscoverResults} = loadTs('src/features/search/hooks/useDiscoverResults.ts', {...base, '@/core/query/options': options});
  const {discoverParamsFor} = loadTs('src/features/search/searchState.ts');
  const {searchUrlCodec} = loadTs('src/core/navigation/searchUrl.ts');
  const {createQueryClient} = loadTs('src/core/query/client.ts');
  return {useDiscoverResults, useEffectiveRegion: region.useEffectiveRegion, discoverParamsFor, searchUrlCodec, client: createQueryClient()};
}

function app(live, params) {
  const state = live.searchUrlCodec.parse(params);
  function Browse({id}) {
    const results = live.useDiscoverResults(live.discoverParamsFor(state, live.useEffectiveRegion()));
    return h('p', {id}, [results.status, results.items.length].join(' · '));
  }
  const fallback = h('p', null, 'loading');
  return h(QueryClientProvider, {client: live.client}, h('main', null,
    h(Browse, {id: 'root'}),
    h(React.Suspense, {fallback}, h(Browse, {id: 'outer'}), h(React.Suspense, {fallback}, h(Browse, {id: 'inner'})))));
}

function deferredFetch() {
  const pending = [];
  globalThis.fetch = (input) => new Promise((resolve) => {
    const url = new URL(String(input), 'https://yify.expo.app');
    pending.push({url, resolve: (body) => resolve(Response.json(body))});
  });
  return pending;
}

function count(html, line) {
  return html.split(line).length - 1;
}

test('web: a document load of a Browse URL filtered by streaming hydrates every reader and requests discover only for the stored region', async () => {
  const requests = deferredFetch();
  const clients = [];
  let view = null;
  try {
    view = await assertHydrates({
      storage: {'v2.prefs': prefs('IN')},
      render: (side) => {
        environmentManager.setIsServer(() => side === 'server');
        const live = webModules();
        clients.push(live.client);
        return app(live, NEW_ON_STREAMING);
      },
    });
    assert.equal(count(view.serverHtml, SERVER_LINE), 3);
    await view.settle();
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
    assert.equal(count(view.html(), SERVER_LINE), 3);
    assert.deepEqual(requests.map(({url}) => [url.pathname, url.searchParams.get('region'), url.searchParams.get('monetization')]), [['/api/v2/discover', 'IN', 'stream']]);
    await view.act(async () => {
      requests[0].resolve(DISCOVER);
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
