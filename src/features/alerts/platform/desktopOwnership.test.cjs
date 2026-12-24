const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');
const {createNewMoviesNotifier} = require('../../../../desktop/new-movies-notifier');

const ALERTS = loadTs('src/core/domain/alerts.ts');
const EVENING = new Date(2026, 8, 18, 18, 0);

function setGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

function summary(id) {
  return {key: `movie:${id}`, type: 'movie', id, slug: `movie-${id}`, title: `Movie ${id}`, originalTitle: `Movie ${id}`, year: 2026,
    releaseDate: null, overview: '', posterPath: null, backdropPath: null, rating: 8, voteCount: null,
    genres: [{name: 'Drama', slug: 'drama'}], originalLanguage: 'en'};
}

function catalogResponse(url, ids) {
  if (url.includes('/api/v2/discover')) {
    return Response.json({v: 2, page: 1, totalPages: 1, totalResults: ids.length, hasMore: false, results: ids.map(summary)});
  }
  if (url.includes('list_movies.json')) {
    return Response.json({status: 'ok', data: {movies: ids.map((id) => ({id, title: `Movie ${id}`, rating: 8, genres: ['Drama']}))}});
  }
  return Response.json({error: {code: 'not_found', message: 'x'}}, {status: 404});
}

function movieIds(text) {
  return [...String(text).matchAll(/Movie (\d+)/g)].map((match) => Number(match[1]));
}

function desktop(t, {permission = 'granted', alerts = {}} = {}) {
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: EVENING.getTime()});
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-alerts-desktop-'));
  t.after(() => fs.rmSync(userData, {recursive: true, force: true}));
  const kv = new Map([['v2.prefs', JSON.stringify({v: 1, d: {values: {alerts: {...ALERTS.DEFAULT_ALERT_PREFERENCES, quality: null, ...alerts}}, stamps: {alerts: 1}}})]]);
  const state = {catalog: [1, 2], requests: []};
  const request = async (input) => {
    const url = String(input);
    state.requests.push(url);
    return catalogResponse(url, state.catalog);
  };
  setGlobal(t, 'fetch', request);
  const mainShown = [];
  class MainNotification {
    static isSupported() {
      return true;
    }

    constructor(options) {
      this.options = options;
    }

    on() {}

    show() {
      mainShown.push(this.options);
    }
  }
  const main = createNewMoviesNotifier({Notification: MainNotification, userDataPath: () => userData, fetch: request, now: () => new Date(), warn: () => undefined});
  const rendererShown = [];
  class RendererNotification {
    static permission = permission;

    static async requestPermission() {
      return RendererNotification.permission;
    }

    constructor(title, options) {
      rendererShown.push({title, ...options});
    }
  }
  setGlobal(t, 'Notification', RendererNotification);
  setGlobal(t, 'document', {visibilityState: 'hidden', addEventListener: () => undefined});
  setGlobal(t, 'window', {
    focus: () => undefined,
    addEventListener: () => undefined,
    yifyDesktop: {isDesktop: true, platform: 'darwin', apiOrigin: 'https://yify.expo.app', setNotificationSettings: (value) => main.writeSettings(value)},
  });
  const kvModule = {
    __esModule: true,
    default: {
      getItemSync: (key) => (kv.has(key) ? kv.get(key) : null),
      setItemSync: (key, value) => kv.set(key, value),
      removeItemSync: (key) => kv.delete(key),
      getAllKeysSync: () => [...kv.keys()],
    },
  };
  const web = loadTs('src/features/alerts/platform/notifications.web.ts', {'expo-sqlite/kv-store': kvModule});
  const runtime = loadTs('src/features/alerts/runtime.ts', {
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
    setPermission: (value) => {
      RendererNotification.permission = value;
    },
    settings: () => JSON.parse(fs.readFileSync(path.join(userData, 'notification-settings.json'), 'utf8')),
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
