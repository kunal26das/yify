const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {QueryClient, QueryClientProvider} = require('@tanstack/react-query');
const {React, act, createKit, render} = require('../../../core/ui/testing/kit.cjs');

const ARTWORK = {type: 'tv', title: 'Lantern Street (2024)', overview: '', posterPath: '/lantern.jpg', backdropPath: null, rating: 7.4};
const clients = [];

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

function setup() {
  const kit = createKit();
  const fetched = [];
  const {useShowArtwork} = kit.load('src/features/title/public/showArtwork.ts', {
    '@/core/query/options': {
      findQueryOptions: (imdbId) => ({
        queryKey: ['v2', 'find', imdbId],
        queryFn: () => {
          fetched.push(imdbId);
          return new Promise(() => undefined);
        },
        staleTime: Infinity,
      }),
    },
  });
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  clients.push(client);
  const seen = [];
  function Probe({ids}) {
    seen.push(useShowArtwork(ids));
    return null;
  }
  const mount = (ids) => render(React.createElement(QueryClientProvider, {client}, React.createElement(Probe, {ids})));
  const update = (view, ids) => act(() => view.update(React.createElement(QueryClientProvider, {client}, React.createElement(Probe, {ids}))));
  return {client, fetched, seen, mount, update};
}

test('the artwork map keeps its identity across renders that pass a new array of the same ids', () => {
  const {client, seen, mount, update} = setup();
  client.setQueryData(['v2', 'find', 'tt0910001'], {v: 2, imdbId: 'tt0910001', artwork: ARTWORK});
  const view = mount(['tt0910001']);
  const first = seen.at(-1);
  assert.equal(first.get('tt0910001')?.title, 'Lantern Street (2024)');
  for (let round = 0; round < 3; round += 1) update(view, ['tt0910001']);
  assert.ok(seen.length >= 4);
  assert.ok(seen.every((map) => map === first), 'a new Map was built on a re-render');
  view.unmount();
});

test('the map changes only when the ids or the looked-up artwork change', async () => {
  const {client, fetched, seen, mount, update} = setup();
  const view = mount([]);
  const empty = seen.at(-1);
  assert.equal(empty.size, 0);
  update(view, []);
  assert.equal(seen.at(-1), empty);
  update(view, ['tt0910001', 'tt9100001']);
  const pending = seen.at(-1);
  assert.notEqual(pending, empty);
  assert.equal(pending.size, 0);
  assert.deepEqual(fetched.sort(), ['tt0910001', 'tt9100001']);
  await act(async () => {
    client.setQueryData(['v2', 'find', 'tt9100001'], {v: 2, imdbId: 'tt9100001', artwork: {...ARTWORK, title: 'Harbor Lights'}});
  });
  const loaded = seen.at(-1);
  assert.notEqual(loaded, pending);
  assert.deepEqual([...loaded.keys()], ['tt9100001']);
  update(view, ['tt0910001', 'tt9100001']);
  assert.equal(seen.at(-1), loaded);
  view.unmount();
});
