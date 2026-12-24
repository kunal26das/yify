import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createFirestoreRest, EMPTY_JOURNAL_PAYLOAD} from '@/core/platform/firestore/rest';
import {deleteRemoteData} from './deletion';
import {createFakeFirestore} from './testing/fakes';

const UID = 'leaving';
const NOW = Date.UTC(2026, 11, 1, 12);

function setup(token: (force: boolean) => Promise<string | null> = () => Promise.resolve('token-1')) {
  const fake = createFakeFirestore(NOW);
  const rest = createFirestoreRest({projectId: 'demo-yify', fetch: fake.fetch, baseUrl: 'https://firestore.test'});
  return {fake, run: () => deleteRemoteData({rest, getToken: token, now: () => NOW}, UID)};
}

test('deletion writes the barrier from a fresh read, then deletes every section and the v1 document', async () => {
  const {fake, run} = setup();
  const journalTime = fake.put(`journals/${UID}`, {payload: {stringValue: '{"version":1,"clearedAt":0,"entries":{"a":1}}'}, updatedAt: {integerValue: '1'}, deleting: {booleanValue: false}});
  fake.put(`users/${UID}`, {watchlist: {stringValue: '{}'}});
  for (const section of ['watchlist', 'diary', 'meta']) fake.put(`users/${UID}/sections/${section}`, {payload: {stringValue: '{}'}, schema: {integerValue: '1'}});
  assert.equal(await run(), 'ok');
  const barrier = fake.documents.get(`journals/${UID}`);
  assert.deepEqual(barrier?.fields, {payload: {stringValue: EMPTY_JOURNAL_PAYLOAD}, updatedAt: {integerValue: String(NOW)}, deleting: {booleanValue: true}});
  const commit = fake.requests.find((request) => request.path === ':commit');
  assert.deepEqual((commit?.body as {writes: {currentDocument: unknown}[]}).writes[0].currentDocument, {updateTime: journalTime});
  assert.deepEqual([...fake.documents.keys()], [`journals/${UID}`]);
  const deletes = fake.requests.filter((request) => request.method === 'DELETE').map((request) => request.path);
  assert.deepEqual(deletes, ['watchlist', 'diary', 'lists', 'recent', 'preferences', 'meta'].map((section) => `users/${UID}/sections/${section}`).concat(`users/${UID}`));
});

test('an existing barrier is kept, a missing journal is created and conflicts retry up to three times', async () => {
  const existing = setup();
  existing.fake.put(`journals/${UID}`, {payload: {stringValue: EMPTY_JOURNAL_PAYLOAD}, updatedAt: {integerValue: '5'}, deleting: {booleanValue: true}});
  assert.equal(await existing.run(), 'ok');
  assert.equal(existing.fake.requests.some((request) => request.path === ':commit'), false);
  const missing = setup();
  assert.equal(await missing.run(), 'ok');
  const commit = missing.fake.requests.find((request) => request.path === ':commit');
  assert.deepEqual((commit?.body as {writes: {currentDocument: unknown}[]}).writes[0].currentDocument, {exists: false});
  const racing = setup();
  racing.fake.intercept(({path}) => (path === ':commit' ? {status: 409, body: {error: {status: 'ABORTED'}}} : null), 2);
  assert.equal(await racing.run(), 'ok');
  assert.equal(racing.fake.requests.filter((request) => request.path === ':commit').length, 3);
  const losing = setup();
  losing.fake.intercept(({path}) => (path === ':commit' ? {status: 412, body: {}} : null), 3);
  assert.equal(await losing.run(), 'failed');
  assert.equal(losing.fake.requests.some((request) => request.method === 'DELETE'), false);
});

test('a stale token is refreshed once and a failed delete reports failure', async () => {
  const forced: boolean[] = [];
  const refreshed = setup((force) => {
    forced.push(force);
    return Promise.resolve(force ? 'token-1' : 'stale');
  });
  assert.equal(await refreshed.run(), 'ok');
  assert.deepEqual(forced, [false, true]);
  const broken = setup();
  broken.fake.intercept(({method}) => (method === 'DELETE' ? {status: 503, body: {}} : null));
  assert.equal(await broken.run(), 'failed');
  const signedOut = setup(() => Promise.resolve(null));
  assert.equal(await signedOut.run(), 'failed');
});
