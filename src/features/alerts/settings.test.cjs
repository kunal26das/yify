const assert = require('node:assert/strict');
const {test} = require('node:test');
const {loadTs} = require('../../../tests/helpers/loadTs.cjs');

function memoryStore(initial = {}) {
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

function kvModule(store) {
  return {
    __esModule: true,
    default: {
      getItemSync: (key) => store.getString(key) ?? null,
      setItemSync: (key, value) => store.setString(key, value),
      removeItemSync: (key) => store.remove(key),
      getAllKeysSync: () => store.keys(),
    },
  };
}

function load(store = memoryStore()) {
  const mocks = {'expo-sqlite/kv-store': kvModule(store)};
  return {
    store,
    settings: loadTs('src/features/alerts/settings.ts', mocks),
    alertSwitch: loadTs('src/features/alerts/stores/alertSwitch.ts', mocks),
    keys: loadTs('src/core/storage/keys.ts', mocks),
    alerts: loadTs('src/core/domain/alerts.ts'),
  };
}

function envelope(d) {
  return JSON.stringify({v: 1, d});
}

test('alerts are on by default, as v1 had them', () => {
  const {store, settings, alerts} = load();
  assert.equal(settings.readAlertsEnabled(store), true);
  assert.deepEqual(settings.readAlertPreferences(store), alerts.DEFAULT_ALERT_PREFERENCES);
  assert.deepEqual(settings.readAlertSettings(store), {enabled: true, preferences: alerts.DEFAULT_ALERT_PREFERENCES});
});

test('before migration the v1 switch and filters are read in place', () => {
  for (const [raw, enabled] of [['false', false], ['true', true], ['', true], ['garbage', true]]) {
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
  const seen = [];
  alertSwitch.alertSwitch.subscribe(() => seen.push(alertSwitch.alertSwitch.get()));
  alertSwitch.setAlertsEnabled(true);
  alertSwitch.setAlertsEnabled(true);
  assert.deepEqual(seen, [true]);
  assert.deepEqual(JSON.parse(store.getString(keys.KEYS.alerts)), {v: 1, d: {enabled: true}});
});
