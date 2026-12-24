import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Preferences} from '@/core/domain/preferences';
import {DEFAULT_PREFERENCES} from '@/core/domain/preferences';
import type {KeyValueStore} from '@/core/storage/kv';
import {createPreferencesStore, nextStamp} from './preferences';

function memoryKv(initial: Record<string, string> = {}): KeyValueStore & {data: Map<string, string>} {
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

function clock(start: number) {
  let current = start;
  return {now: () => current, set: (value: number) => {
    current = value;
  }};
}

test('a fresh device starts from the defaults with zero stamps and revision 0', () => {
  const store = createPreferencesStore({kv: memoryKv()});
  assert.deepEqual(store.get(), {...DEFAULT_PREFERENCES, services: {}});
  assert.deepEqual(store.access.read(), {
    rev: 0,
    state: {values: {...DEFAULT_PREFERENCES, services: {}}, stamps: {theme: 0, accent: 0, region: 0, services: 0, recentPaused: 0, trailerCaptions: 0, browseDefaults: 0, alerts: 0}},
  });
});

test('each write stamps only its own field, bumps the revision and is persisted in the v2.prefs envelope', () => {
  const kv = memoryKv();
  const time = clock(1_000);
  const changes: [keyof Preferences, unknown][] = [];
  const store = createPreferencesStore({kv, now: time.now, onChange: (key, value) => changes.push([key, value])});
  assert.equal(store.set('theme', 'light'), true);
  time.set(2_000);
  assert.equal(store.set('accent', 'accent2'), true);
  const {rev, state} = store.access.read();
  assert.equal(rev, 2);
  assert.equal(state.stamps.theme, 1_000);
  assert.equal(state.stamps.accent, 2_000);
  assert.equal(state.stamps.region, 0);
  assert.deepEqual(changes, [['theme', 'light'], ['accent', 'accent2']]);
  const stored = JSON.parse(kv.data.get('v2.prefs') ?? 'null');
  assert.equal(stored.v, 1);
  assert.equal(stored.d.values.theme, 'light');
  assert.equal(stored.d.values.accent, 'accent2');
  assert.equal(stored.d.stamps.accent, 2_000);
  const reloaded = createPreferencesStore({kv});
  assert.equal(reloaded.get().theme, 'light');
  assert.equal(reloaded.access.read().rev, 2);
});

test('stamps never go backwards even when the clock does', () => {
  const time = clock(5_000);
  const store = createPreferencesStore({kv: memoryKv(), now: time.now});
  store.set('theme', 'light');
  time.set(10);
  store.set('trailerCaptions', true);
  const stamps = store.access.read().state.stamps;
  assert.equal(stamps.trailerCaptions, 5_001);
  assert.equal(nextStamp(3, 9), 10);
  assert.equal(nextStamp(42.9, 9), 42);
});

test('writing the current value is a no-op and invalid values are refused', () => {
  const changes: unknown[] = [];
  const store = createPreferencesStore({kv: memoryKv(), onChange: (_key, value) => changes.push(value)});
  assert.equal(store.set('theme', 'dark'), false);
  assert.equal(store.set('region', 'usa'), false);
  assert.equal(store.set('services', {US: Array.from({length: 65}, (_, index) => index + 1)}), false);
  assert.equal(store.access.read().rev, 0);
  assert.deepEqual(changes, []);
  assert.equal(store.set('services', {IN: [8, 119]}), true);
  assert.equal(store.set('services', {IN: [8, 119]}), false);
  assert.deepEqual(store.get().services, {IN: [8, 119]});
  assert.equal(store.set('browseDefaults', {genre: 'anime' as never, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc'}), false);
  assert.equal(store.set('browseDefaults', {genre: 'drama', quality: null, minimumRating: 0, sort: 'seeds', order: 'desc'}), true);
  assert.equal(store.set('browseDefaults', {genre: 'drama', quality: null, minimumRating: 0, sort: 'seeds', order: 'desc'}), false);
  assert.deepEqual(store.get().browseDefaults, {genre: 'drama', quality: null, minimumRating: 0, sort: 'seeds', order: 'desc'});
});

test('an unknown accent id decodes to default and the other fields survive', () => {
  const kv = memoryKv({
    'v2.prefs': JSON.stringify({v: 1, d: {values: {theme: 'light', accent: 'teal', region: 'IN'}, stamps: {theme: 7, accent: 9, region: 8}}}),
  });
  const store = createPreferencesStore({kv});
  const {state} = store.access.read();
  assert.equal(state.values.accent, 'default');
  assert.equal(state.stamps.accent, 0);
  assert.equal(state.values.theme, 'light');
  assert.equal(state.values.region, 'IN');
  assert.equal(store.access.read().rev, 1);
});

test('sync access applies merged state, bumps the revision only when dirty, and reset never lowers it', () => {
  const store = createPreferencesStore({kv: memoryKv(), now: () => 100});
  store.set('theme', 'light');
  const notified: number[] = [];
  store.access.subscribe(() => notified.push(store.access.read().rev));
  const remote = {
    values: {...DEFAULT_PREFERENCES, theme: 'system' as const, region: 'GB', services: {GB: [8]}},
    stamps: {theme: 200, accent: 0, region: 150, services: 150, recentPaused: 0, trailerCaptions: 0, browseDefaults: 0, alerts: 0},
  };
  store.access.apply(remote, {dirty: false});
  assert.equal(store.access.read().rev, 1);
  assert.equal(store.get().theme, 'system');
  store.access.apply(remote, {dirty: false});
  store.access.apply(remote, {dirty: true});
  assert.equal(store.access.read().rev, 2);
  store.access.reset();
  assert.deepEqual(store.get(), {...DEFAULT_PREFERENCES, services: {}});
  assert.equal(store.access.read().state.stamps.theme, 0);
  assert.equal(store.access.read().rev, 3);
  store.access.reset();
  assert.deepEqual(notified, [1, 2, 3]);
});

test('apply drops malformed fields through the shared codec instead of storing them', () => {
  const store = createPreferencesStore({kv: memoryKv()});
  store.access.apply({
    values: {...DEFAULT_PREFERENCES, accent: 'neon' as Preferences['accent'], region: 'XYZ'},
    stamps: {theme: 1, accent: 5, region: 5, services: 0, recentPaused: 0, trailerCaptions: 0, browseDefaults: 0, alerts: 0},
  }, {dirty: false});
  assert.equal(store.get().accent, 'default');
  assert.equal(store.get().region, null);
});

test('a store built without a clock stamps each write with Date.now at that moment, not when the store is created', (t) => {
  const store = createPreferencesStore({kv: memoryKv()});
  t.mock.timers.enable({apis: ['Date'], now: 5_000});
  assert.equal(store.set('theme', 'light'), true);
  t.mock.timers.setTime(9_000);
  assert.equal(store.set('accent', 'accent2'), true);
  assert.deepEqual([store.access.read().state.stamps.theme, store.access.read().state.stamps.accent], [5_000, 9_000]);
});
