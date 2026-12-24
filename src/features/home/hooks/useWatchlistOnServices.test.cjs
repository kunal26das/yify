const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {QueryClient, QueryClientProvider} = require('@tanstack/react-query');
const {React, act, createKit, render} = require('../../../core/ui/testing/kit.cjs');

const originalFetch = globalThis.fetch;
const cleanups = [];
const NETFLIX = {id: 8, name: 'Netflix', logoPath: '/netflix.jpg', priority: 1};
const ENTRIES = [
  {key: 'movie:603', addedAt: 2, snapshot: {title: 'The Matrix', year: 1999, posterPath: null, slug: 'the-matrix'}},
  {key: 'movie:604', addedAt: 1, snapshot: {title: 'The Matrix Reloaded', year: 2003, posterPath: null, slug: 'the-matrix-reloaded'}},
];

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function regionStore() {
  let resolved = null;
  const listeners = new Set();
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    module: {
      useEffectiveRegion: () => React.useSyncExternalStore(subscribe, () => resolved ?? 'US'),
      useResolvedRegion: () => React.useSyncExternalStore(subscribe, () => resolved),
    },
    resolve(code) {
      resolved = code;
      for (const listener of [...listeners]) listener();
    },
  };
}

function recordAvailability() {
  const bodies = [];
  globalThis.fetch = (input, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    const offers = {stream: [NETFLIX], free: [], ads: [], rent: [], buy: []};
    const items = Object.fromEntries(body.keys.map((key) => [key, {region: body.region, offers, link: null, attribution: 'JustWatch'}]));
    return Promise.resolve(new Response(JSON.stringify({v: 2, region: body.region, items, failed: []}), {status: 200, headers: {'content-type': 'application/json'}}));
  };
  return bodies;
}

async function settle() {
  await act(async () => {
    for (let round = 0; round < 6; round += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function mount(file, exportName, region, read) {
  const kit = createKit();
  const mod = kit.load(file, {
    '@/features/settings/public/region': region.module,
    '@/features/settings/public/streaming': {useMyServices: () => [8]},
    '@/features/library/public/watchlist': {useWatchlist: (select) => select(ENTRIES)},
  });
  const hook = mod[exportName];
  function Probe() {
    return React.createElement('Text', null, read(hook));
  }
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = render(React.createElement(QueryClientProvider, {client}, React.createElement(Probe)));
  cleanups.push(() => {
    view.unmount();
    client.clear();
  });
  return () => view.root.findByType('Text').props.children;
}

test('Home checks the watchlist against services only once the region is resolved, and only for that region', async () => {
  const bodies = recordAvailability();
  const region = regionStore();
  const text = mount('src/features/home/hooks/useWatchlistOnServices.ts', 'useWatchlistOnServices', region, (hook) => {
    const result = hook();
    return `${result.status}:${result.matches.length}`;
  });
  await settle();
  assert.deepEqual(bodies, []);
  assert.equal(text(), 'loading:0');
  region.resolve('IN');
  await settle();
  assert.deepEqual(bodies.map((body) => body.region), ['IN']);
  assert.deepEqual(bodies[0].keys.sort(), ['movie:603', 'movie:604']);
  assert.equal(text(), 'ready:2');
});
