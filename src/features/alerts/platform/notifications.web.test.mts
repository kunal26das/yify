import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {AlertPreferences} from '@/core/domain/alerts';
import type {ScheduledAlert} from '@/features/alerts/coordinator';
import type {AlertLifecycle} from '@/features/alerts/platform/notifications.web';
import type {AlertSettings} from '@/features/alerts/settings';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

type Listener = (value?: unknown) => void;
type Call = ['focus'] | ['desktop.settings', Record<string, unknown>];

interface ShownOptions {
  body: string;
  tag: string;
  silent: boolean;
}

interface FixtureOptions {
  browser?: boolean;
  permission?: NotificationPermission;
  visibility?: DocumentVisibilityState;
  desktop?: boolean;
}

const ALERTS = loadTs<typeof import('@/core/domain/alerts')>('src/core/domain/alerts.ts');
const {alertHref} = loadTs<typeof import('@/features/alerts/target')>('src/features/alerts/target.ts');

function setGlobal(t: TestContext, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete (globalThis as Record<string, unknown>)[name];
  });
}

function memoryKv() {
  const data = new Map<string, string>();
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

function fixture(t: TestContext, {browser = true, permission = 'granted', visibility = 'hidden', desktop = false}: FixtureOptions = {}) {
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: new Date(2026, 8, 18, 18, 0).getTime()});
  const calls: Call[] = [];
  const shown: NotificationMock[] = [];
  const listeners = new Map<string, Set<Listener>>();
  const kv = memoryKv();
  let permissionRequests = 0;
  const listen = (target: string, event: string, callback: Listener) => {
    const key = `${target}.${event}`;
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key)!.add(callback);
  };
  class NotificationMock {
    static permission = permission;

    declare title: string;
    declare options: ShownOptions;
    declare closed: boolean;
    declare onclick: () => void;

    static async requestPermission() {
      permissionRequests += 1;
      NotificationMock.permission = 'granted';
      return 'granted';
    }

    constructor(title: string, options: ShownOptions) {
      this.title = title;
      this.options = options;
      this.closed = false;
      shown.push(this);
    }

    close() {
      this.closed = true;
    }
  }
  const documentMock = {
    visibilityState: visibility,
    addEventListener: (event: string, callback: Listener) => listen('document', event, callback),
  };
  const windowMock = {
    focus() {
      calls.push(['focus']);
    },
    addEventListener: (event: string, callback: Listener) => listen('window', event, callback),
    ...(desktop ? {yifyDesktop: {isDesktop: true, setNotificationSettings: (value: string) => calls.push(['desktop.settings', JSON.parse(value)])}} : {}),
  };
  setGlobal(t, 'window', browser ? windowMock : undefined);
  setGlobal(t, 'document', browser ? documentMock : undefined);
  setGlobal(t, 'Notification', browser ? NotificationMock : undefined);
  const web = loadTs<typeof import('@/features/alerts/platform/notifications.web')>('src/features/alerts/platform/notifications.web.ts', {'expo-sqlite/kv-store': kv.module});
  const setAlerts = (patch: Partial<AlertPreferences>) => kv.data.set('v2.prefs', envelope({values: {alerts: {...ALERTS.DEFAULT_ALERT_PREFERENCES, ...patch}}, stamps: {alerts: 1}}));
  return {
    web, calls, shown, listeners, kv, setAlerts,
    permissionRequests: () => permissionRequests,
    setPermission: (value: NotificationPermission) => {
      NotificationMock.permission = value;
    },
    setEnabled: (enabled: boolean) => kv.data.set('v2.alerts', envelope({enabled})),
    setVisibility: (value: DocumentVisibilityState) => {
      documentMock.visibilityState = value;
    },
    emit: (event: string, value?: unknown) => listeners.get(event)?.forEach((listener) => listener(value)),
  };
}

function daily(identifier = 'yify-daily-pick:2026-09-18', delay = 1000): ScheduledAlert {
  const date = new Date(Date.now() + delay);
  const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return {identifier, date, content: {title: 'Your next movie?', body: 'Arrival', data: {kind: 'daily-pick', movieId: 42, dateKey}}};
}

function arrivals(identifier = 'yify-new-movies:batch'): ScheduledAlert {
  return {identifier, date: null, content: {title: '3 new movies', body: 'Arrival, Dune, Alien', data: {count: 3}}};
}

test('a daily pick shows only with permission while the tab is hidden', async (t) => {
  const f = fixture(t, {visibility: 'visible'});
  await f.web.alertDelivery.schedule(daily('visible'));
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 0);
  f.setVisibility('hidden');
  f.setPermission('denied');
  await f.web.alertDelivery.schedule(daily('denied'));
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 0);
  f.setPermission('granted');
  await f.web.alertDelivery.schedule(daily('allowed'));
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 1);
  assert.equal(f.shown[0].title, 'Your next movie?');
  assert.deepEqual(f.shown[0].options, {body: 'Arrival', tag: 'allowed', silent: true});
  assert.deepEqual(await f.web.alertDelivery.pending(), []);
});

test('alerts off, daily picks off, quiet hours and stale dates block delivery without using up the day', async (t) => {
  const f = fixture(t);
  f.setEnabled(false);
  await f.web.alertDelivery.schedule(daily('master-off'));
  t.mock.timers.tick(1000);
  f.setEnabled(true);
  f.setAlerts({dailyPicks: false});
  await f.web.alertDelivery.schedule(daily('daily-off'));
  t.mock.timers.tick(1000);
  f.setAlerts({quietHours: true, quietStartHour: 18, quietEndHour: 20});
  await f.web.alertDelivery.schedule(daily('quiet'));
  t.mock.timers.tick(1000);
  f.setAlerts({});
  await f.web.alertDelivery.schedule(daily('stale', -24 * 60 * 60 * 1000));
  t.mock.timers.tick(0);
  assert.equal(f.shown.length, 0);
  assert.equal(f.kv.data.get('notification-delivery:last-daily-date'), undefined);
  await f.web.alertDelivery.schedule(daily('valid'));
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 1);
});

test('pending timers can be replaced and cancelled without a stale notification later', async (t) => {
  const f = fixture(t);
  await f.web.alertDelivery.schedule(daily('same', 1000));
  const replacement = daily('same', 3000);
  replacement.content.body = 'Dune';
  await f.web.alertDelivery.schedule(replacement);
  assert.deepEqual(await f.web.alertDelivery.pending(), ['same']);
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 0);
  await f.web.alertDelivery.cancel('same');
  assert.deepEqual(await f.web.alertDelivery.pending(), []);
  t.mock.timers.tick(3000);
  assert.equal(f.shown.length, 0);
});

test('two identifiers cannot show more than one daily pick on the same local day, and an arrival shows once', async (t) => {
  const f = fixture(t);
  await f.web.alertDelivery.schedule(daily('first'));
  await f.web.alertDelivery.schedule(daily('second'));
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 1);
  assert.equal(f.kv.data.get('notification-delivery:last-daily-date'), '2026-09-18');
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  await f.web.alertDelivery.schedule(daily('tomorrow'));
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 2);
  f.setAlerts({dailyPicks: false});
  await f.web.alertDelivery.schedule(arrivals());
  await f.web.alertDelivery.schedule(arrivals());
  assert.equal(f.shown.length, 3);
  assert.equal(f.kv.data.get('notification-delivery:last-arrival-id'), 'yify-new-movies:batch');
});

test('clicking a notification focuses the tab, opens the movie and closes it', async (t) => {
  const f = fixture(t);
  const taps: unknown[] = [];
  const stop = f.web.subscribeAlertTaps((data) => taps.push(data));
  await f.web.alertDelivery.schedule(daily());
  t.mock.timers.tick(1000);
  f.shown[0].onclick();
  assert.deepEqual(taps, [{kind: 'daily-pick', movieId: 42, dateKey: '2026-09-18'}]);
  assert.equal(alertHref(taps[0]), '/title/movie/42');
  assert.equal(f.calls.filter((call) => call[0] === 'focus').length, 1);
  assert.equal(f.shown[0].closed, true);
  f.setAlerts({dailyPicks: false});
  await f.web.alertDelivery.schedule(arrivals());
  f.shown[1].onclick();
  assert.equal(alertHref(taps[1]), '/search');
  stop();
  f.shown[1].onclick();
  assert.equal(taps.length, 2);
});

test('binding never prompts, listens once and replans on focus, storage changes and every hour', async (t) => {
  const f = fixture(t, {visibility: 'visible', permission: 'default'});
  const lifecycle: AlertLifecycle & {refreshes: boolean[]; invalidations: number} = {refreshes: [], invalidations: 0, refresh(active) {
    this.refreshes.push(active);
  }, invalidate() {
    this.invalidations += 1;
  }, sync() {}};
  assert.equal(f.web.bindAlertLifecycle(lifecycle), true);
  assert.equal(f.web.bindAlertLifecycle(lifecycle), true);
  assert.equal(f.permissionRequests(), 0);
  assert.equal(f.listeners.get('document.visibilitychange')!.size, 1);
  assert.equal(f.listeners.get('window.focus')!.size, 1);
  assert.equal(f.listeners.get('window.storage')!.size, 1);
  f.emit('window.focus');
  f.emit('document.visibilitychange');
  assert.deepEqual(lifecycle.refreshes, [true, true]);
  f.setVisibility('hidden');
  f.emit('document.visibilitychange');
  assert.deepEqual(lifecycle.refreshes, [true, true]);
  t.mock.timers.tick(60 * 60 * 1000);
  assert.deepEqual(lifecycle.refreshes, [true, true, false]);
  f.emit('window.storage', {key: 'v2.prefs'});
  f.emit('window.storage', {key: 'v2.library.watchlist'});
  f.emit('window.storage', {key: 'v2.ui.title'});
  f.emit('window.storage', {key: null});
  assert.equal(lifecycle.invalidations, 3);
  assert.equal(await f.web.alertPermissionStatus(), 'undetermined');
  assert.equal(await f.web.requestAlertPermission(), true);
  assert.equal(f.permissionRequests(), 1);
  f.setPermission('denied');
  assert.equal(await f.web.requestAlertPermission(), false);
  assert.equal(f.permissionRequests(), 1);
  assert.equal(f.shown.length, 0);
});

test('server rendering binds nothing, reports alerts unavailable and never prompts', async (t) => {
  const f = fixture(t, {browser: false});
  assert.equal(await f.web.alertPermissionStatus(), 'unavailable');
  assert.equal(await f.web.hasAlertPermission(), false);
  assert.equal(await f.web.requestAlertPermission(), false);
  assert.equal(f.web.bindAlertLifecycle({refresh() {}, invalidate() {}, sync() {}}), null);
  assert.equal(f.web.sendAlertSettings({enabled: true, preferences: ALERTS.DEFAULT_ALERT_PREFERENCES}), false);
  await f.web.alertDelivery.schedule(arrivals());
  assert.equal(f.listeners.size, 0);
  assert.equal(f.permissionRequests(), 0);
  await f.web.syncAlertRegistration();
});

test('on desktop the renderer sends v1 settings over the bridge and leaves arrivals to the main process', async (t) => {
  const f = fixture(t, {desktop: true});
  const settings: AlertSettings = {enabled: true, preferences: {...ALERTS.DEFAULT_ALERT_PREFERENCES, quality: null, genre: 'sci-fi'}};
  assert.equal(f.web.sendAlertSettings(settings), true);
  assert.deepEqual(f.calls.find((call) => call[0] === 'desktop.settings')![1], {
    enabled: true, dailyPicks: true, dailyHour: 19, quality: '', minimumRating: 0, genre: 'sci-fi',
    quietHours: false, quietStartHour: 22, quietEndHour: 8, perTitle: false, rendererDailyDelivery: true,
  });
  await f.web.alertDelivery.schedule(arrivals());
  assert.equal(f.shown.length, 0);
  await f.web.alertDelivery.schedule(daily());
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 1);
  f.setPermission('denied');
  f.web.sendAlertSettings(settings);
  assert.equal(f.calls.filter((call) => call[0] === 'desktop.settings').at(-1)![1].rendererDailyDelivery, false);
  f.setPermission('granted');
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  await f.web.alertDelivery.schedule(daily('yify-daily-pick:2026-09-19'));
  t.mock.timers.tick(1000);
  assert.equal(f.shown.length, 1);
});
