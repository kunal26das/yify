import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {KeyValueStore} from '@/core/storage/kv';
import {loadTs} from '../../../tests/helpers/loadTs.mts';

interface MemoryStore extends KeyValueStore {
  data: Map<string, string>;
}

function memoryStore(initial: Record<string, string> = {}): MemoryStore {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getString: (key) => data.get(key),
    setString: (key, value) => {
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
}

function kvModule(store: KeyValueStore) {
  return {
    __esModule: true,
    default: {
      getItemSync: (key: string) => store.getString(key) ?? null,
      setItemSync: (key: string, value: string) => store.setString(key, value),
      removeItemSync: (key: string) => store.remove(key),
      getAllKeysSync: () => store.keys(),
    },
  };
}

function load(store = memoryStore()) {
  const mocks = {'expo-sqlite/kv-store': kvModule(store)};
  return {
    store,
    settings: loadTs<typeof import('@/features/alerts/settings')>('src/features/alerts/settings.ts', mocks),
    alertSwitch: loadTs<typeof import('@/features/alerts/stores/alertSwitch')>('src/features/alerts/stores/alertSwitch.ts', mocks),
    keys: loadTs<typeof import('@/core/storage/keys')>('src/core/storage/keys.ts', mocks),
    alerts: loadTs<typeof import('@/core/domain/alerts')>('src/core/domain/alerts.ts'),
  };
}

function envelope(d: unknown): string {
  return JSON.stringify({v: 1, d});
}

test('alerts are on by default, as v1 had them', () => {
  const {store, settings, alerts} = load();
  assert.equal(settings.readAlertsEnabled(store), true);
  assert.deepEqual(settings.readAlertPreferences(store), alerts.DEFAULT_ALERT_PREFERENCES);
  assert.deepEqual(settings.readAlertSettings(store), {enabled: true, preferences: alerts.DEFAULT_ALERT_PREFERENCES});
});

test('before migration the v1 switch and filters are read in place', () => {
  for (const [raw, enabled] of [['false', false], ['true', true], ['', true], ['garbage', true]] as const) {
    const {store, settings} = load(memoryStore({'settings:notifications': raw}));
    assert.equal(settings.readAlertsEnabled(store), enabled, raw);
  }
  const notify = {dailyPicks: false, dailyHour: 6, quality: '', minimumRating: 7, genre: 'sci-fi', quietHours: true, quietStartHour: 23, quietEndHour: 7, perTitle: true};
  const {store, settings} = load(memoryStore({'settings:notify': JSON.stringify(notify)}));
  assert.deepEqual(settings.readAlertPreferences(store), {...notify, quality: null});
});

test('once migrated the v2 keys win over anything v1 left behind', () => {
  const {store, settings, keys, alerts} = load(memoryStore({
    'settings:notifications': 'true',
    'settings:notify': JSON.stringify({dailyHour: 6}),
  }));
  store.setString(keys.KEYS.alerts, envelope({enabled: false}));
  const values = {...alerts.DEFAULT_ALERT_PREFERENCES, dailyHour: 22, quality: '1080p'};
  store.setString(keys.KEYS.prefs, envelope({values: {alerts: values}, stamps: {alerts: 5}}));
  assert.deepEqual(settings.readAlertSettings(store), {enabled: false, preferences: values});
});

test('the settings signature changes with the switch and with every filter', () => {
  const {settings, alerts} = load();
  const base = {enabled: true, preferences: alerts.DEFAULT_ALERT_PREFERENCES};
  const signatures = new Set([
    settings.alertSettingsSignature(base),
    settings.alertSettingsSignature({...base, enabled: false}),
    ...alerts.ALERT_FIELDS.map((field) => settings.alertSettingsSignature({...base, preferences: {...base.preferences, [field]: field === 'quality' ? null : field === 'genre' ? 'drama' : typeof base.preferences[field] === 'boolean' ? !base.preferences[field] : 3}})),
  ]);
  assert.equal(signatures.size, alerts.ALERT_FIELDS.length + 2);
});

test('the device switch saves to v2.alerts and notifies subscribers', () => {
  const {store, alertSwitch, keys} = load(memoryStore({'settings:notifications': 'false'}));
  assert.equal(alertSwitch.alertSwitch.get(), false);
  const seen: boolean[] = [];
  alertSwitch.alertSwitch.subscribe(() => seen.push(alertSwitch.alertSwitch.get()));
  alertSwitch.setAlertsEnabled(true);
  alertSwitch.setAlertsEnabled(true);
  assert.deepEqual(seen, [true]);
  assert.deepEqual(JSON.parse(store.getString(keys.KEYS.alerts)!), {v: 1, d: {enabled: true}});
});
