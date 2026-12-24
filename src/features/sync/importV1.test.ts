import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {LegacySources} from '@/core/domain/legacy/convert';
import {decode as decodeMeta, V1_IMPORT_VERSION} from '@/core/domain/sync/meta';
import * as watchlist from '@/core/domain/sync/watchlist';
import {CODECS, KEYS} from '@/core/storage/keys';
import {readValue} from '@/core/storage/json';
import {importV1} from './importV1';
import type {FakeFirestore} from './testing/fakes';
import {createFakeFirestore} from './testing/fakes';
import type {Device} from './testing/harness';
import {device, START} from './testing/harness';

const UID = 'user-v1';
const HOUR = 60 * 60 * 1000;
const COVER = 'https://images.filmhost.net/assets/images/movies/heat_1995/medium-cover.jpg';

interface V1Item {
  id: number;
  title: string;
  imdbCode?: string;
  rating?: number;
  genres?: string[];
  backgroundImageUrl?: string;
}

function v1Users(fake: FakeFirestore, items: V1Item[], historyRating?: number): string {
  return fake.put(`users/${UID}`, {
    watchlist: {stringValue: JSON.stringify({version: 2, items: items.map((item) => ({year: 1999, imdbCode: '', ...item})), marks: {}})},
    watchlistUpdatedAt: {integerValue: String(START - 10 * HOUR)},
    history: {stringValue: JSON.stringify({version: 1, clearedAt: 0, removed: {}, entries: [{key: 'movie:77', title: 'Heat', watchedAt: START - 3 * HOUR, rating: historyRating}]})},
    historyUpdatedAt: {integerValue: String(START - 3 * HOUR)},
    library: {stringValue: JSON.stringify({version: 1, clearedAt: 0, watched: {77: {at: START - 5 * HOUR, value: true}}, collections: {c_1: {name: 'Heists', updatedAt: START - 4 * HOUR, removedAt: 0}}, memberships: {c_1: {77: {at: START - 4 * HOUR, value: true}}}})},
    libraryUpdatedAt: {integerValue: String(START - 4 * HOUR)},
    preferences: {stringValue: JSON.stringify({theme: 'light', watchRegion: 'IN', streamingServices: {IN: ['tmdb:8']}, historyPaused: false, playback: {trailerCaptions: true}})},
    preferencesUpdatedAt: {integerValue: String(START - 20 * HOUR)},
  });
}

function v1Journal(fake: FakeFirestore, deleting = false, genres: string[] = []): string {
  const entries = {j_1: {id: 'j_1', movie: {id: 8462, title: 'The Matrix', year: 1999, genres}, watchedOn: '2026-11-02', rating: 9, note: 'Again', updatedAt: START - 6 * HOUR, deletedAt: 0}};
  return fake.put(`journals/${UID}`, {
    payload: {stringValue: deleting ? '{"version":1,"clearedAt":0,"entries":{}}' : JSON.stringify({version: 1, clearedAt: 0, entries})},
    updatedAt: {integerValue: String(START - 6 * HOUR)},
    deleting: {booleanValue: deleting},
  });
}

function importingDevice(fake: FakeFirestore, local: LegacySources = {}): Device {
  return device(fake, {importV1: (request, adapters, rest) => importV1({rest, adapters, localSources: () => local}, request)});
}

async function signIn(target: Device): Promise<void> {
  target.engine.setUid(UID);
  await target.engine.whenIdle();
}

function remoteMeta(fake: FakeFirestore) {
  return decodeMeta(fake.payload(`users/${UID}/sections/meta`) ?? '');
}

test('the first run imports the v1 documents into every section and writes meta once', async () => {
  const fake = createFakeFirestore(START);
  const usersTime = v1Users(fake, [{id: 8462, title: 'The Matrix', imdbCode: 'tt0133093'}, {id: 77, title: 'Heat'}]);
  const journalTime = v1Journal(fake);
  const phone = importingDevice(fake);
  await signIn(phone);
  assert.deepEqual(Object.keys(phone.watchlist.state().entries).sort(), ['movie:77', 'movie:8462']);
  const live = Object.values(phone.diary.state().entries).filter((entry) => entry.deletedAt === 0);
  assert.deepEqual(live.map((entry) => [entry.id, entry.key]).sort(), [['j_1', 'movie:8462'], ['w1_77', 'movie:77']]);
  assert.deepEqual(Object.keys(phone.lists.state().lists.c_1?.items ?? {}), ['movie:77']);
  assert.deepEqual(Object.keys(phone.recent.state().entries), ['movie:77']);
  assert.equal(phone.preferences.state().values.theme, 'light');
  assert.equal(phone.preferences.state().stamps.theme, START - 20 * HOUR);
  assert.deepEqual(remoteMeta(fake), {v1Import: {at: START, version: V1_IMPORT_VERSION, usersUpdateTime: usersTime, journalUpdateTime: journalTime}});
  const metaWrites = fake.requests.filter((request) => request.path === ':commit' && JSON.stringify(request.body).includes('/sections/meta'));
  assert.equal(metaWrites.length, 1);
  assert.deepEqual((metaWrites[0].body as {writes: {currentDocument: unknown}[]}).writes[0].currentDocument, {exists: false});
  for (const section of ['watchlist', 'diary', 'lists', 'recent', 'preferences']) assert.ok(fake.payload(`users/${UID}/sections/${section}`), section);
  assert.equal(fake.documents.get(`users/${UID}`)?.updateTime, usersTime);
  assert.deepEqual(phone.engine.importStatus(), {lastImportedAt: START, running: false});
});

test('an account without v1 documents still records the import and later runs skip it', async () => {
  const fake = createFakeFirestore(START);
  const phone = importingDevice(fake);
  await signIn(phone);
  assert.deepEqual(remoteMeta(fake), {v1Import: {at: START, version: V1_IMPORT_VERSION, usersUpdateTime: null, journalUpdateTime: null}});
  const count = fake.requests.length;
  await phone.engine.trigger('manual');
  assert.equal(fake.requests.slice(count).some((request) => request.path === `users/${UID}`), false);
});

test('a newer v1 updateTime found by the hourly check imports again and updates meta', async () => {
  const fake = createFakeFirestore(START);
  v1Users(fake, [{id: 8462, title: 'The Matrix', imdbCode: 'tt0133093'}]);
  v1Journal(fake);
  const phone = importingDevice(fake);
  await signIn(phone);
  const newer = v1Users(fake, [{id: 8462, title: 'The Matrix', imdbCode: 'tt0133093'}, {id: 603, title: 'Arrival', imdbCode: 'tt2543164'}]);
  await phone.timers.advance(HOUR - 1000);
  await phone.engine.trigger('manual');
  assert.equal(phone.watchlist.state().entries['movie:603'], undefined);
  await phone.timers.advance(1000);
  await phone.engine.trigger('manual');
  assert.ok(phone.watchlist.state().entries['movie:603']);
  assert.equal(remoteMeta(fake)?.v1Import?.usersUpdateTime, newer);
  assert.equal(remoteMeta(fake)?.v1Import?.at, START + HOUR);
  const checks = fake.requests.filter((request) => request.path === `users/${UID}` && request.query === '?mask.fieldPaths=preferencesUpdatedAt');
  assert.equal(checks.length, 1);
  assert.equal(readValue(phone.kv, KEYS.syncState(UID), CODECS.syncState)?.v1CheckedAt, START + HOUR);
});

test('an unchanged v1 account is checked at most hourly and never imported twice', async () => {
  const fake = createFakeFirestore(START);
  v1Users(fake, [{id: 1, title: 'One'}]);
  const phone = importingDevice(fake);
  await signIn(phone);
  await phone.timers.advance(HOUR);
  await phone.engine.trigger('manual');
  await phone.engine.trigger('manual');
  const full = fake.requests.filter((request) => request.path === `users/${UID}` && request.query === '');
  assert.equal(full.length, 1);
  assert.equal(fake.requests.filter((request) => request.query === '?mask.fieldPaths=preferencesUpdatedAt').length, 1);
});

test('meta written first by another device is read back and the merge continues', async () => {
  const fake = createFakeFirestore(START);
  v1Users(fake, [{id: 77, title: 'Heat'}]);
  const phone = importingDevice(fake);
  fake.intercept(({method, path}) => {
    if (method !== 'GET' || path !== `users/${UID}/sections/meta`) return null;
    fake.put(`users/${UID}/sections/meta`, {payload: {stringValue: `{"v":1,"v1Import":{"at":5,"journalUpdateTime":null,"usersUpdateTime":"x","version":${V1_IMPORT_VERSION}}}`}, schema: {integerValue: '1'}});
    return {status: 404, body: {error: {status: 'NOT_FOUND'}}};
  });
  await signIn(phone);
  assert.ok(phone.watchlist.state().entries['movie:77']);
  assert.equal(remoteMeta(fake)?.v1Import?.at, 5);
  assert.equal(phone.engine.status().state, 'idle');
});

test('an import recorded by an earlier client runs again exactly once and records the new version', async () => {
  const fake = createFakeFirestore(START);
  const usersTime = v1Users(fake, [{id: 8462, title: 'The Matrix', imdbCode: 'tt0133093'}, {id: 77, title: 'Heat'}]);
  fake.put(`users/${UID}/sections/meta`, {payload: {stringValue: `{"v":1,"v1Import":{"at":5,"journalUpdateTime":null,"usersUpdateTime":"${usersTime}"}}`}, schema: {integerValue: '1'}});
  const phone = importingDevice(fake);
  await signIn(phone);
  assert.deepEqual(Object.keys(phone.watchlist.state().entries).sort(), ['movie:77', 'movie:8462']);
  assert.deepEqual(remoteMeta(fake), {v1Import: {at: START, version: V1_IMPORT_VERSION, usersUpdateTime: usersTime, journalUpdateTime: null}});
  const full = () => fake.requests.filter((request) => request.path === `users/${UID}` && request.query === '').length;
  assert.equal(full(), 1);
  await phone.timers.advance(HOUR);
  await phone.engine.trigger('manual');
  await phone.engine.trigger('manual');
  assert.equal(full(), 1);
  const laptop = importingDevice(fake);
  await signIn(laptop);
  assert.equal(full(), 1);
  assert.deepEqual(Object.keys(laptop.watchlist.state().entries).sort(), ['movie:77', 'movie:8462']);
});

test('a v1 journal in deletion stops the run with the deleted status', async () => {
  const fake = createFakeFirestore(START);
  v1Journal(fake, true);
  const phone = importingDevice(fake);
  await signIn(phone);
  assert.deepEqual(phone.engine.status(), {state: 'deleted'});
});

test('local v1 data keeps the YTS id as the key and fills in titles and posters the account lacks', async () => {
  const fake = createFakeFirestore(START);
  v1Users(fake, []);
  v1Journal(fake);
  const phone = importingDevice(fake, {watchlist: [{id: 77, title: 'Heat', year: 1995, imdbCode: 'tt0113277', posterUrl: COVER}]});
  await signIn(phone);
  const live = Object.values(phone.diary.state().entries).filter((entry) => entry.deletedAt === 0);
  assert.deepEqual(live.map((entry) => entry.key).sort(), ['movie:77', 'movie:8462']);
  const heat = live.find((entry) => entry.key === 'movie:77');
  assert.equal(heat?.snapshot.title, 'Heat');
  assert.equal(heat?.snapshot.year, 1995);
  assert.equal(heat?.snapshot.posterPath, COVER);
  assert.equal(phone.recent.state().entries['movie:77']?.snapshot.posterPath, COVER);
});

test('import again re-runs the import, updates its time and reports the result', async () => {
  const fake = createFakeFirestore(START);
  v1Users(fake, [{id: 77, title: 'Heat'}]);
  const phone = importingDevice(fake);
  await signIn(phone);
  await phone.timers.advance(10 * 60 * 1000);
  assert.equal(await phone.engine.importAgain(), 'ok');
  assert.equal(remoteMeta(fake)?.v1Import?.at, START + 10 * 60 * 1000);
  assert.deepEqual(phone.engine.importStatus(), {lastImportedAt: START + 10 * 60 * 1000, running: false});
  fake.intercept(({path}) => (path === `users/${UID}` ? {status: 500, body: {error: {status: 'INTERNAL'}}} : null));
  assert.equal(await phone.engine.importAgain(), 'failed');
  assert.ok(readValue(phone.kv, KEYS.syncState(UID), CODECS.syncState)?.importPending);
});

const BACKDROP = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/background.jpg';

test('imported snapshots carry the backdrop, rating and genres of the v1 movies, journal and history', async () => {
  const fake = createFakeFirestore(START);
  v1Users(fake, [{id: 8462, title: 'The Matrix', imdbCode: 'tt0133093', rating: 8.7, genres: ['Action', 'Sci-Fi'], backgroundImageUrl: BACKDROP}, {id: 77, title: 'Heat'}], 8.3);
  v1Journal(fake, false, ['Action', 'Sci-Fi']);
  const phone = importingDevice(fake);
  await signIn(phone);
  assert.deepEqual(phone.watchlist.state().entries['movie:8462']?.snapshot, {title: 'The Matrix', year: 1999, posterPath: null, slug: '', backdropPath: BACKDROP, rating: 8.7, genres: ['Action', 'Sci-Fi']});
  assert.equal(phone.watchlist.state().entries['movie:77']?.snapshot.rating, 8.3);
  assert.deepEqual(phone.diary.state().entries.j_1.snapshot.genres, ['Action', 'Sci-Fi']);
  assert.equal(phone.diary.state().entries.j_1.snapshot.backdropPath, BACKDROP);
  assert.equal(phone.recent.state().entries['movie:77']?.snapshot.rating, 8.3);
  const remote = watchlist.decode(fake.payload(`users/${UID}/sections/watchlist`) ?? '');
  assert.deepEqual(remote?.entries['movie:8462']?.snapshot, phone.watchlist.state().entries['movie:8462']?.snapshot);
});

test('an account imported before the facts existed runs the import once more and fills them in without moving any entry', async () => {
  const fake = createFakeFirestore(START);
  const usersTime = v1Users(fake, [{id: 8462, title: 'The Matrix', imdbCode: 'tt0133093', rating: 8.7, genres: ['Action', 'Sci-Fi'], backgroundImageUrl: BACKDROP}, {id: 77, title: 'Heat'}]);
  const earlier: ReturnType<typeof watchlist.empty> = {entries: {
    'movie:8462': {addedAt: 1002, snapshot: {title: 'The Matrix', year: 1999, posterPath: null, slug: ''}},
    'movie:77': {addedAt: 1001, snapshot: {title: 'Heat', year: 1999, posterPath: null, slug: ''}},
  }, removed: {}};
  fake.put(`users/${UID}/sections/watchlist`, {payload: {stringValue: watchlist.encode(earlier)}, schema: {integerValue: '1'}});
  fake.put(`users/${UID}/sections/meta`, {payload: {stringValue: `{"v":1,"v1Import":{"at":5,"journalUpdateTime":null,"usersUpdateTime":"${usersTime}","version":2}}`}, schema: {integerValue: '1'}});
  const phone = importingDevice(fake);
  await signIn(phone);
  const entries = phone.watchlist.state().entries;
  assert.deepEqual(Object.keys(entries).sort(), ['movie:77', 'movie:8462']);
  assert.equal(entries['movie:8462']?.addedAt, 1002);
  assert.equal(entries['movie:77']?.addedAt, 1001);
  assert.deepEqual(entries['movie:8462']?.snapshot, {title: 'The Matrix', year: 1999, posterPath: null, slug: '', backdropPath: BACKDROP, rating: 8.7, genres: ['Action', 'Sci-Fi']});
  assert.deepEqual(watchlist.decode(fake.payload(`users/${UID}/sections/watchlist`) ?? '')?.entries['movie:8462']?.snapshot, entries['movie:8462']?.snapshot);
  assert.equal(remoteMeta(fake)?.v1Import?.version, V1_IMPORT_VERSION);
  assert.ok(V1_IMPORT_VERSION > 2);
  const full = () => fake.requests.filter((request) => request.path === `users/${UID}` && request.query === '').length;
  assert.equal(full(), 1);
  await phone.engine.trigger('manual');
  assert.equal(full(), 1);
});
