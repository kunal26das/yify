import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

type FirebaseCall = [string, ...unknown[]];

interface FakeWindow {
  location: {origin: string; pathname: string; hostname: string};
  [flag: string]: unknown;
}

const scope = globalThis as {window?: FakeWindow | Window; document?: {cookie: string}; yifyDesktop?: unknown};

function firebaseMock() {
  const calls: FirebaseCall[] = [];
  const record = (name: string) => (...args: unknown[]) => {
    calls.push([name, ...args.slice(1)]);
    return Promise.resolve(undefined);
  };
  return {
    calls,
    module: {
      getAnalytics: () => ({}),
      logEvent: record('logEvent'),
      logScreenView: record('logScreenView'),
      resetAnalyticsData: record('resetAnalyticsData'),
      setAnalyticsCollectionEnabled: record('setAnalyticsCollectionEnabled'),
      setConsent: record('setConsent'),
      setUserProperties: record('setUserProperties'),
    },
  };
}

const flush = async () => {
  for (let index = 0; index < 10; index += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

test('native analytics stays off and resets without consent, and logs only after it is granted', async () => {
  const firebase = firebaseMock();
  const analytics = loadTs<typeof import('@/core/platform/telemetry/analytics')>('src/core/platform/telemetry/analytics.ts', {'@react-native-firebase/analytics': firebase.module});
  analytics.applyAnalyticsConsent(false);
  await flush();
  analytics.logAnalyticsEvent('search', {query_length: 4});
  assert.deepEqual(firebase.calls.map(([name]) => name), ['setAnalyticsCollectionEnabled', 'setConsent', 'resetAnalyticsData']);
  assert.deepEqual(firebase.calls[1][1], {analytics_storage: false, ad_storage: false, ad_user_data: false, ad_personalization: false});
  firebase.calls.length = 0;
  analytics.applyAnalyticsConsent(true);
  await flush();
  assert.equal(analytics.analyticsEnabled(), true);
  analytics.logAnalyticsEvent('search', {query_length: 4});
  analytics.logAnalyticsScreen('home');
  analytics.setAnalyticsUserProperties({plus: 'false'});
  assert.deepEqual(firebase.calls.map(([name]) => name), [
    'setAnalyticsCollectionEnabled', 'setConsent', 'setAnalyticsCollectionEnabled', 'logEvent', 'logScreenView', 'setUserProperties',
  ]);
  assert.deepEqual(firebase.calls[3].slice(1), ['search', {query_length: 4}]);
  assert.deepEqual(firebase.calls[4][1], {screen_name: 'home', screen_class: 'home'});
});

test('web analytics never loads the SDK without consent or for automated browsers', async () => {
  const loaded: string[] = [];
  const mocks = {
    '@/core/platform/firebase/webApp': {getFirebaseMeasurementId: () => 'G-TEST', loadFirebaseApp: async () => {
      loaded.push('app');
      return {options: {}};
    }},
    'firebase/analytics': {isSupported: async () => true, setConsent: () => undefined, initializeAnalytics: () => ({app: {options: {}}}), logEvent: () => loaded.push('event')},
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const cookies: string[] = [];
  scope.window = {location: {origin: 'https://yify.expo.app', pathname: '/', hostname: 'yify.expo.app'}};
  scope.document = {set cookie(value: string) {
    cookies.push(value);
  }};
  try {
    Object.defineProperty(globalThis, 'navigator', {value: {userAgent: 'HeadlessChrome', webdriver: false}, configurable: true});
    const web = loadTs<typeof import('@/core/platform/telemetry/analytics.web')>('src/core/platform/telemetry/analytics.web.ts', mocks);
    web.applyAnalyticsConsent(false);
    await flush();
    assert.ok(cookies.some((cookie) => cookie.startsWith('_ga=;')));
    assert.equal(scope.window['ga-disable-G-TEST'], true);
    web.applyAnalyticsConsent(true);
    await flush();
    assert.deepEqual(loaded, []);
    Object.defineProperty(globalThis, 'navigator', {value: {userAgent: 'Mozilla/5.0', webdriver: false}, configurable: true});
    const human = loadTs<typeof import('@/core/platform/telemetry/analytics.web')>('src/core/platform/telemetry/analytics.web.ts', mocks);
    human.applyAnalyticsConsent(true);
    await flush();
    assert.equal(human.analyticsEnabled(), true);
    assert.equal(scope.window['ga-disable-G-TEST'], false);
    human.logAnalyticsEvent('search', {query_length: 4});
    assert.deepEqual(loaded, ['app', 'event']);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    delete scope.window;
    delete scope.document;
  }
});

test('desktop analytics reports the site origin, never the local server, and marks every hit as desktop', async () => {
  const configs: Record<string, unknown>[] = [];
  const events: [string, Record<string, unknown>][] = [];
  const mocks = {
    '@/core/platform/firebase/webApp': {getFirebaseMeasurementId: () => 'G-TEST', loadFirebaseApp: async () => ({options: {}})},
    'firebase/analytics': {
      isSupported: async () => true,
      setConsent: () => undefined,
      initializeAnalytics: (app: unknown, options: {config: Record<string, unknown>}) => {
        configs.push(options.config);
        return {app: {options: {}}};
      },
      logEvent: (analytics: unknown, name: string, params: Record<string, unknown>) => events.push([name, params]),
    },
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  scope.window = {location: {origin: 'http://127.0.0.1:41783', pathname: '/title/movie/38698-the-matrix-resurrections', hostname: '127.0.0.1'}};
  scope.document = {set cookie(value: string) {}};
  try {
    Object.defineProperty(globalThis, 'navigator', {value: {userAgent: 'Mozilla/5.0 Electron/45.5.0', webdriver: false}, configurable: true});
    scope.yifyDesktop = {isDesktop: true, platform: 'darwin', apiOrigin: 'https://yify.expo.app'};
    const desktop = loadTs<typeof import('@/core/platform/telemetry/analytics.web')>('src/core/platform/telemetry/analytics.web.ts', mocks);
    desktop.applyAnalyticsConsent(true);
    await flush();
    desktop.logAnalyticsEvent('title_open', {type: 'movie'});
    const page = 'https://yify.expo.app/title/movie/38698-the-matrix-resurrections';
    assert.equal(configs[0].page_location, page);
    assert.equal(configs[0].app_platform, 'desktop');
    assert.deepEqual(events, [['title_open', {type: 'movie', page_location: page, page_referrer: '', app_platform: 'desktop'}]]);
    assert.equal(JSON.stringify([configs, events]).includes('127.0.0.1'), false);

    delete scope.yifyDesktop;
    scope.window = {location: {origin: 'https://yify--v2.expo.app', pathname: '/search', hostname: 'yify--v2.expo.app'}};
    const web = loadTs<typeof import('@/core/platform/telemetry/analytics.web')>('src/core/platform/telemetry/analytics.web.ts', mocks);
    web.applyAnalyticsConsent(true);
    await flush();
    web.logAnalyticsEvent('search', {query_length: 4});
    assert.deepEqual(events.at(-1), ['search', {query_length: 4, page_location: 'https://yify--v2.expo.app/search', page_referrer: ''}]);
    assert.equal('app_platform' in configs.at(-1)!, false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    delete scope.yifyDesktop;
    delete scope.window;
    delete scope.document;
  }
});
