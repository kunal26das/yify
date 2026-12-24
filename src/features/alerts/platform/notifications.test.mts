import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AlertContent} from '@/features/alerts/newMovies';
import type {AlertLifecycle} from '@/features/alerts/platform/notifications';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

type PermissionValue = 'granted' | 'denied' | 'undetermined';
type ForegroundListener = (foreground: boolean) => void;
type ResponseListener = (response: NotificationResponse) => void;

interface PermissionResponse {
  status: PermissionValue;
  granted: boolean;
  canAskAgain: boolean;
  ios?: {status: number};
}

interface PendingRequest {
  identifier: string;
  content: {title: string; data?: Record<string, unknown>};
}

interface ScheduledRequest {
  identifier: string;
  content: unknown;
  trigger: unknown;
}

interface NotificationResponse {
  notification: {date: number; request: {identifier: string; content: {data: unknown}}};
}

interface NotificationHandler {
  handleNotification(notification: {request: {content: {data: unknown}}}): Promise<unknown>;
}

interface FixtureOptions {
  permission?: PermissionValue;
  ios?: number;
  restricted?: boolean;
  registered?: boolean;
  os?: string;
  stored?: Record<string, string>;
}

const ALERTS = loadTs<typeof import('@/core/domain/alerts')>('src/core/domain/alerts.ts');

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

function fixture({permission = 'granted', ios, restricted = false, registered = false, os = 'android', stored = {}}: FixtureOptions = {}) {
  const calls: [string, ...unknown[]][] = [];
  const scheduled: ScheduledRequest[] = [];
  const responseListeners = new Set<ResponseListener>();
  const foregroundListeners = new Set<ForegroundListener>();
  const kv = memoryKv(stored);
  let permissions: PermissionResponse = {status: permission, granted: permission === 'granted', canAskAgain: permission !== 'denied', ...(ios ? {ios: {status: ios}} : {})};
  let pending: PendingRequest[] = [];
  let handler: NotificationHandler | null = null;
  let lastResponse: NotificationResponse | null = null;
  let foreground = true;
  let taskRegistered = registered;
  const notifications = {
    AndroidImportance: {DEFAULT: 3},
    IosAuthorizationStatus: {PROVISIONAL: 3, EPHEMERAL: 4},
    PermissionStatus: {GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined'},
    SchedulableTriggerInputTypes: {DATE: 'date'},
    setNotificationHandler(value: NotificationHandler) {
      calls.push(['handler']);
      handler = value;
    },
    async setNotificationChannelAsync(...args: unknown[]) {
      calls.push(['channel', ...args]);
    },
    async getPermissionsAsync() {
      calls.push(['permission.read']);
      return permissions;
    },
    async requestPermissionsAsync(request: unknown) {
      calls.push(['permission.request', request]);
      permissions = {status: 'granted', granted: true, canAskAgain: true};
      return permissions;
    },
    async getAllScheduledNotificationsAsync() {
      return pending;
    },
    async cancelScheduledNotificationAsync(identifier: string) {
      calls.push(['cancel', identifier]);
    },
    async scheduleNotificationAsync(item: ScheduledRequest) {
      calls.push(['schedule', item.identifier]);
      scheduled.push(item);
      return item.identifier;
    },
    addNotificationResponseReceivedListener(listener: ResponseListener) {
      responseListeners.add(listener);
      return {remove: () => responseListeners.delete(listener)};
    },
    getLastNotificationResponse: () => lastResponse,
    clearLastNotificationResponse() {
      calls.push(['clear']);
      lastResponse = null;
    },
  };
  const platform = loadTs<typeof import('@/features/alerts/platform/notifications')>('src/features/alerts/platform/notifications.ts', {
    'expo-notifications': notifications,
    'expo-task-manager': {isTaskRegisteredAsync: async () => taskRegistered},
    'expo-background-task': {
      BackgroundTaskStatus: {Restricted: 1, Available: 2},
      async getStatusAsync() {
        return restricted ? 1 : 2;
      },
      async registerTaskAsync(...args: unknown[]) {
        calls.push(['background.register', ...args]);
        taskRegistered = true;
      },
      async unregisterTaskAsync(...args: unknown[]) {
        calls.push(['background.unregister', ...args]);
        taskRegistered = false;
      },
    },
    'react-native': {Platform: {OS: os}},
    'expo-sqlite/kv-store': kv.module,
    '@/core/platform/appState': {
      isForeground: () => foreground,
      subscribeForeground(listener: ForegroundListener) {
        foregroundListeners.add(listener);
        return () => foregroundListeners.delete(listener);
      },
    },
  });
  return {
    platform, calls, scheduled, kv, responseListeners, foregroundListeners,
    handle: (data: unknown) => handler!.handleNotification({request: {content: {data}}}),
    hasHandler: () => handler !== null,
    setPending: (value: PendingRequest[]) => {
      pending = value;
    },
    setPermissions: (value: PermissionResponse) => {
      permissions = value;
    },
    setForeground: (value: boolean) => {
      foreground = value;
    },
    setLastResponse: (value: NotificationResponse) => {
      lastResponse = value;
    },
    respond: (response: NotificationResponse) => {
      for (const listener of [...responseListeners]) listener(response);
    },
  };
}

function response(identifier: string, data: unknown, date = 1): NotificationResponse {
  return {notification: {date, request: {identifier, content: {data}}}};
}

async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
}

test('turning alerts on creates the v1 channel at runtime, then asks for permission once', async () => {
  const f = fixture({permission: 'undetermined'});
  assert.equal(await f.platform.alertPermissionStatus(), 'undetermined');
  assert.equal(f.calls.some((call) => call[0] === 'permission.request'), false);
  assert.equal(await f.platform.requestAlertPermission(), true);
  const channel = f.calls.findIndex((call) => call[0] === 'channel');
  const request = f.calls.findIndex((call) => call[0] === 'permission.request');
  assert.ok(channel >= 0 && channel < request);
  assert.deepEqual(f.calls[channel].slice(1), ['movie-recommendations', {
    name: 'Movie recommendations', importance: 3, sound: null, enableVibrate: false,
  }]);
  assert.deepEqual(f.calls[request][1], {ios: {allowAlert: true, allowBadge: false, allowSound: false}});
  assert.equal(await f.platform.requestAlertPermission(), true);
  assert.equal(f.calls.filter((call) => call[0] === 'permission.request').length, 1);
});

test('provisional and ephemeral iOS authorization permit delivery without another prompt', async () => {
  for (const status of [3, 4]) {
    const f = fixture({permission: 'undetermined', ios: status, os: 'ios'});
    f.setPermissions({status: 'undetermined', granted: false, canAskAgain: false, ios: {status}});
    assert.equal(await f.platform.alertPermissionStatus(), 'granted');
    assert.equal(await f.platform.requestAlertPermission(), true);
    assert.equal(f.calls.some((call) => call[0] === 'permission.request'), false);
    assert.equal(f.calls.some((call) => call[0] === 'channel'), false);
  }
});

test('a permanently denied permission stays denied without another prompt', async () => {
  const f = fixture({permission: 'denied'});
  assert.equal(await f.platform.requestAlertPermission(), false);
  assert.equal(await f.platform.alertPermissionStatus(), 'denied');
  assert.equal(f.calls.some((call) => call[0] === 'permission.request'), false);
});

test('daily picks stay hidden while the app is open and show in the background, other alerts always show', () => {
  const f = fixture();
  assert.deepEqual(f.platform.alertPresentation({kind: 'daily-pick', movieId: 42}), {
    shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false,
  });
  f.setForeground(false);
  assert.deepEqual(f.platform.alertPresentation({kind: 'daily-pick', movieId: 42}), {
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
  });
  f.setForeground(true);
  assert.equal(f.platform.alertPresentation({movieId: 42}).shouldShowBanner, true);
  assert.equal(f.platform.alertPresentation(undefined).shouldShowBanner, true);
});

test('alerts off and quiet hours hide banners and the shade entry, reading the settings on every call', () => {
  const f = fixture();
  f.setForeground(false);
  const night = new Date(2026, 8, 18, 23);
  f.kv.data.set('v2.alerts', envelope({enabled: false}));
  assert.equal(f.platform.alertPresentation({kind: 'daily-pick', movieId: 42}, night).shouldShowBanner, false);
  f.kv.data.set('v2.alerts', envelope({enabled: true}));
  f.kv.data.set('v2.prefs', envelope({values: {alerts: {...ALERTS.DEFAULT_ALERT_PREFERENCES, quietHours: true, quietStartHour: 22, quietEndHour: 8}}, stamps: {alerts: 2}}));
  const quiet = f.platform.alertPresentation({kind: 'daily-pick', movieId: 42}, night);
  assert.equal(quiet.shouldShowBanner, false);
  assert.equal(quiet.shouldShowList, false);
  assert.equal(f.platform.alertPresentation({movieId: 42}, new Date(2026, 8, 18, 12)).shouldShowBanner, true);
});

test('delivery forwards stable identifiers and silent content on the v1 channel, by DATE or at once', async () => {
  const f = fixture();
  const date = new Date(2026, 8, 19, 19);
  const content: AlertContent = {title: 'Your next movie?', body: 'Arrival', data: {kind: 'daily-pick', movieId: 42, dateKey: '2026-09-19'}};
  await f.platform.alertDelivery.schedule({identifier: 'yify-daily-pick:2026-09-19', date, content});
  assert.deepEqual(f.scheduled, [{
    identifier: 'yify-daily-pick:2026-09-19',
    content: {...content, sound: false},
    trigger: {type: 'date', date, channelId: 'movie-recommendations'},
  }]);
  assert.ok(f.calls.findIndex((call) => call[0] === 'channel') < f.calls.findIndex((call) => call[0] === 'schedule'));
  await f.platform.alertDelivery.cancel('yify-daily-pick:2026-09-19');
  assert.ok(f.calls.some((call) => call[0] === 'cancel' && call[1] === 'yify-daily-pick:2026-09-19'));
  await f.platform.alertDelivery.schedule({identifier: 'yify-new-movies:42', date: null, content: {title: 'New movie added', body: 'Dune', data: {movieId: 42}}});
  assert.deepEqual(f.scheduled[1].trigger, {channelId: 'movie-recommendations'});
});

test('pending requests include the current identifiers and the alerts v1 scheduled, nothing else', async () => {
  const f = fixture();
  f.setPending([
    {identifier: 'yify-daily-pick:2026-09-19', content: {title: 'Your next movie?'}},
    {identifier: 'yify-new-movies:42', content: {title: 'New movie added'}},
    {identifier: 'legacy-single', content: {title: 'New movie added', data: {movieId: 42}}},
    {identifier: 'legacy-batch', content: {title: '4 new movies', data: {count: 4}}},
    {identifier: 'foreign', content: {title: 'Account notice', data: {movieId: 1}}},
    {identifier: 'missing-data', content: {title: 'New movie added'}},
    {identifier: 'invalid-data', content: {title: '3 new movies', data: {count: '3'}}},
    {identifier: 'foreign-prefix', content: {title: 'Your daily reminder', data: {}}},
  ]);
  assert.deepEqual(await f.platform.alertDelivery.pending(), [
    'yify-daily-pick:2026-09-19', 'yify-new-movies:42', 'legacy-single', 'legacy-batch',
  ]);
});

test('the background task is registered every twelve hours while alerts are on and allowed, and removed otherwise', async () => {
  const f = fixture();
  await f.platform.syncAlertRegistration();
  assert.deepEqual(f.calls.filter((call) => call[0].startsWith('background.')), [
    ['background.register', 'yify-new-movies-check', {minimumInterval: 720}],
  ]);
  await f.platform.syncAlertRegistration();
  assert.equal(f.calls.filter((call) => call[0] === 'background.register').length, 1);
  f.kv.data.set('v2.alerts', envelope({enabled: false}));
  await f.platform.syncAlertRegistration();
  assert.deepEqual(f.calls.filter((call) => call[0] === 'background.unregister'), [['background.unregister', 'yify-new-movies-check']]);
  const denied = fixture({permission: 'denied', registered: true});
  await denied.platform.syncAlertRegistration();
  assert.deepEqual(denied.calls.filter((call) => call[0].startsWith('background.')), [['background.unregister', 'yify-new-movies-check']]);
});

test('a v1 device that never wrote a v2 switch keeps its v1 choice for the task', async () => {
  const off = fixture({stored: {'settings:notifications': 'false'}, registered: true});
  await off.platform.syncAlertRegistration();
  assert.deepEqual(off.calls.filter((call) => call[0].startsWith('background.')), [['background.unregister', 'yify-new-movies-check']]);
});

test('restricted background execution keeps local schedules without registering the task', async () => {
  const f = fixture({restricted: true});
  await f.platform.syncAlertRegistration();
  assert.equal(f.calls.some((call) => call[0] === 'background.register'), false);
});

test('the lifecycle binds the handler and one foreground listener, and a return to the app refreshes', async () => {
  const f = fixture();
  const lifecycle: AlertLifecycle & {refreshes: boolean[]; syncs: number} = {refreshes: [], syncs: 0, refresh(active) {
    this.refreshes.push(active);
  }, invalidate() {}, sync() {
    this.syncs += 1;
  }};
  assert.equal(f.platform.bindAlertLifecycle(lifecycle), true);
  assert.equal(f.platform.bindAlertLifecycle(lifecycle), true);
  assert.equal(f.hasHandler(), true);
  assert.equal(f.calls.filter((call) => call[0] === 'handler').length, 1);
  assert.equal(f.foregroundListeners.size, 1);
  for (const listener of f.foregroundListeners) listener(false);
  assert.deepEqual(lifecycle.refreshes, []);
  for (const listener of f.foregroundListeners) listener(true);
  assert.deepEqual(lifecycle.refreshes, [true]);
  assert.equal(lifecycle.syncs, 1);
  f.setForeground(false);
  assert.deepEqual(await f.handle({kind: 'daily-pick', movieId: 1}), {shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false});
  assert.equal(f.platform.sendAlertSettings({enabled: true, preferences: ALERTS.DEFAULT_ALERT_PREFERENCES}), true);
});

test('a tap opens once, including the tap that launched the app', async () => {
  const f = fixture();
  const opened: unknown[] = [];
  f.setLastResponse(response('yify-daily-pick:2026-09-19', {kind: 'daily-pick', movieId: 42}, 10));
  const stop = f.platform.subscribeAlertTaps((data) => opened.push(data));
  await settle();
  assert.deepEqual(opened, [{kind: 'daily-pick', movieId: 42}]);
  assert.ok(f.calls.some((call) => call[0] === 'clear'));
  f.respond(response('yify-daily-pick:2026-09-19', {kind: 'daily-pick', movieId: 42}, 10));
  f.respond(response('yify-new-movies:abc', {count: 3}, 11));
  assert.deepEqual(opened, [{kind: 'daily-pick', movieId: 42}, {count: 3}]);
  stop();
  assert.equal(f.responseListeners.size, 0);
  f.respond(response('yify-new-movies:def', {movieId: 9}, 12));
  assert.equal(opened.length, 2);
});
