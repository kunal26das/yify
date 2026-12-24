import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; });
  return {promise, resolve, reject};
}

test('show details share their identical first episode-page request and JSON decoding', async (t) => {
  const {EztvApiDataSource} = loadTs<typeof import('@/server/sources/eztv/dataSource')>('src/server/sources/eztv/dataSource.ts');
  const {EztvShowRepository} = loadTs<typeof import('@/server/sources/eztv/showRepository')>('src/server/sources/eztv/showRepository.ts');
  const response = deferred<void>();
  let requests = 0;
  let parses = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests += 1;
    await response.promise;
    return {ok: true, json: async () => { parses += 1; return {page: 1, torrents: []}; }};
  });
  const repository = new EztvShowRepository(new EztvApiDataSource());
  const title = repository.listShows({page: 1, imdbId: '123'});
  const episodes = repository.listEpisodes('123');
  response.resolve();
  await Promise.all([title, episodes]);
  assert.equal(requests, 1);
  assert.equal(parses, 1);
});

test('EZTV reuses recent pages but refreshes after one minute and isolates endpoints', async (t) => {
  const {EztvApiDataSource} = loadTs<typeof import('@/server/sources/eztv/dataSource')>('src/server/sources/eztv/dataSource.ts');
  let now = 1000;
  let baseUrl = 'https://first.example/api';
  const requests: string[] = [];
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    requests.push(url);
    return {ok: true, json: async () => ({page: 1, torrents: []})};
  });
  const api = new EztvApiDataSource(() => baseUrl);
  await api.getTorrents({page: 1, imdb_id: '123'});
  await api.getTorrents({page: 1, limit: 50, imdb_id: '123'});
  assert.equal(requests.length, 1);
  now += 60_000;
  await api.getTorrents({page: 1, imdb_id: '123'});
  assert.equal(requests.length, 2);
  baseUrl = 'https://second.example/api';
  await api.getTorrents({page: 1, imdb_id: '123'});
  assert.equal(requests.length, 3);
  assert.ok(requests[2].startsWith(baseUrl));
});

test('transient EZTV errors recover with one shared retry and cache the successful result', async (t) => {
  const {EztvApiDataSource} = loadTs<typeof import('@/server/sources/eztv/dataSource')>('src/server/sources/eztv/dataSource.ts');
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests += 1;
    return requests === 1
      ? {ok: false, status: 503}
      : {ok: true, json: async () => ({torrents: []})};
  });
  const api = new EztvApiDataSource();
  const results = await Promise.allSettled([api.getTorrents({page: 1}), api.getTorrents({page: 1})]);
  assert.equal(requests, 2);
  assert.ok(results.every((result) => result.status === 'fulfilled'));
  await api.getTorrents({page: 1});
  assert.equal(requests, 2);
});
