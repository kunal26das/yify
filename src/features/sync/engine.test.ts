import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AuthTokenError} from '@/core/domain/account';
import type {DiaryEntry, DiaryState, WatchlistState} from '@/core/domain/library';
import {utf8Bytes} from '@/core/domain/sync/canonical';
import * as diary from '@/core/domain/sync/diary';
import * as lists from '@/core/domain/sync/lists';
import * as recent from '@/core/domain/sync/recent';
import * as watchlist from '@/core/domain/sync/watchlist';
import type {SyncStatus} from '@/core/domain/sync/types';
import {sectionResponseCap} from '@/core/platform/firestore/rest';
import {CODECS, KEYS} from '@/core/storage/keys';
import {readValue, writeValue} from '@/core/storage/json';
import {RETRY_MAX_ATTEMPTS, retryDelay} from './engine';
import type {FakeFirestore} from './testing/fakes';
import {createFakeFirestore, memoryKv} from './testing/fakes';
import type {Device} from './testing/harness';
import {device, START} from './testing/harness';

const DAY = 24 * 60 * 60 * 1000;
const UID = 'user-a';

const snapshot = (title: string) => ({title, year: 2020, posterPath: null, slug: ''});

function addWatch(target: Device, key: `movie:${number}` | `tv:${number}`, at = target.timers.now()): void {
  target.watchlist.set((state) => watchlist.merge(state, {entries: {[key]: {addedAt: at, snapshot: snapshot(key)}}, removed: {}}));
}

async function settle(target: Device, ms = 0): Promise<void> {
  await target.timers.advance(ms);
  await target.engine.whenIdle();
}

async function signIn(target: Device, uid = UID): Promise<void> {
  target.engine.setUid(uid);
  await settle(target);
}

function record(target: Device, uid = UID) {
  return readValue(target.kv, KEYS.syncState(uid), CODECS.syncState);
}

function requestsSince(fake: FakeFirestore, from: number) {
  return fake.requests.slice(from).map((request) => `${request.method} ${request.path}${request.query}`);
}

test('the first run pushes each pending section once and records its revision', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  addWatch(phone, 'movie:603');
  await signIn(phone);
  const sections = record(phone)?.sections;
  assert.equal(sections?.watchlist.syncedRev, 1);
  assert.ok(sections?.watchlist.remoteUpdateTime);
  assert.equal(sections?.diary.syncedRev, 0);
  assert.equal(fake.requests.filter((request) => request.path === ':commit').length, 1);
  assert.deepEqual(Object.keys(watchlist.decode(fake.payload(`users/${UID}/sections/watchlist`) ?? '')?.entries ?? {}), ['movie:603']);
  const status = phone.engine.status();
  assert.equal(status.state, 'idle');
  assert.deepEqual(status, {state: 'idle', lastSyncedAt: START, pending: false});
});

test('a second device pulls changed sections only and applies them without a new revision', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  addWatch(phone, 'movie:603');
  await signIn(phone);
  const browser = device(fake);
  await signIn(browser);
  assert.deepEqual(Object.keys(browser.watchlist.state().entries), ['movie:603']);
  assert.equal(browser.watchlist.read().rev, 0);
  assert.equal(record(browser)?.sections.watchlist.syncedRev, 0);
  const before = fake.requests.length;
  await browser.engine.trigger('manual');
  assert.deepEqual(requestsSince(fake, before), [`GET users/${UID}/sections?pageSize=10&mask.fieldPaths=schema`]);
});

test('a 409 precondition failure re-reads the section, merges and retries', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  const browser = device(fake);
  await signIn(phone);
  await signIn(browser);
  addWatch(browser, 'tv:1399');
  await browser.engine.trigger('manual');
  addWatch(phone, 'movie:603');
  let conflicts = 0;
  fake.intercept(({path, method}) => {
    if (method !== 'GET' || !path.endsWith('/sections')) return null;
    conflicts += 1;
    return {status: 200, body: {}};
  });
  await phone.engine.trigger('manual');
  assert.equal(conflicts, 1);
  const statuses = fake.requests.filter((request) => request.path === ':commit').map((request) => request.status);
  assert.deepEqual(statuses, [200, 409, 200]);
  const remote = watchlist.decode(fake.payload(`users/${UID}/sections/watchlist`) ?? '');
  assert.deepEqual(Object.keys(remote?.entries ?? {}).sort(), ['movie:603', 'tv:1399']);
  assert.deepEqual(Object.keys(phone.watchlist.state().entries).sort(), ['movie:603', 'tv:1399']);
  assert.equal(phone.engine.status().state, 'idle');
});

test('a 401 refreshes the token once and retries; a second 401 means sign in again', async () => {
  const fake = createFakeFirestore(START);
  fake.validTokens.clear();
  fake.validTokens.add('fresh');
  const phone = device(fake, {token: (force) => Promise.resolve(force ? 'fresh' : 'stale')});
  addWatch(phone, 'movie:1');
  await signIn(phone);
  assert.deepEqual(phone.tokens, [false, true]);
  assert.equal(phone.engine.status().state, 'idle');
  assert.ok(fake.payload(`users/${UID}/sections/watchlist`));
  const denied = createFakeFirestore(START);
  denied.validTokens.clear();
  const tablet = device(denied, {token: () => Promise.resolve('revoked')});
  await signIn(tablet);
  assert.deepEqual(tablet.tokens, [false, true]);
  const status = tablet.engine.status();
  assert.equal(status.state === 'error' && status.failure, 'denied');
  const nullToken = device(createFakeFirestore(START), {token: () => Promise.resolve(null)});
  await signIn(nullToken);
  const nullStatus = nullToken.engine.status();
  assert.equal(nullStatus.state === 'error' && nullStatus.failure, 'denied');
});

test('a 403 checks the deletion barrier: deleting gives deleted, otherwise denied', async () => {
  const fake = createFakeFirestore(START);
  fake.put(`journals/${UID}`, {payload: {stringValue: '{"version":1,"clearedAt":0,"entries":{}}'}, updatedAt: {integerValue: '1'}, deleting: {booleanValue: true}});
  const phone = device(fake);
  addWatch(phone, 'movie:1');
  await signIn(phone);
  assert.deepEqual(phone.engine.status(), {state: 'deleted'});
  assert.equal(record(phone)?.deleted, true);
  assert.ok(fake.requests.some((request) => request.path === `journals/${UID}` && request.query === '?mask.fieldPaths=deleting'));
  const count = fake.requests.length;
  await phone.engine.trigger('manual');
  assert.equal(fake.requests.length, count);
  const other = createFakeFirestore(START);
  other.intercept(({path}) => (path.endsWith('/sections') ? {status: 403, body: {error: {status: 'PERMISSION_DENIED'}}} : null));
  const tablet = device(other);
  await signIn(tablet);
  const status = tablet.engine.status();
  assert.equal(status.state === 'error' && status.failure, 'denied');
});

test('an oversized section is isolated and the others still sync', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  const entries: WatchlistState['entries'] = {};
  for (let index = 1; index <= 1400; index += 1) entries[`movie:${index}`] = {addedAt: START - index, snapshot: snapshot('x'.repeat(290))};
  phone.watchlist.set(() => ({entries, removed: {}}));
  phone.recent.set((state) => recent.record(state, 'movie:9', snapshot('Nine'), START));
  await signIn(phone);
  assert.ok(utf8Bytes(watchlist.encode(phone.watchlist.state())) > watchlist.WATCHLIST_BUDGET_BYTES);
  const status: SyncStatus = phone.engine.status();
  assert.deepEqual(status, {state: 'error', failure: 'oversized', sections: ['watchlist'], lastSyncedAt: START, pending: true});
  assert.equal(fake.payload(`users/${UID}/sections/watchlist`), null);
  assert.ok(fake.payload(`users/${UID}/sections/recent`));
  assert.equal(record(phone)?.sections.recent.syncedRev, 1);
});

test('a remote section above the response cap is isolated as oversized', async () => {
  const fake = createFakeFirestore(START);
  fake.put(`users/${UID}/sections/lists`, {payload: {stringValue: '"'.repeat(lists.LISTS_BUDGET_BYTES + 40_000)}, schema: {integerValue: '1'}});
  fake.put(`users/${UID}/sections/recent`, {payload: {stringValue: recent.encode(recent.record(recent.empty(), 'movie:2', snapshot('Two'), START))}, schema: {integerValue: '1'}});
  const phone = device(fake);
  await signIn(phone);
  const status = phone.engine.status();
  assert.equal(status.state === 'error' && status.failure, 'oversized');
  assert.deepEqual(status.state === 'error' && status.sections, ['lists']);
  assert.deepEqual(Object.keys(phone.recent.state().entries), ['movie:2']);
});

test('a device clock one day ahead is clamped to server time on push and on read', async () => {
  const fake = createFakeFirestore(START);
  const ahead = device(fake, {clockOffset: DAY});
  addWatch(ahead, 'movie:7');
  assert.equal(ahead.watchlist.state().entries['movie:7']?.addedAt, START + DAY);
  await signIn(ahead);
  const local = ahead.watchlist.state().entries['movie:7']?.addedAt ?? 0;
  assert.ok(local < START + 1000, `local stamp ${local} was clamped to the commit time`);
  assert.equal(record(ahead)?.sections.watchlist.syncedRev, ahead.watchlist.read().rev);
  const forged = createFakeFirestore(START);
  forged.put(`users/${UID}/sections/watchlist`, {payload: {stringValue: watchlist.encode({entries: {'movie:8': {addedAt: START + DAY, snapshot: snapshot('Eight')}}, removed: {}})}, schema: {integerValue: '1'}});
  const reader = device(forged);
  await signIn(reader);
  const read = reader.watchlist.state().entries['movie:8']?.addedAt ?? 0;
  assert.ok(read <= START + 1000, `remote stamp ${read} was clamped to updateTime`);
});

function quoteHeavyDiary(): DiaryState {
  const entries: Record<string, DiaryEntry> = {};
  const note = '"\\'.repeat(500);
  let state: DiaryState = {entries, clearedAt: 0};
  for (let index = 0; ; index += 1) {
    const id = `d_${index}`;
    const entry: DiaryEntry = {id, key: `movie:${index + 1}`, snapshot: snapshot(`"Quoted" \\ title ${index}`), watchedOn: '2026-11-01', rating: 7, note, rewatch: false, createdAt: START - index, updatedAt: START - index, deletedAt: 0};
    const next: DiaryState = {entries: {...state.entries, [id]: entry}, clearedAt: 0};
    if (utf8Bytes(diary.encode(next)) > diary.DIARY_BUDGET_BYTES) break;
    state = next;
  }
  return state;
}

test('a quote-heavy diary at its full budget survives REST encoding and the per-section cap', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  const full = quoteHeavyDiary();
  const bytes = utf8Bytes(diary.encode(full));
  assert.ok(bytes > diary.DIARY_BUDGET_BYTES - 2000 && bytes <= diary.DIARY_BUDGET_BYTES, `diary is ${bytes} bytes`);
  phone.diary.set(() => full);
  await signIn(phone);
  assert.equal(phone.engine.status().state, 'idle');
  const browser = device(fake);
  await signIn(browser);
  const read = fake.requests.find((request) => request.method === 'GET' && request.path === `users/${UID}/sections/diary`);
  assert.ok(read !== undefined);
  assert.ok(read.responseLength > bytes * 1.5, `response ${read.responseLength} characters escapes every quote`);
  assert.ok(read.responseLength <= sectionResponseCap(diary.DIARY_BUDGET_BYTES));
  assert.equal(diary.encode(browser.diary.state()), diary.encode(full));
  assert.equal(browser.engine.status().state, 'idle');
});

test('a failing import records importPending with backoff and never blocks the sections', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake, {importV1: () => Promise.reject(new Error('users read failed'))});
  addWatch(phone, 'movie:3');
  await signIn(phone);
  assert.equal(phone.imports.length, 1);
  assert.deepEqual(record(phone)?.importPending, {attempts: 1, nextAttemptAt: START + 60 * 60 * 1000});
  assert.ok(fake.payload(`users/${UID}/sections/watchlist`));
  assert.equal(phone.engine.status().state, 'idle');
  await phone.engine.trigger('manual');
  assert.equal(phone.imports.length, 1);
  await settle(phone, 60 * 60 * 1000);
  await phone.engine.trigger('manual');
  assert.equal(phone.imports.length, 2);
  assert.deepEqual(record(phone)?.importPending, {attempts: 2, nextAttemptAt: START + 7 * 60 * 60 * 1000});
});

test('the engine never polls: no timers remain after a successful run and no request happens without a trigger', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  addWatch(phone, 'movie:4');
  await signIn(phone);
  assert.deepEqual(phone.timers.pending(), []);
  const count = fake.requests.length;
  await settle(phone, 6 * 60 * 60 * 1000);
  assert.equal(fake.requests.length, count);
});

test('local edits run after a 2 s debounce and the engine ignores its own applies', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  const browser = device(fake);
  await signIn(phone);
  await signIn(browser);
  addWatch(browser, 'movie:10');
  await browser.engine.trigger('manual');
  await phone.engine.trigger('manual');
  assert.deepEqual(phone.timers.pending(), []);
  assert.deepEqual(Object.keys(phone.watchlist.state().entries), ['movie:10']);
  addWatch(phone, 'movie:11');
  assert.deepEqual(phone.timers.pending(), [2000]);
  assert.deepEqual(phone.engine.status(), {state: 'idle', lastSyncedAt: START, pending: true});
  const count = fake.requests.length;
  await settle(phone, 1999);
  assert.equal(fake.requests.length, count);
  await settle(phone, 1);
  assert.ok(fake.requests.length > count);
  assert.equal(record(phone)?.sections.watchlist.syncedRev, phone.watchlist.read().rev);
});

test('5xx failures retry at 2 s × 2^n with jitter, capped at 60 s, at most six times per trigger', async () => {
  const fake = createFakeFirestore(START);
  fake.intercept(() => ({status: 503, body: {error: {status: 'UNAVAILABLE'}}}), 100);
  const phone = device(fake);
  addWatch(phone, 'movie:5');
  await signIn(phone);
  const status = phone.engine.status();
  assert.equal(status.state === 'error' && status.failure, 'server');
  const delays: number[] = [];
  for (let attempt = 0; attempt < RETRY_MAX_ATTEMPTS; attempt += 1) {
    const [delay] = phone.timers.pending();
    delays.push(delay);
    await settle(phone, delay);
  }
  assert.deepEqual(delays, [2000, 4000, 8000, 16000, 32000, 60000]);
  assert.deepEqual(phone.timers.pending(), []);
  assert.equal(retryDelay(0, 0), 1000);
  assert.equal(retryDelay(0, 0.999), 2998);
  assert.equal(retryDelay(10, 0), 60000);
});

test('a network failure shows the offline status and runs again when the connection returns', async () => {
  const fake = createFakeFirestore(START);
  let online = false;
  fake.intercept(() => ({status: 0, throws: new TypeError('Network request failed')}), 100);
  const phone = device(fake, {online: () => online});
  addWatch(phone, 'movie:12');
  await signIn(phone);
  const status = phone.engine.status();
  assert.equal(status.state === 'error' && status.failure, 'offline');
  online = true;
  const count = fake.requests.length;
  await phone.engine.trigger('online');
  assert.ok(fake.requests.length > count);
});

test('a newer payload version makes that section read-only while the others sync', async () => {
  const fake = createFakeFirestore(START);
  fake.put(`users/${UID}/sections/lists`, {payload: {stringValue: '{"clearedAt":0,"lists":{},"v":3}'}, schema: {integerValue: '1'}});
  const phone = device(fake);
  phone.lists.set(() => ({lists: {l_1: {id: 'l_1', name: 'Mine', createdAt: START, updatedAt: START, removedAt: 0, items: {}}}, clearedAt: 0}));
  addWatch(phone, 'movie:6');
  await signIn(phone);
  const status = phone.engine.status();
  assert.equal(status.state === 'error' && status.failure, 'newer-schema');
  assert.deepEqual(status.state === 'error' && status.sections, ['lists']);
  assert.equal(fake.payload(`users/${UID}/sections/lists`), '{"clearedAt":0,"lists":{},"v":3}');
  assert.ok(fake.payload(`users/${UID}/sections/watchlist`));
});

test('foreground runs only after 60 s and background runs only with pending changes', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  await signIn(phone);
  let count = fake.requests.length;
  await phone.engine.trigger('foreground');
  assert.equal(fake.requests.length, count);
  await settle(phone, 60_001);
  await phone.engine.trigger('foreground');
  assert.ok(fake.requests.length > count);
  count = fake.requests.length;
  await phone.engine.trigger('background');
  assert.equal(fake.requests.length, count);
  addWatch(phone, 'movie:13');
  await phone.engine.trigger('background');
  assert.ok(fake.requests.length > count);
});

test('signing in as another account stashes the pending data, starts empty and merges that account stash', async () => {
  const fake = createFakeFirestore(START);
  const kv = memoryKv();
  writeValue(kv, KEYS.libraryOwner, CODECS.libraryOwner, {uid: 'old', settled: true});
  writeValue(kv, KEYS.stash('user-b'), CODECS.stash, {savedAt: 1, watchlist: {entries: {'movie:77': {addedAt: 5, snapshot: snapshot('Stashed')}}, removed: {}}});
  const phone = device(fake, {kv});
  addWatch(phone, 'movie:1');
  await signIn(phone, 'user-b');
  const stash = readValue(kv, KEYS.stash('old'), CODECS.stash);
  assert.deepEqual(Object.keys(stash?.watchlist?.entries ?? {}), ['movie:1']);
  assert.deepEqual(readValue(kv, KEYS.libraryOwner, CODECS.libraryOwner), {uid: 'user-b', settled: true});
  assert.deepEqual(Object.keys(phone.watchlist.state().entries), ['movie:77']);
  assert.ok(fake.payload('users/user-b/sections/watchlist')?.includes('movie:77'));
  assert.equal(readValue(kv, KEYS.stash('user-b'), CODECS.stash), null);
});

test('guest data merges into the account that signs in and an unsettled owner without a session becomes guest data', async () => {
  const fake = createFakeFirestore(START);
  fake.put('users/user-c/sections/watchlist', {payload: {stringValue: watchlist.encode({entries: {'tv:2': {addedAt: 9, snapshot: snapshot('Remote')}}, removed: {}})}, schema: {integerValue: '1'}});
  const kv = memoryKv();
  writeValue(kv, KEYS.libraryOwner, CODECS.libraryOwner, {uid: 'v1-owner', settled: false});
  const phone = device(fake, {kv});
  addWatch(phone, 'movie:2');
  phone.engine.setUid(null);
  assert.deepEqual(readValue(kv, KEYS.libraryOwner, CODECS.libraryOwner), {uid: null, settled: true});
  await signIn(phone, 'user-c');
  assert.deepEqual(Object.keys(phone.watchlist.state().entries).sort(), ['movie:2', 'tv:2']);
  assert.deepEqual(Object.keys(watchlist.decode(fake.payload('users/user-c/sections/watchlist') ?? '')?.entries ?? {}).sort(), ['movie:2', 'tv:2']);
});

test('sign-out pushes within the deadline, stashes what is still pending and resets the sections', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  await signIn(phone);
  addWatch(phone, 'movie:20');
  await phone.engine.prepareSignOut(UID, 5000);
  assert.ok(fake.payload(`users/${UID}/sections/watchlist`)?.includes('movie:20'));
  assert.equal(readValue(phone.kv, KEYS.stash(UID), CODECS.stash), null);
  assert.deepEqual(phone.watchlist.state(), watchlist.empty());
  assert.deepEqual(readValue(phone.kv, KEYS.libraryOwner, CODECS.libraryOwner), {uid: null, settled: true});
  const offline = createFakeFirestore(START);
  offline.intercept(() => ({status: 0, throws: new TypeError('Network request failed')}), 100);
  const tablet = device(offline);
  await signIn(tablet);
  addWatch(tablet, 'movie:21');
  await tablet.engine.prepareSignOut(UID, 5000);
  assert.deepEqual(Object.keys(readValue(tablet.kv, KEYS.stash(UID), CODECS.stash)?.watchlist?.entries ?? {}), ['movie:21']);
  assert.deepEqual(tablet.watchlist.state(), watchlist.empty());
});

test('pause waits for the in-flight run and resume runs again; clearLocal removes the account records', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  addWatch(phone, 'movie:30');
  phone.engine.setUid(UID);
  await phone.engine.pause();
  const count = fake.requests.length;
  addWatch(phone, 'movie:31');
  await settle(phone, 5000);
  assert.equal(fake.requests.length, count);
  phone.engine.resume();
  await settle(phone);
  assert.ok(fake.payload(`users/${UID}/sections/watchlist`)?.includes('movie:31'));
  phone.engine.clearLocal(UID);
  assert.equal(record(phone), null);
  assert.deepEqual(phone.watchlist.state(), watchlist.empty());
  assert.deepEqual(phone.engine.status(), {state: 'signed-out'});
});

test('an auth token outage reports offline or server rather than denied', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake, {token: () => Promise.reject(new AuthTokenError('network'))});
  await signIn(phone);
  const status = phone.engine.status();
  assert.equal(status.state === 'error' && status.failure, 'offline');
});

const BACKDROP = 'https://images.filmhost.net/assets/images/movies/heat_1995/background.jpg';
const POSTER = 'https://images.filmhost.net/assets/images/movies/heat_1995/medium-cover.jpg';

function commits(fake: FakeFirestore): number {
  return fake.requests.filter((request) => request.path === ':commit').length;
}

function factsWatchlist(facts: boolean, rating = 8.3): WatchlistState {
  const entries: WatchlistState['entries'] = {};
  for (let index = 1; index <= 30; index += 1) {
    const bare = {title: `Heat ${index}`, year: 1995, posterPath: POSTER, slug: `heat-${index}`};
    entries[`movie:${index}`] = {addedAt: START - index * 60_000, snapshot: facts ? {...bare, backdropPath: BACKDROP, rating, genres: ['Crime', 'Drama']} : bare};
  }
  return {entries, removed: {}};
}

test('two devices holding different facts for the same entries converge and then stop writing', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  phone.watchlist.set(() => factsWatchlist(true));
  await signIn(phone);
  const laptop = device(fake);
  const laptopState = factsWatchlist(false);
  laptopState.entries['movie:1'] = {addedAt: START - 60_000, snapshot: {title: 'Heat 1', year: 1995, posterPath: POSTER, slug: 'heat-1', rating: 9.1}};
  laptop.watchlist.set(() => laptopState);
  await signIn(laptop);
  await phone.engine.trigger('manual');
  await laptop.engine.trigger('manual');
  const settled = commits(fake);
  const expected = {title: 'Heat 1', year: 1995, posterPath: POSTER, slug: 'heat-1', backdropPath: BACKDROP, rating: 9.1, genres: ['Crime', 'Drama']};
  assert.deepEqual(phone.watchlist.state().entries['movie:1']?.snapshot, expected);
  assert.deepEqual(laptop.watchlist.state().entries['movie:1']?.snapshot, expected);
  assert.equal(watchlist.encode(phone.watchlist.state()), fake.payload(`users/${UID}/sections/watchlist`));
  assert.equal(watchlist.encode(laptop.watchlist.state()), fake.payload(`users/${UID}/sections/watchlist`));
  assert.equal(laptop.watchlist.state().entries['movie:30']?.snapshot.backdropPath, BACKDROP);
  for (const target of [phone, laptop, phone, laptop]) await target.engine.trigger('manual');
  assert.equal(commits(fake), settled);
  assert.equal(phone.engine.status().state, 'idle');
});

test('a payload from an older client without facts keeps the local facts, which go back up once', async () => {
  const fake = createFakeFirestore(START);
  const phone = device(fake);
  phone.watchlist.set(() => factsWatchlist(true));
  await signIn(phone);
  const pushed = commits(fake);
  const olderClient = factsWatchlist(false);
  olderClient.entries['movie:99'] = {addedAt: START - 30_000, snapshot: {title: 'Ronin', year: 1998, posterPath: null, slug: ''}};
  fake.put(`users/${UID}/sections/watchlist`, {payload: {stringValue: watchlist.encode(olderClient)}, schema: {integerValue: '1'}});
  await phone.engine.trigger('manual');
  const local = phone.watchlist.state();
  assert.ok(local.entries['movie:99']);
  assert.equal(local.entries['movie:5']?.snapshot.backdropPath, BACKDROP);
  assert.equal(commits(fake), pushed + 1);
  const remote = watchlist.decode(fake.payload(`users/${UID}/sections/watchlist`) ?? '');
  assert.deepEqual(remote?.entries['movie:5']?.snapshot.genres, ['Crime', 'Drama']);
  assert.ok(remote?.entries['movie:99']);
  await phone.engine.trigger('manual');
  await phone.engine.trigger('manual');
  assert.equal(commits(fake), pushed + 1);
});
