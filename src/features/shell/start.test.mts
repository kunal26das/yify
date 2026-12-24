import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadTs} from '../../../tests/helpers/loadTs.mts';

function loadStart({confirmed = true, client = true}: {confirmed?: boolean; client?: boolean} = {}) {
  const calls: string[] = [];
  const record = (name: string) => () => {
    calls.push(name);
  };
  const setConnectivity = () => undefined;
  const kv = {keys: () => []};
  const welcome = {confirmed, listeners: new Set<() => void>()};
  const mocks = {
    '@/core/api/gate': {requestGate: {hold: record('holdRequests'), release: record('releaseRequests')}},
    '@/core/platform/network': {subscribeOnline: (listener: unknown) => {
      calls.push(listener === setConnectivity ? 'subscribeOnline(setConnectivity)' : 'subscribeOnline(?)');
      return () => undefined;
    }},
    '@/core/platform/telemetry/start': {startTelemetry: record('startTelemetry')},
    '@/core/query/lifecycle': {startQueryLifecycle: record('startQueryLifecycle')},
    '@/core/storage/catalogEpoch': {applyCatalogEpoch: (store: unknown) => calls.push(store === kv ? 'applyCatalogEpoch(kv)' : 'applyCatalogEpoch(?)')},
    '@/core/storage/kv': {kv},
    '@/core/ui/connectivity': {setConnectivity},
    '@/core/ui/imageHost': {settleImageHost: record('settleImageHost')},
    '@/features/account/public/session': {startSession: record('startSession')},
    '@/features/alerts/public/start': {startAlerts: record('startAlerts')},
    '@/features/library/public/migration': {migrateLocalV1: record('migrateLocalV1')},
    '@/features/monetization/public/ads': {startAds: record('startAds')},
    '@/features/monetization/public/plus': {startPlus: record('startPlus')},
    '@/features/settings/public/consent': {startConsent: record('startConsent')},
    '@/features/settings/public/region': {startRegionDetection: record('startRegionDetection')},
    '@/features/settings/public/welcome': {
      isWelcomeConfirmed: () => {
        calls.push('isWelcomeConfirmed');
        return welcome.confirmed;
      },
      subscribeWelcome: (listener: () => void) => {
        welcome.listeners.add(listener);
        return () => welcome.listeners.delete(listener);
      },
    },
    '@/features/sync/public/sync': {startSync: record('startSync')},
    './platform/clientRuntime': {isClientRuntime: () => client},
  };
  const confirm = () => {
    welcome.confirmed = true;
    for (const listener of [...welcome.listeners]) listener();
  };
  return {calls, welcome, confirm, start: loadTs<typeof import('@/features/shell/start')>('src/features/shell/start.ts', mocks)};
}

const STARTERS = [
  'startQueryLifecycle',
  'subscribeOnline(setConnectivity)',
  'startTelemetry',
  'startConsent',
  'startSession',
  'startSync',
  'startRegionDetection',
  'startPlus',
  'startAds',
  'startAlerts',
];

test('prepareLocalState applies the catalog epoch, then migrates v1 data, then settles the image host', () => {
  const {calls, start} = loadStart();
  assert.equal(start.prepareLocalState(), true);
  assert.deepEqual(calls, ['applyCatalogEpoch(kv)', 'migrateLocalV1', 'settleImageHost', 'isWelcomeConfirmed']);
});

test('before the welcome is confirmed, prepareLocalState holds API requests once v1 data has migrated', () => {
  const {calls, start} = loadStart({confirmed: false});
  start.prepareLocalState();
  assert.deepEqual(calls, ['applyCatalogEpoch(kv)', 'migrateLocalV1', 'settleImageHost', 'isWelcomeConfirmed', 'holdRequests']);
});

test('a server render never reads the welcome or holds requests', () => {
  const {calls, start} = loadStart({confirmed: false, client: false});
  start.prepareLocalState();
  assert.deepEqual(calls, ['applyCatalogEpoch(kv)', 'migrateLocalV1', 'settleImageHost']);
});

test('startApp runs every starter once, in the F0.5 order', () => {
  const {calls, start} = loadStart();
  start.startApp();
  start.startApp();
  assert.deepEqual(calls, STARTERS);
});

test('a confirmed welcome releases requests and starts every service at once', () => {
  const {calls, welcome, start} = loadStart();
  const stop = start.startWhenWelcomed();
  assert.deepEqual(calls, ['isWelcomeConfirmed', 'releaseRequests', ...STARTERS]);
  assert.equal(welcome.listeners.size, 0);
  stop();
});

test('no service starts until the visitor confirms the welcome, then each starts once', () => {
  const {calls, welcome, confirm, start} = loadStart({confirmed: false});
  start.startWhenWelcomed();
  assert.deepEqual(calls, ['isWelcomeConfirmed']);
  for (const listener of [...welcome.listeners]) listener();
  assert.deepEqual(calls, ['isWelcomeConfirmed', 'isWelcomeConfirmed']);
  confirm();
  assert.deepEqual(calls, ['isWelcomeConfirmed', 'isWelcomeConfirmed', 'isWelcomeConfirmed', 'releaseRequests', ...STARTERS]);
  assert.equal(welcome.listeners.size, 0);
  confirm();
  assert.equal(calls.filter((name) => name === 'startTelemetry').length, 1);
});

test('an unmount before confirmation stops waiting for the welcome', () => {
  const {calls, welcome, confirm, start} = loadStart({confirmed: false});
  const stop = start.startWhenWelcomed();
  stop();
  assert.equal(welcome.listeners.size, 0);
  confirm();
  assert.deepEqual(calls, ['isWelcomeConfirmed']);
});
