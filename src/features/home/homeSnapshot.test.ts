import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';

const load = createRequire(import.meta.url);
const {loadTs} = load('../../../tests/helpers/loadTs.cjs');
const {QueryClient} = load('@tanstack/react-query');

const originalFetch = globalThis.fetch;
const SNAPSHOT_PREFIX = 'v2.cache.home.';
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
  return {
    key: `movie:${id}`,
    type: 'movie',
    id,
    slug: name.toLowerCase().replace(/\W+/g, '-'),
    title: name,
    originalTitle: name,
    year: 2026,
    releaseDate: '2026-11-20',
    overview: `${name} overview`,
    posterPath: '/poster12345.jpg',
    backdropPath: '/backdrop1234.jpg',
    rating: 7.9,
    voteCount: 900,
    genreIds: [28],
    originalLanguage: 'en',
  };
}

function home(region: string, featured = 'Blade Runner 2099') {
  return {
    v: 2,
    region,
    generatedAt: '2026-12-15T10:00:00.000Z',
    hero: [{...title(1, featured), trailer: null}],
    rails: [{id: 'trending', kind: 'ranked', items: [title(2, 'The Odyssey'), title(3, 'Steps')]}],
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
  return [...kv.data.keys()].filter((key) => key.startsWith(SNAPSHOT_PREFIX)).sort();
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const client of clients.splice(0)) client.clear();
});

test('a successful home fetch writes v2.cache.home.<REGION> and the next cold start reads it back', async () => {
  const {kv, options} = loadOptions();
  const calls = serve((url) => Response.json(home(url.searchParams.get('region') ?? 'US')));
  assert.equal(options.readHomeSnapshot('IN'), null);
  assert.equal(options.homeQueryOptions('IN').initialData(), undefined);
  const before = Date.now();
  const fetched = await queryClient().fetchQuery(options.homeQueryOptions('IN'));
  assert.deepEqual(calls.map((url) => `${url.pathname}?${url.searchParams}`), ['/api/v2/home?region=IN']);
  assert.deepEqual(savedKeys(kv), ['v2.cache.home.IN']);
  const envelope = JSON.parse(kv.data.get('v2.cache.home.IN') ?? '{}');
  assert.equal(envelope.v, 1);
  assert.ok(envelope.d.savedAt >= before && envelope.d.savedAt <= Date.now());
  const snapshot = options.readHomeSnapshot('IN');
  assert.deepEqual(snapshot.data, fetched);
  assert.equal(snapshot.data.hero[0].title, 'Blade Runner 2099');
  const cold = options.homeQueryOptions('IN');
  assert.deepEqual(cold.initialData(), fetched);
  assert.equal(cold.initialDataUpdatedAt(), snapshot.savedAt);
});

test('only the two most recently saved regions are kept', () => {
  const {kv, options} = loadOptions();
  assert.equal(options.HOME_SNAPSHOT_REGIONS, 2);
  options.writeHomeSnapshot(home('IN'), 1_000);
  options.writeHomeSnapshot(home('US'), 2_000);
  assert.deepEqual(savedKeys(kv), ['v2.cache.home.IN', 'v2.cache.home.US']);
  options.writeHomeSnapshot(home('GB'), 3_000);
  assert.deepEqual(savedKeys(kv), ['v2.cache.home.GB', 'v2.cache.home.US']);
  assert.equal(options.readHomeSnapshot('IN'), null);
  options.writeHomeSnapshot(home('IN', 'Steps'), 4_000);
  assert.deepEqual(savedKeys(kv), ['v2.cache.home.GB', 'v2.cache.home.IN']);
  assert.equal(options.readHomeSnapshot('IN').data.hero[0].title, 'Steps');
  assert.equal(options.readHomeSnapshot('IN').savedAt, 4_000);
  assert.equal(options.readHomeSnapshot('US'), null);
});

test('the snapshot seeds the query with initialDataUpdatedAt, which Home reads as saved data until a fetch succeeds', async () => {
  const {options} = loadOptions();
  const savedAt = Date.now() - 3 * 60 * 60 * 1000;
  options.writeHomeSnapshot(home('IN'), savedAt);
  const client = queryClient(false);
  const seeded = client.getQueryCache().build(client, options.homeQueryOptions('IN'));
  assert.equal(seeded.state.status, 'success');
  assert.equal(seeded.state.dataUpdatedAt, savedAt);
  assert.equal(seeded.state.dataUpdateCount, 0);
  assert.equal(seeded.state.data.hero[0].title, 'Blade Runner 2099');
  assert.equal(seeded.isStaleByTime(options.QUERY_TIMES.home.staleTime), true);
  serve(() => Response.json(home('IN', 'The Odyssey')));
  await client.fetchQuery(options.homeQueryOptions('IN'));
  assert.equal(seeded.state.dataUpdateCount, 1);
  assert.equal(seeded.state.data.hero[0].title, 'The Odyssey');
  assert.ok(options.readHomeSnapshot('IN').savedAt > savedAt);
});

test('a failed refresh keeps the last good snapshot and unreadable snapshots are ignored', async () => {
  const {kv, options} = loadOptions();
  options.writeHomeSnapshot(home('IN'), 5_000);
  serve(() => new Response('{"error":{"code":"upstream"}}', {status: 503, headers: {'content-type': 'application/json'}}));
  await assert.rejects(queryClient(false).fetchQuery({...options.homeQueryOptions('IN'), staleTime: 0}));
  assert.equal(options.readHomeSnapshot('IN').savedAt, 5_000);
  kv.data.set('v2.cache.home.US', '{not json');
  assert.equal(options.readHomeSnapshot('US'), null);
  kv.data.set('v2.cache.home.US', JSON.stringify({v: 99, d: {savedAt: 1, data: home('US')}}));
  assert.equal(options.readHomeSnapshot('US'), null);
  kv.data.set('v2.cache.home.US', JSON.stringify({v: 1, d: {savedAt: 1, data: home('IN')}}));
  assert.equal(options.readHomeSnapshot('US'), null);
  assert.equal(options.homeQueryOptions('US').initialData(), undefined);
});
