import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {AlertPreferences} from '@/core/domain/alerts';
import type {TitleSummary} from '@/core/domain/title';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';
import type {NewMoviesNotifierModule} from '../../../../desktop/new-movies-notifier.cts';

interface NotificationContent {
  title: string;
  body: string;
}

interface RendererOptions {
  body: string;
  tag: string;
  silent: boolean;
}

interface NotifierSettings {
  dailyPicks: boolean;
  rendererDailyDelivery: boolean;
}

const require = createRequire(import.meta.url);
const {createNewMoviesNotifier}: NewMoviesNotifierModule = require('../../../../desktop/new-movies-notifier.cts');

const ALERTS = loadTs<typeof import('@/core/domain/alerts')>('src/core/domain/alerts.ts');
const EVENING = new Date(2026, 8, 18, 18, 0);

function setGlobal(t: TestContext, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete (globalThis as Record<string, unknown>)[name];
  });
}

function summary(id: number): TitleSummary {
  return {key: `movie:${id}`, type: 'movie', id, slug: `movie-${id}`, title: `Movie ${id}`, originalTitle: `Movie ${id}`, year: 2026,
    releaseDate: null, overview: '', posterPath: null, backdropPath: null, rating: 8, voteCount: null,
    genres: [{name: 'Drama', slug: 'drama'}], originalLanguage: 'en'};
}

function catalogResponse(url: string, ids: number[]): Response {
  if (url.includes('/api/v2/discover')) {
    return Response.json({v: 2, page: 1, totalPages: 1, totalResults: ids.length, hasMore: false, results: ids.map(summary)});
  }
  if (url.includes('list_movies.json')) {
    return Response.json({status: 'ok', data: {movies: ids.map((id) => ({id, title: `Movie ${id}`, rating: 8, genres: ['Drama']}))}});
  }
  return Response.json({error: {code: 'not_found', message: 'x'}}, {status: 404});
}

function movieIds(text: string): number[] {
  return [...String(text).matchAll(/Movie (\d+)/g)].map((match) => Number(match[1]));
}

function desktop(t: TestContext, {permission = 'granted', alerts = {}}: {permission?: NotificationPermission; alerts?: Partial<AlertPreferences>} = {}) {
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: EVENING.getTime()});
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-alerts-desktop-'));
  t.after(() => fs.rmSync(userData, {recursive: true, force: true}));
  const kv = new Map([['v2.prefs', JSON.stringify({v: 1, d: {values: {alerts: {...ALERTS.DEFAULT_ALERT_PREFERENCES, quality: null, ...alerts}}, stamps: {alerts: 1}}})]]);
  const state: {catalog: number[]; requests: string[]} = {catalog: [1, 2], requests: []};
  const request = async (input: unknown) => {
    const url = String(input);
    state.requests.push(url);
    return catalogResponse(url, state.catalog);
  };
  setGlobal(t, 'fetch', request);
  const mainShown: NotificationContent[] = [];
  class MainNotification {
    declare options: NotificationContent;

    static isSupported() {
      return true;
    }

    constructor(options: NotificationContent) {
      this.options = options;
    }

    on() {}

    show() {
      mainShown.push(this.options);
    }
  }
  const main = createNewMoviesNotifier({Notification: MainNotification, userDataPath: () => userData, fetch: request, now: () => new Date(), warn: () => undefined});
  const rendererShown: ({title: string} & RendererOptions)[] = [];
  class RendererNotification {
    static permission = permission;

    static async requestPermission() {
      return RendererNotification.permission;
    }

    constructor(title: string, options: RendererOptions) {
      rendererShown.push({title, ...options});
    }
  }
  setGlobal(t, 'Notification', RendererNotification);
  setGlobal(t, 'document', {visibilityState: 'hidden', addEventListener: () => undefined});
  setGlobal(t, 'window', {
    focus: () => undefined,
    addEventListener: () => undefined,
    yifyDesktop: {isDesktop: true, platform: 'darwin', apiOrigin: 'https://yify.expo.app', setNotificationSettings: (value: string) => main.writeSettings(value)},
  });
  const kvModule = {
    __esModule: true,
    default: {
      getItemSync: (key: string) => (kv.has(key) ? kv.get(key) : null),
      setItemSync: (key: string, value: string) => kv.set(key, value),
      removeItemSync: (key: string) => kv.delete(key),
      getAllKeysSync: () => [...kv.keys()],
    },
  };
  const web = loadTs<typeof import('@/features/alerts/platform/notifications.web')>('src/features/alerts/platform/notifications.web.ts', {'expo-sqlite/kv-store': kvModule});
  const runtime = loadTs<typeof import('@/features/alerts/runtime')>('src/features/alerts/runtime.ts', {
    'expo-sqlite/kv-store': kvModule,
    './platform/notifications': web,
    '@/core/platform/telemetry/operations': {reportOperation: () => undefined},
  });
  const both = () => {
    const fromMain = mainShown.flatMap((options) => movieIds(`${options.title} ${options.body}`));
    const fromRenderer = rendererShown.flatMap((options) => movieIds(`${options.title} ${options.body}`));
    return {fromMain, fromRenderer, overlap: fromMain.filter((id) => fromRenderer.includes(id))};
  };
  return {
    state, main, web, runtime, mainShown, rendererShown, both,
    setPermission: (value: NotificationPermission) => {
      RendererNotification.permission = value;
    },
    settings: (): NotifierSettings => JSON.parse(fs.readFileSync(path.join(userData, 'notification-settings.json'), 'utf8')),
  };
}

test('with daily picks on, the renderer owns delivery and the main process stays silent', async (t) => {
  const d = desktop(t);
  d.runtime.publishAlertSettings();
  assert.equal(d.settings().dailyPicks, true);
  assert.equal(d.settings().rendererDailyDelivery, true);
  assert.equal(await d.main.checkForNewMovies(() => undefined, true), 0);
  await d.runtime.alertCoordinator().refresh();
  d.state.catalog = [3, 1, 2];
  assert.equal(await d.main.checkForNewMovies(() => undefined, true), 0);
  t.mock.timers.tick(60 * 60 * 1000);
  const {fromMain, fromRenderer, overlap} = d.both();
  assert.deepEqual(fromMain, []);
  assert.equal(fromRenderer.length, 1);
  assert.equal(d.rendererShown[0].tag, 'yify-daily-pick:2026-09-18');
  assert.deepEqual(overlap, []);
  assert.deepEqual(d.state.requests, ['https://yify.expo.app/api/v2/discover?order=desc&page=1&sort=date_added']);
});

test('with daily picks off, the main process announces arrivals and the renderer never repeats them', async (t) => {
  const d = desktop(t, {alerts: {dailyPicks: false}});
  d.runtime.publishAlertSettings();
  assert.equal(d.settings().dailyPicks, false);
  assert.equal(await d.main.checkForNewMovies(() => undefined, true), 0);
  assert.equal(await d.runtime.alertCoordinator().check(true), 0);
  d.state.catalog = [3, 1, 2];
  assert.equal(await d.main.checkForNewMovies(() => undefined, true), 1);
  assert.equal(await d.runtime.alertCoordinator().check(true), 1);
  t.mock.timers.tick(60 * 60 * 1000);
  const {fromMain, fromRenderer, overlap} = d.both();
  assert.deepEqual(fromMain, [3]);
  assert.deepEqual(fromRenderer, []);
  assert.deepEqual(overlap, []);
  assert.ok(d.state.requests.some((url) => url === 'https://yify.expo.app/api/v2/discover?order=desc&page=1&sort=date_added'));
});

test('a permission granted after the settings were sent cannot make the renderer deliver while the main process owns alerts', async (t) => {
  const d = desktop(t, {permission: 'denied'});
  d.runtime.publishAlertSettings();
  assert.equal(d.settings().rendererDailyDelivery, false);
  assert.equal(await d.main.checkForNewMovies(() => undefined, true), 0);
  d.state.catalog = [3, 1, 2];
  assert.equal(await d.main.checkForNewMovies(() => undefined, true), 1);
  d.setPermission('granted');
  await d.runtime.alertCoordinator().refresh();
  t.mock.timers.tick(60 * 60 * 1000);
  assert.deepEqual(d.both(), {fromMain: [3], fromRenderer: [], overlap: []});
  d.runtime.publishAlertSettings();
  assert.equal(d.settings().rendererDailyDelivery, true);
  d.state.catalog = [4, 3, 1, 2];
  assert.equal(await d.main.checkForNewMovies(() => undefined, true), 0);
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  await d.runtime.alertCoordinator().refresh();
  t.mock.timers.tick(60 * 60 * 1000);
  assert.deepEqual(d.mainShown.map((options) => options.body), ['Movie 3']);
  assert.ok(d.rendererShown.length >= 1);
  assert.ok(d.rendererShown.every((options) => options.tag.startsWith('yify-daily-pick:')));
});
