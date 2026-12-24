import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {initializeApp, deleteApp} from 'firebase/app';
import type {FirebaseApp} from 'firebase/app';
import {
    getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc,
    deleteDoc, getDoc, terminate, setLogLevel, collection, getDocs,
} from 'firebase/firestore';
import type {Firestore, FirestoreError} from 'firebase/firestore';

type Precondition = {updateTime: string} | {exists: boolean};

interface RestError {
    error: {status: string};
}

interface RestDocument {
    name: string;
    updateTime: string;
    fields: Record<string, unknown>;
}

test('Firestore rules allow owner deletion while preserving access and payload restrictions', async (t) => {
    const endpoint = process.env.FIRESTORE_EMULATOR_HOST;
    assert.ok(endpoint, 'FIRESTORE_EMULATOR_HOST must point to a local emulator');
    const address = new URL(`http://${endpoint}`);
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname), 'Use only a local emulator');
    setLogLevel('silent');
    const apps: FirebaseApp[] = [];
    const clients: Firestore[] = [];
    function client(uid: string | null): Firestore {
        const app = initializeApp({projectId: 'demo-yify-rules'}, `rules-${uid ?? 'anonymous'}-${Date.now()}`);
        const db = getFirestore(app);
        connectFirestoreEmulator(db, address.hostname, Number(address.port), uid ? {mockUserToken: {sub: uid}} : undefined);
        apps.push(app);
        clients.push(db);
        return db;
    }
    t.after(async () => {
        await Promise.all(clients.map(terminate));
        await Promise.all(apps.map(deleteApp));
    });
    const owner = client('owner');
    const other = client('other');
    const anonymous = client(null);
    const ownDoc = doc(owner, 'users/owner');
    const denied = (error: FirestoreError): boolean => error.code === 'permission-denied';

    const journalDoc = doc(owner, 'journals/owner');
    await setDoc(journalDoc, {payload: '{"version":1,"entries":{},"clearedAt":0}', updatedAt: 1, deleting: false});
    assert.equal((await getDoc(journalDoc)).data()!.updatedAt, 1);
    await updateDoc(journalDoc, {payload: 'x'.repeat(400000), updatedAt: 2});
    await assert.rejects(updateDoc(journalDoc, {payload: 'x'.repeat(400001)}), denied);
    await assert.rejects(updateDoc(journalDoc, {payload: '界'.repeat(133334)}), denied);
    await assert.rejects(updateDoc(journalDoc, {payload: {note: 'private'}}), denied);
    await assert.rejects(updateDoc(journalDoc, {updatedAt: 'invalid'}), denied);
    await assert.rejects(updateDoc(journalDoc, {unexpected: true}), denied);
    for (const client of [other, anonymous]) {
        await assert.rejects(getDoc(doc(client, 'journals/owner')), denied);
        await assert.rejects(setDoc(doc(client, 'journals/owner'), {payload: '{}', updatedAt: 1, deleting: false}), denied);
        await assert.rejects(deleteDoc(doc(client, 'journals/owner')), denied);
    }
    await assert.rejects(updateDoc(journalDoc, {deleting: true}), denied);

    await setDoc(ownDoc, {watchlist: '[]', watchlistUpdatedAt: 1});
    await updateDoc(ownDoc, {watchlistUpdatedAt: 2});
    await updateDoc(ownDoc, {library: '{}', libraryUpdatedAt: 3});
    await updateDoc(ownDoc, {watchlist: '[1]'});
    await updateDoc(ownDoc, {availabilityAlerts: '{"version":1,"devices":[]}'});
    await updateDoc(ownDoc, {availabilityAlerts: 'x'.repeat(16000)});
    await updateDoc(ownDoc, {availabilityAlerts: '{"version":1,"devices":[]}'});
    await assert.rejects(updateDoc(ownDoc, {availabilityAlerts: 'x'.repeat(16001)}), denied);
    await assert.rejects(updateDoc(ownDoc, {availabilityAlerts: {devices: []}}), denied);
    await assert.rejects(updateDoc(doc(other, 'users/owner'), {availabilityAlerts: '{}'}), denied);
    await assert.rejects(updateDoc(doc(anonymous, 'users/owner'), {availabilityAlerts: '{}'}), denied);
    await assert.rejects(getDoc(doc(other, 'users/owner')), denied);
    await assert.rejects(getDoc(doc(anonymous, 'users/owner')), denied);
    await assert.rejects(setDoc(doc(owner, 'availabilityAlertState/owner'), {sent: true}), denied);
    await assert.rejects(getDoc(doc(owner, 'availabilityAlertState/owner')), denied);
    for (const client of [owner, other, anonymous]) {
        await assert.rejects(getDoc(doc(client, 'availabilityAlertState/_cache')), denied);
        await assert.rejects(setDoc(doc(client, 'availabilityAlertState/_cache'), {payload: '{}'}), denied);
        await assert.rejects(deleteDoc(doc(client, 'availabilityAlertState/owner')), denied);
    }
    assert.equal((await getDoc(ownDoc)).data()!.library, '{}');
    await assert.rejects(updateDoc(ownDoc, {library: 'x'.repeat(300001)}), denied);
    await assert.rejects(updateDoc(ownDoc, {libraryUpdatedAt: 'invalid'}), denied);
    await assert.rejects(updateDoc(doc(other, 'users/owner'), {library: '{}'}), denied);
    await assert.rejects(deleteDoc(doc(other, 'users/owner')), denied);
    await assert.rejects(deleteDoc(doc(anonymous, 'users/owner')), denied);
    await assert.rejects(updateDoc(ownDoc, {watchlistUpdatedAt: 'invalid'}), denied);
    await assert.rejects(setDoc(ownDoc, {unexpectedField: true}), denied);
    await assert.rejects(setDoc(doc(owner, 'other/owner'), {watchlist: '[]'}), denied);
    assert.equal((await getDoc(ownDoc)).data()!.watchlistUpdatedAt, 2);
    const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = `${encode({alg: 'none', typ: 'JWT'})}.${encode({sub: 'owner', user_id: 'owner',
        aud: 'demo-yify-rules', iss: 'https://securetoken.google.com/demo-yify-rules', iat: 0, exp: 4102444800,
        firebase: {sign_in_provider: 'custom', identities: {}}})}.`;
    const restUrl = `http://${endpoint}/v1/projects/demo-yify-rules/databases/(default)/documents/users/owner`;
    const headers = {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'};
    const initialRead = await fetch(restUrl, {headers});
    assert.equal(initialRead.ok, true);
    const {updateTime}: {updateTime: string} = await initialRead.json();
    const commitUrl = `http://${endpoint}/v1/projects/demo-yify-rules/databases/(default)/documents:commit`;
    const commit = (payload: string, currentDocument: Precondition): Promise<Response> => fetch(commitUrl, {method: 'POST', headers,
        body: JSON.stringify({writes: [{update: {name: 'projects/demo-yify-rules/databases/(default)/documents/users/owner',
            fields: {library: {stringValue: payload}}}, updateMask: {fieldPaths: ['library']}, currentDocument}]})});
    const updated = await commit('{"watched":{"1":true}}', {updateTime});
    assert.equal(updated.ok, true, await updated.text());
    const stale = await commit('{"watched":{"2":true}}', {updateTime});
    assert.equal(stale.ok, false);
    assert.equal((await stale.json() as RestError).error.status, 'FAILED_PRECONDITION');
    assert.equal((await getDoc(ownDoc)).data()!.library, '{"watched":{"1":true}}');
    const enrollmentVersion = (await (await fetch(restUrl, {headers})).json() as {updateTime: string}).updateTime;
    const enrollment = JSON.stringify({version: 1, devices: [{id: '01234567-89ab-cdef', kind: 'expo',
        token: 'ExponentPushToken[fakerules012345]', country: 'IN', timeZone: 'Asia/Kolkata', updatedAt: 1}]});
    const enroll = (currentDocument: Precondition): Promise<Response> => fetch(commitUrl, {method: 'POST', headers,
        body: JSON.stringify({writes: [{update: {name: 'projects/demo-yify-rules/databases/(default)/documents/users/owner',
            fields: {availabilityAlerts: {stringValue: enrollment}}},
            updateMask: {fieldPaths: ['availabilityAlerts']}, currentDocument}]})});
    assert.equal((await enroll({updateTime: enrollmentVersion})).ok, true);
    assert.equal((await getDoc(ownDoc)).data()!.library, '{"watched":{"1":true}}');
    assert.equal((await getDoc(ownDoc)).data()!.watchlist, '[1]');
    assert.equal((await enroll({updateTime: enrollmentVersion})).ok, false);
    await deleteDoc(ownDoc);
    assert.equal((await getDoc(ownDoc)).exists(), false);
    assert.equal((await commit('{}', {exists: false})).ok, true);
    assert.equal((await commit('{"unexpected":true}', {exists: false})).ok, false);
    assert.equal((await getDoc(ownDoc)).data()!.library, '{}');
    await updateDoc(journalDoc, {payload: '{"version":1,"clearedAt":0,"entries":{}}', deleting: true});
    await assert.rejects(updateDoc(journalDoc, {payload: 'old private notes', deleting: false}), denied);
    await assert.rejects(setDoc(journalDoc, {payload: '{}', updatedAt: 3, deleting: false}), denied);
    await assert.rejects(deleteDoc(journalDoc), denied);
    assert.equal((await getDoc(journalDoc)).data()!.payload, '{"version":1,"clearedAt":0,"entries":{}}');
    await assert.rejects(getDoc(ownDoc), denied);
    await assert.rejects(updateDoc(ownDoc, {watchlist: '[1]'}), denied);
    assert.equal((await enroll({exists: false})).ok, false);
    await deleteDoc(ownDoc);
    await assert.rejects(setDoc(ownDoc, {watchlist: '[1]'}), denied);
    const blockedRestore = await commit('{"watched":{"1":true}}', {exists: false});
    assert.equal(blockedRestore.status, 403);
    assert.equal((await enroll({exists: false})).status, 403);
    await deleteDoc(ownDoc);
});

const SECTION_BUDGETS = {watchlist: 400000, diary: 800000, lists: 300000, recent: 150000, preferences: 8000, meta: 4000};
const EMPTY_JOURNAL = '{"version":1,"clearedAt":0,"entries":{}}';

function emulatorAddress(): {endpoint: string; address: URL} {
    const endpoint = process.env.FIRESTORE_EMULATOR_HOST;
    assert.ok(endpoint, 'FIRESTORE_EMULATOR_HOST must point to a local emulator');
    const address = new URL(`http://${endpoint}`);
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname), 'Use only a local emulator');
    return {endpoint, address};
}

function sectionClients(t: TestContext): (uid: string | null) => Firestore {
    const {address} = emulatorAddress();
    setLogLevel('silent');
    const apps: FirebaseApp[] = [];
    const clients: Firestore[] = [];
    t.after(async () => {
        await Promise.all(clients.map(terminate));
        await Promise.all(apps.map(deleteApp));
    });
    return (uid: string | null) => {
        const app = initializeApp({projectId: 'demo-yify-rules'}, `sections-${uid ?? 'anonymous'}-${Date.now()}-${apps.length}`);
        const db = getFirestore(app);
        connectFirestoreEmulator(db, address.hostname, Number(address.port), uid ? {mockUserToken: {sub: uid}} : undefined);
        apps.push(app);
        clients.push(db);
        return db;
    };
}

function restToken(uid: string): string {
    const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${encode({alg: 'none', typ: 'JWT'})}.${encode({sub: uid, user_id: uid, aud: 'demo-yify-rules',
        iss: 'https://securetoken.google.com/demo-yify-rules', iat: 0, exp: 4102444800,
        firebase: {sign_in_provider: 'custom', identities: {}}})}.`;
}

const isDenied = (error: FirestoreError): boolean => error.code === 'permission-denied';

test('A6.3 1: the owner can create, update, read, list and delete every section with a valid payload', async (t) => {
    const client = sectionClients(t);
    const owner = client('section-owner');
    for (const [section, budget] of Object.entries(SECTION_BUDGETS)) {
        const ref = doc(owner, `users/section-owner/sections/${section}`);
        await setDoc(ref, {payload: '{"v":1}', schema: 1});
        await setDoc(ref, {payload: 'x'.repeat(budget), schema: 1});
        assert.equal((await getDoc(ref)).data()!.payload.length, budget);
    }
    const listed = await getDocs(collection(owner, 'users/section-owner/sections'));
    assert.deepEqual(listed.docs.map((item) => item.id).sort(), Object.keys(SECTION_BUDGETS).sort());
    const {endpoint} = emulatorAddress();
    const base = `http://${endpoint}/v1/projects/demo-yify-rules/databases/(default)/documents`;
    const headers = {Authorization: `Bearer ${restToken('section-owner')}`, 'Content-Type': 'application/json'};
    const masked = await fetch(`${base}/users/section-owner/sections?pageSize=10&mask.fieldPaths=schema`, {headers});
    assert.equal(masked.status, 200);
    const body: {documents: RestDocument[]} = await masked.json();
    assert.equal(body.documents.length, 6);
    assert.deepEqual(Object.keys(body.documents[0].fields), ['schema']);
    const diary = body.documents.find((item) => item.name.endsWith('/sections/diary'));
    const commit = (currentDocument: Precondition): Promise<Response> => fetch(`${base}:commit`, {method: 'POST', headers, body: JSON.stringify({writes: [{
        update: {name: 'projects/demo-yify-rules/databases/(default)/documents/users/section-owner/sections/diary',
            fields: {payload: {stringValue: '{"clearedAt":0,"entries":{},"v":1}'}, schema: {integerValue: '1'}}},
        currentDocument,
    }]})});
    const fresh = await commit({updateTime: diary!.updateTime});
    assert.equal(fresh.status, 200, await fresh.text());
    const stale = await commit({updateTime: diary!.updateTime});
    assert.equal((await stale.json() as RestError).error.status, 'FAILED_PRECONDITION');
    for (const section of Object.keys(SECTION_BUDGETS)) await deleteDoc(doc(owner, `users/section-owner/sections/${section}`));
    assert.equal((await getDocs(collection(owner, 'users/section-owner/sections'))).size, 0);
});

test('A6.3 2: another uid is denied every section operation', async (t) => {
    const client = sectionClients(t);
    const owner = client('private-owner');
    await setDoc(doc(owner, 'users/private-owner/sections/watchlist'), {payload: '{}', schema: 1});
    for (const stranger of [client('stranger'), client(null)]) {
        const ref = doc(stranger, 'users/private-owner/sections/watchlist');
        await assert.rejects(getDoc(ref), isDenied);
        await assert.rejects(getDocs(collection(stranger, 'users/private-owner/sections')), isDenied);
        await assert.rejects(setDoc(doc(stranger, 'users/private-owner/sections/diary'), {payload: '{}', schema: 1}), isDenied);
        await assert.rejects(updateDoc(ref, {payload: '{"v":1}'}), isDenied);
        await assert.rejects(deleteDoc(ref), isDenied);
    }
    assert.equal((await getDoc(doc(owner, 'users/private-owner/sections/watchlist'))).data()!.payload, '{}');
});

test('A6.3 3: unknown sections, extra fields, other schemas, non-string payloads and over-budget payloads are denied', async (t) => {
    const client = sectionClients(t);
    const owner = client('strict-owner');
    const ref = (section: string) => doc(owner, `users/strict-owner/sections/${section}`);
    await assert.rejects(setDoc(ref('history'), {payload: '{}', schema: 1}), isDenied);
    await assert.rejects(setDoc(ref('watchlist'), {payload: '{}', schema: 1, extra: true}), isDenied);
    await assert.rejects(setDoc(ref('watchlist'), {payload: '{}'}), isDenied);
    await assert.rejects(setDoc(ref('watchlist'), {payload: '{}', schema: 2}), isDenied);
    await assert.rejects(setDoc(ref('watchlist'), {payload: '{}', schema: '1'}), isDenied);
    await assert.rejects(setDoc(ref('watchlist'), {payload: {entries: {}}, schema: 1}), isDenied);
    await assert.rejects(setDoc(ref('watchlist'), {payload: 42, schema: 1}), isDenied);
    for (const [section, budget] of Object.entries(SECTION_BUDGETS)) {
        await assert.rejects(setDoc(ref(section), {payload: 'x'.repeat(budget + 1), schema: 1}), isDenied, section);
        await setDoc(ref(section), {payload: 'x'.repeat(budget), schema: 1});
        await assert.rejects(updateDoc(ref(section), {payload: 'x'.repeat(budget + 1)}), isDenied, section);
    }
    await assert.rejects(setDoc(ref('meta'), {payload: '界'.repeat(1334), schema: 1}), isDenied);
    await setDoc(ref('meta'), {payload: '界'.repeat(1333), schema: 1});
});

test('A6.3 4: with the deletion barrier set, section reads and writes are denied and deletes are allowed', async (t) => {
    const client = sectionClients(t);
    const owner = client('leaving-owner');
    const ref = doc(owner, 'users/leaving-owner/sections/diary');
    await setDoc(ref, {payload: '{}', schema: 1});
    await setDoc(doc(owner, 'users/leaving-owner/sections/lists'), {payload: '{}', schema: 1});
    await setDoc(doc(owner, 'journals/leaving-owner'), {payload: EMPTY_JOURNAL, updatedAt: 1, deleting: true});
    await assert.rejects(getDoc(ref), isDenied);
    await assert.rejects(getDocs(collection(owner, 'users/leaving-owner/sections')), isDenied);
    await assert.rejects(updateDoc(ref, {payload: '{"v":1}'}), isDenied);
    await assert.rejects(setDoc(doc(owner, 'users/leaving-owner/sections/recent'), {payload: '{}', schema: 1}), isDenied);
    await deleteDoc(ref);
    await deleteDoc(doc(owner, 'users/leaving-owner/sections/lists'));
    await deleteDoc(doc(owner, 'users/leaving-owner/sections/recent'));
    await assert.rejects(setDoc(ref, {payload: '{}', schema: 1}), isDenied);
});

test('A6.3 5: a v1 write to users/{uid} still succeeds when section documents exist', async (t) => {
    const client = sectionClients(t);
    const owner = client('mixed-owner');
    await setDoc(doc(owner, 'users/mixed-owner/sections/watchlist'), {payload: '{"entries":{},"removed":{},"v":1}', schema: 1});
    await setDoc(doc(owner, 'users/mixed-owner/sections/meta'), {payload: '{"v":1}', schema: 1});
    const v1 = doc(owner, 'users/mixed-owner');
    await setDoc(v1, {watchlist: '{"version":2,"items":[],"marks":{}}', watchlistUpdatedAt: 1});
    await updateDoc(v1, {library: '{}', libraryUpdatedAt: 2, preferences: '{}', preferencesUpdatedAt: 3});
    const data = (await getDoc(v1)).data();
    assert.deepEqual(Object.keys(data!).sort(), ['library', 'libraryUpdatedAt', 'preferences', 'preferencesUpdatedAt', 'watchlist', 'watchlistUpdatedAt']);
    assert.equal((await getDoc(doc(owner, 'users/mixed-owner/sections/watchlist'))).data()!.schema, 1);
    await assert.rejects(updateDoc(v1, {sections: 'x'}), isDenied);
});
