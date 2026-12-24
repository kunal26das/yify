import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import type {TitleSummary} from '@/core/domain/title';
import type {AlertCoordinator, AlertCoordinatorOptions} from '@/features/alerts/coordinator';
import type {AlertLifecycle} from '@/features/alerts/platform/notifications';
import type {AlertSettings} from '@/features/alerts/settings';
import {loadTs} from '../../../tests/helpers/loadTs.mts';

type CapturedOptions = Omit<AlertCoordinatorOptions, 'delivery'> & {delivery: {kind: string}};

const ALERTS = loadTs<typeof import('@/core/domain/alerts')>('src/core/domain/alerts.ts');
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function memoryKv(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    module: {
      __esModule: true,
      default: {
        getItemSync: (key: string) => (data.has(key) ? data.get(key) : null),
        setItemSync: (key: string, value: string) => data.set(key, value),
        removeItemSync: (key: string) => data.delete(key),
        getAllKeysSync: () => [...data.keys()],
      },
    },
  };
}

function envelope(d: unknown): string {
  return JSON.stringify({v: 1, d});
}

function summary(id: number, extra: Partial<TitleSummary> = {}): TitleSummary {
  return {key: `movie:${id}`, type: 'movie', id, slug: `movie-${id}`, title: `Movie ${id}`, originalTitle: `Movie ${id}`, year: 2026,
    releaseDate: null, overview: '', posterPath: null, backdropPath: null, rating: 7.1, voteCount: null,
    genres: [{name: 'Sci-Fi', slug: 'sci-fi'}], originalLanguage: 'en', ...extra};
}

function load({stored = {}, foreground = true, sendSettings = true}: {stored?: Record<string, string>; foreground?: boolean | null; sendSettings?: boolean} = {}) {
  const kv = memoryKv(stored);
  const calls: unknown[][] = [];
  const reports: unknown[][] = [];
  let lifecycle: AlertLifecycle | null = null;
  let options: CapturedOptions | null = null;
  const coordinator: AlertCoordinator = {
    invalidate: () => calls.push(['invalidate']),
    refresh: async (active) => {
      calls.push(['refresh', active]);
      return 0;
    },
    check: async () => {
      calls.push(['check']);
      return 0;
    },
  };
  const runtime = loadTs<typeof import('@/features/alerts/runtime')>('src/features/alerts/runtime.ts', {
    'expo-sqlite/kv-store': kv.module,
    '@/core/platform/telemetry/operations': {reportOperation: (...args: unknown[]) => reports.push(args)},
    './coordinator': {createAlertCoordinator: (value: CapturedOptions) => {
      options = value;
      return coordinator;
    }},
    './platform/notifications': {
      alertDelivery: {kind: 'delivery'},
      bindAlertLifecycle: (value: AlertLifecycle) => {
        calls.push(['bind']);
        lifecycle = value;
        return foreground;
      },
      sendAlertSettings: (settings: AlertSettings) => {
        calls.push(['send', settings.enabled]);
        return sendSettings;
      },
      syncAlertRegistration: async () => {
        calls.push(['sync']);
      },
    },
  });
  return {kv, calls, reports, runtime, coordinator, options: () => options, lifecycle: () => lifecycle};
}

async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
}

test('the notifier reads the newest movies through the app API with the alert quality', async () => {
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    return Response.json({v: 2, page: 1, totalPages: 1, totalResults: 1, hasMore: false, results: [summary(80691)]});
  };
  const {runtime} = load();
  assert.deepEqual(await runtime.fetchNewestMovies('2160p'), [{id: 80691, title: 'Movie 80691', year: 2026, rating: 7.1, genres: ['Sci-Fi']}]);
  await runtime.fetchNewestMovies(null);
  assert.deepEqual(requests, [
    'https://yify.expo.app/api/v2/discover?order=desc&page=1&quality=2160p&sort=date_added',
    'https://yify.expo.app/api/v2/discover?order=desc&page=1&sort=date_added',
  ]);
});

test('the coordinator keeps its bookkeeping under the v1 keys and reads settings and library on every call', () => {
  const {kv, runtime, options} = load({stored: {'new-movies:cached-ids': '[1,2]'}});
  const coordinator = runtime.alertCoordinator();
  assert.equal(runtime.alertCoordinator(), coordinator);
  const value = options()!;
  assert.equal(value.delivery.kind, 'delivery');
  assert.equal(value.store.getString('cached-ids'), '[1,2]');
  value.store.set('last-run-date', '2026-12-23');
  assert.equal(kv.data.get('new-movies:last-run-date'), '2026-12-23');
  assert.deepEqual(value.settings(), {enabled: true, preferences: ALERTS.DEFAULT_ALERT_PREFERENCES});
  kv.data.set('v2.alerts', envelope({enabled: false}));
  kv.data.set('v2.prefs', envelope({values: {alerts: {...ALERTS.DEFAULT_ALERT_PREFERENCES, dailyHour: 8}}, stamps: {alerts: 3}}));
  assert.deepEqual(value.settings(), {enabled: false, preferences: {...ALERTS.DEFAULT_ALERT_PREFERENCES, dailyHour: 8}});
  assert.deepEqual(value.watchlist(), []);
  kv.data.set('v2.library.watchlist', envelope({rev: 1, state: {entries: {'movie:7': {addedAt: 5, snapshot: {title: 'Seven', year: 1995, posterPath: null, slug: 'seven'}}, 'tv:9': {addedAt: 6, snapshot: {title: 'Show', year: null, posterPath: null, slug: 'show'}}}, removed: {}}}));
  assert.deepEqual(value.watchlist(), [{id: 7, title: 'Seven', year: 1995, rating: 0, genres: []}]);
  assert.deepEqual([...value.watched()], []);
  const entry = (id: string, key: string, deletedAt: number) => ({id, key, snapshot: {title: 'T', year: null, posterPath: null, slug: 't'}, watchedOn: null, rating: null, note: '', rewatch: false, createdAt: 2, updatedAt: 2, deletedAt});
  kv.data.set('v2.library.diary', envelope({rev: 1, state: {entries: {a: entry('a', 'movie:7', 0), b: entry('b', 'movie:8', 3), c: entry('c', 'tv:9', 0)}, clearedAt: 0}}));
  assert.deepEqual([...value.watched()], [7]);
});

test('settings are published on every change, but only a real change replans and re-registers', async () => {
  const {kv, calls, runtime} = load();
  runtime.publishAlertSettings();
  await settle();
  assert.deepEqual(calls, [['send', true], ['invalidate'], ['refresh', undefined], ['sync']]);
  calls.length = 0;
  runtime.publishAlertSettings();
  await settle();
  assert.deepEqual(calls, [['send', true]]);
  calls.length = 0;
  kv.data.set('v2.alerts', envelope({enabled: false}));
  runtime.publishAlertSettings();
  await settle();
  assert.deepEqual(calls, [['send', false], ['invalidate'], ['refresh', undefined], ['sync']]);
});

test('server rendering never plans alerts', async () => {
  const {calls, runtime} = load({sendSettings: false});
  runtime.publishAlertSettings();
  await settle();
  assert.deepEqual(calls, [['send', true]]);
});

test('registering binds the lifecycle, plans with the foreground state and keeps the task registered', async () => {
  const {calls, runtime, lifecycle} = load({foreground: true});
  await runtime.registerAlerts();
  assert.deepEqual(calls.filter((call) => call[0] !== 'send'), [['bind'], ['invalidate'], ['refresh', undefined], ['sync'], ['refresh', true], ['sync']]);
  calls.length = 0;
  lifecycle()!.refresh(true);
  lifecycle()!.invalidate();
  await settle();
  assert.deepEqual(calls, [['refresh', true], ['invalidate'], ['refresh', undefined]]);
});

test('library changes replan the picks, and a failed plan is reported instead of thrown', async () => {
  const {calls, reports, runtime, coordinator} = load();
  runtime.refreshAlertContent();
  await settle();
  assert.deepEqual(calls, [['invalidate'], ['refresh', undefined]]);
  const error = new Error('scheduler unavailable');
  coordinator.refresh = async () => {
    throw error;
  };
  runtime.refreshAlertContent();
  await settle();
  assert.deepEqual(reports, [['alerts.refresh', 'unknown', {error}]]);
});

test('a page without notification support does not bind or plan', async () => {
  const {calls, runtime} = load({foreground: null});
  await runtime.registerAlerts();
  assert.deepEqual(calls, [['bind']]);
});
