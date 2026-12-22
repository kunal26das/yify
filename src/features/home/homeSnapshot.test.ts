import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';

const load = createRequire(import.meta.url);
const {loadTs} = load('../../../tests/helpers/loadTs.cjs');
const {QueryClient} = load('@tanstack/react-query');

const originalFetch = globalThis.fetch;
const SNAPSHOT_KEY = 'v2.cache.home';
const clients: {clear(): void}[] = [];

function queryClient(retry = true) {
  const client = new QueryClient(retry ? undefined : {defaultOptions: {queries: {retry: false}}});
  clients.push(client);
  return client;
}

interface MemoryKv {
  data: Map<string, string>;
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  removeItemSync(key: string): boolean;
  getAllKeysSync(): string[];
}

function memoryKv(): MemoryKv {
  const data = new Map<string, string>();
  return {
    data,
    getItemSync: (key) => data.get(key) ?? null,
    setItemSync: (key, value) => {
      data.set(key, value);
    },
    removeItemSync: (key) => data.delete(key),
    getAllKeysSync: () => [...data.keys()],
  };
}

function loadOptions() {
  const kv = memoryKv();
  const options = loadTs('src/core/query/options.ts', {'expo-sqlite/kv-store': {__esModule: true, default: kv}});
  return {kv, options};
}

function title(id: number, name: string) {
  const slug = name.toLowerCase().replace(/\W+/g, '-');
  return {
    key: `movie:${id}`,
    type: 'movie',
    id,
    slug,
    title: name,
    originalTitle: name,
    year: 2026,
    releaseDate: null,
    overview: `${name} overview`,
    posterPath: `https://images.filmhost.net/assets/images/movies/${slug}/medium-cover.jpg`,
    backdropPath: `https://images.filmhost.net/assets/images/movies/${slug}/background.jpg`,
    rating: 7.9,
    voteCount: null,
    genres: [{name: 'Action', slug: 'action'}],
    originalLanguage: 'en',
  };
}

function home(featured = 'Blade Runner 2099') {
  return {
    v: 2,
    generatedAt: '2026-12-15T10:00:00.000Z',
    hero: [{...title(1, featured), trailer: null}],
    rails: [{id: 'top-10', kind: 'ranked', items: [title(2, 'The Odyssey'), title(3, 'Steps')]}],
  };
}

function serve(respond: (url: URL) => Response) {
  const calls: URL[] = [];
  globalThis.fetch = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url);
    return respond(url);
  };
  return calls;
}

function savedKeys(kv: MemoryKv): string[] {
  return [...kv.data.keys()].filter((key) => key.startsWith('v2.cache.home')).sort();
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const client of clients.splice(0)) client.clear();
});

test('a successful home fetch writes v2.cache.home and the next cold start reads it back', async () => {
  const {kv, options} = loadOptions();
  const calls = serve(() => Response.json(home()));
  assert.equal(options.readHomeSnapshot(), null);
  assert.equal(options.homeQueryOptions().initialData(), undefined);
  const before = Date.now();
  const fetched = await queryClient().fetchQuery(options.homeQueryOptions());
  assert.deepEqual(calls.map((url) => `${url.pathname}${url.search}`), ['/api/v2/home']);
  assert.deepEqual(savedKeys(kv), [SNAPSHOT_KEY]);
  const envelope = JSON.parse(kv.data.get(SNAPSHOT_KEY) ?? '{}');
  assert.equal(envelope.v, 1);
  assert.ok(envelope.d.savedAt >= before && envelope.d.savedAt <= Date.now());
  const snapshot = options.readHomeSnapshot();
  assert.deepEqual(snapshot.data, fetched);
  assert.equal(snapshot.data.hero[0].title, 'Blade Runner 2099');
  const cold = options.homeQueryOptions();
  assert.deepEqual(cold.initialData(), fetched);
  assert.equal(cold.initialDataUpdatedAt(), snapshot.savedAt);
});

test('a newer save replaces the one snapshot', () => {
  const {kv, options} = loadOptions();
  options.writeHomeSnapshot(home(), 1_000);
  options.writeHomeSnapshot(home('Steps'), 4_000);
  assert.deepEqual(savedKeys(kv), [SNAPSHOT_KEY]);
  assert.equal(options.readHomeSnapshot().data.hero[0].title, 'Steps');
  assert.equal(options.readHomeSnapshot().savedAt, 4_000);
});

test('the snapshot seeds the query with initialDataUpdatedAt, which Home reads as saved data until a fetch succeeds', async () => {
  const {options} = loadOptions();
  const savedAt = Date.now() - 3 * 60 * 60 * 1000;
  options.writeHomeSnapshot(home(), savedAt);
  const client = queryClient(false);
  const seeded = client.getQueryCache().build(client, options.homeQueryOptions());
  assert.equal(seeded.state.status, 'success');
  assert.equal(seeded.state.dataUpdatedAt, savedAt);
  assert.equal(seeded.state.dataUpdateCount, 0);
  assert.equal(seeded.state.data.hero[0].title, 'Blade Runner 2099');
  assert.equal(seeded.isStaleByTime(options.QUERY_TIMES.home.staleTime), true);
  serve(() => Response.json(home('The Odyssey')));
  await client.fetchQuery(options.homeQueryOptions());
  assert.equal(seeded.state.dataUpdateCount, 1);
  assert.equal(seeded.state.data.hero[0].title, 'The Odyssey');
  assert.ok(options.readHomeSnapshot().savedAt > savedAt);
});

test('a failed refresh keeps the last good snapshot and unreadable snapshots are ignored', async () => {
  const {kv, options} = loadOptions();
  options.writeHomeSnapshot(home(), 5_000);
  serve(() => new Response('{"error":{"code":"upstream"}}', {status: 503, headers: {'content-type': 'application/json'}}));
  await assert.rejects(queryClient(false).fetchQuery({...options.homeQueryOptions(), staleTime: 0}));
  assert.equal(options.readHomeSnapshot().savedAt, 5_000);
  kv.data.set(SNAPSHOT_KEY, '{not json');
  assert.equal(options.readHomeSnapshot(), null);
  kv.data.set(SNAPSHOT_KEY, JSON.stringify({v: 99, d: {savedAt: 1, data: home()}}));
  assert.equal(options.readHomeSnapshot(), null);
  kv.data.set(SNAPSHOT_KEY, JSON.stringify({v: 1, d: {savedAt: 1, data: {...home(), v: 1}}}));
  assert.equal(options.readHomeSnapshot(), null);
  assert.equal(options.homeQueryOptions().initialData(), undefined);
});
