import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AnalyticsEvent} from '@/core/platform/telemetry/events';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

type FirebaseCall = [string, ...unknown[]];

const scope = globalThis as {window?: {location: {origin: string; pathname: string; hostname: string}}; document?: {cookie: string}};

const RN_FIREBASE_27_2_RESERVED_EVENTS = [
  'ad_activeview', 'ad_click', 'ad_exposure', 'ad_query', 'ad_reward', 'adunit_exposure', 'app_background', 'app_clear_data',
  'app_remove', 'app_store_refund', 'app_store_subscription_cancel', 'app_store_subscription_convert', 'app_store_subscription_renew',
  'app_update', 'app_upgrade', 'dynamic_link_app_open', 'dynamic_link_app_update', 'dynamic_link_first_open', 'error', 'first_open',
  'first_visit', 'in_app_purchase', 'notification_dismiss', 'notification_foreground', 'notification_open', 'notification_receive',
  'os_update', 'session_start', 'session_start_with_rollout', 'user_engagement',
];
const RN_FIREBASE_27_2_RESERVED_PREFIXES = ['firebase_', 'google_', 'ga_'];
const GA4_WEB_RESERVED_EVENTS = [
  'ad_impression', 'app_remove', 'app_store_refund', 'app_store_subscription_cancel', 'app_store_subscription_renew', 'click', 'error',
  'file_download', 'first_open', 'first_visit', 'form_start', 'form_submit', 'in_app_purchase', 'page_view', 'scroll', 'session_start',
  'user_engagement', 'view_complete', 'video_progress', 'video_start', 'view_search_results',
];
const GA4_APP_RESERVED_EVENTS = [
  'ad_activeview', 'ad_click', 'ad_exposure', 'ad_query', 'ad_reward', 'adunit_exposure', 'app_clear_data', 'app_exception', 'app_install',
  'app_remove', 'app_store_refund', 'app_update', 'app_upgrade', 'dynamic_link_app_open', 'dynamic_link_app_update', 'dynamic_link_first_open',
  'error', 'firebase_campaign', 'firebase_in_app_message_action', 'firebase_in_app_message_dismiss', 'firebase_in_app_message_impression',
  'first_open', 'first_visit', 'notification_dismiss', 'notification_foreground', 'notification_open', 'notification_receive',
  'notification_send', 'os_update', 'session_start', 'user_engagement',
];

function analytics() {
  const calls: {events: unknown[][]; screens: unknown[][]; properties: unknown[][]} = {events: [], screens: [], properties: []};
  return {
    calls,
    module: {
      logAnalyticsEvent: (...args: unknown[]) => calls.events.push(args),
      logAnalyticsScreen: (...args: unknown[]) => calls.screens.push(args),
      setAnalyticsUserProperties: (...args: unknown[]) => calls.properties.push(args),
    },
  };
}

test('track forwards the typed event, screen views go through the screen API and properties become strings', async () => {
  const {calls, module} = analytics();
  const events = loadTs<typeof import('@/core/platform/telemetry/events')>('src/core/platform/telemetry/events.ts', {'./analytics': module});
  events.track({name: 'watchlist_add', params: {content_type: 'movie', content_id: events.contentId('movie', 603), surface: 'home'}});
  events.track({name: 'screen_view', params: {screen_name: 'title_movie', screen_class: 'title_movie'}});
  events.trackScreen('home');
  events.setUserProperties({plus: true, signed_in: false});
  events.setUserProperties({});
  assert.deepEqual(calls.events, [['watchlist_add', {content_type: 'movie', content_id: 'movie:603', surface: 'home'}]]);
  assert.deepEqual(calls.screens, [['title_movie'], ['home']]);
  assert.deepEqual(calls.properties, [[{plus: 'true', signed_in: 'false'}]]);
  assert.equal(events.ANALYTICS_EVENT_NAMES.length, 27);
  assert.equal(new Set(events.ANALYTICS_EVENT_NAMES).size, 27);
});

const STAGE_P_EVENTS: AnalyticsEvent[] = [
  {name: 'setting_change', params: {setting: 'notifications', value: 'on'}},
  {name: 'setting_change', params: {setting: 'notifications_daily_hour', value: '21'}},
  {name: 'setting_change', params: {setting: 'notifications_quality', value: 'any'}},
  {name: 'alert_open', params: {alert_kind: 'daily_pick', content_id: 'movie:80691'}},
  {name: 'alert_open', params: {alert_kind: 'new_release'}},
  {name: 'release_tap', params: {content_id: 'movie:38698', quality: '720p', release_type: 'bluray', size: '1.33 GB'}},
  {name: 'release_notice_dismiss', params: {content_id: 'movie:38698'}},
  {name: 'shows_impression', params: {show_count: 3}},
  {name: 'shows_unavailable', params: {}},
];
const STAGE_P_PARAMS = new Set(['setting', 'value', 'alert_kind', 'content_id', 'quality', 'release_type', 'size', 'show_count']);

function firebase() {
  const calls: FirebaseCall[] = [];
  const record = (name: string) => (...args: unknown[]) => {
    calls.push([name, ...args.slice(1)]);
    return Promise.resolve(undefined);
  };
  return {
    calls,
    logged: () => calls.filter(([name]) => name === 'logEvent').map(([, event, params]) => [event, params]),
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

test('the alert, release and shows events are in the closed catalog, without the banned words or personal data', () => {
  const {ANALYTICS_EVENT_NAMES} = loadTs<typeof import('@/core/platform/telemetry/events')>('src/core/platform/telemetry/events.ts', {'./analytics': analytics().module});
  for (const name of ['alert_open', 'release_tap', 'release_notice_dismiss', 'shows_impression', 'shows_unavailable'] as const) assert.ok(ANALYTICS_EVENT_NAMES.includes(name), name);
  assert.equal((ANALYTICS_EVENT_NAMES as readonly string[]).includes('notification_open'), false);
  assert.deepEqual(ANALYTICS_EVENT_NAMES.filter((name) => /torrent|magnet/.test(name)), []);
  for (const event of STAGE_P_EVENTS) {
    assert.ok(ANALYTICS_EVENT_NAMES.includes(event.name), event.name);
    assert.deepEqual(Object.keys(event.params).filter((key) => !STAGE_P_PARAMS.has(key)), [], event.name);
    if ('content_id' in event.params) assert.match(event.params.content_id, /^movie:[1-9]\d*$/);
  }
});

test('alert, release and shows events reach native Firebase only while analytics consent is granted, with exactly their params', async () => {
  const sdk = firebase();
  const gate = loadTs<typeof import('@/core/platform/telemetry/analytics')>('src/core/platform/telemetry/analytics.ts', {'@react-native-firebase/analytics': sdk.module});
  const events = loadTs<typeof import('@/core/platform/telemetry/events')>('src/core/platform/telemetry/events.ts', {'./analytics': gate});
  for (const event of STAGE_P_EVENTS) events.track(event);
  gate.applyAnalyticsConsent(false);
  await flush();
  for (const event of STAGE_P_EVENTS) events.track(event);
  assert.deepEqual(sdk.logged(), []);
  gate.applyAnalyticsConsent(true);
  await flush();
  for (const event of STAGE_P_EVENTS) events.track(event);
  assert.deepEqual(sdk.logged(), STAGE_P_EVENTS.map((event) => [event.name, event.params]));
  gate.applyAnalyticsConsent(false);
  await flush();
  for (const event of STAGE_P_EVENTS) events.track(event);
  assert.equal(sdk.logged().length, STAGE_P_EVENTS.length);
});

test('on the web the same events are dropped without consent and sent with only the page context added once it is granted', async () => {
  const sent: unknown[][] = [];
  const mocks = {
    '@/core/platform/firebase/webApp': {getFirebaseMeasurementId: () => 'G-TEST', loadFirebaseApp: async () => ({options: {}})},
    'firebase/analytics': {
      isSupported: async () => true,
      setConsent: () => undefined,
      initializeAnalytics: () => ({app: {options: {}}}),
      logEvent: (_analytics: unknown, name: string, params: Record<string, unknown>) => sent.push([name, params]),
    },
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  scope.window = {location: {origin: 'https://yify.expo.app', pathname: '/shows', hostname: 'yify.expo.app'}};
  scope.document = {set cookie(value: string) {}};
  try {
    Object.defineProperty(globalThis, 'navigator', {value: {userAgent: 'Mozilla/5.0', webdriver: false}, configurable: true});
    const gate = loadTs<typeof import('@/core/platform/telemetry/analytics.web')>('src/core/platform/telemetry/analytics.web.ts', mocks);
    const events = loadTs<typeof import('@/core/platform/telemetry/events')>('src/core/platform/telemetry/events.ts', {'./analytics': gate});
    gate.applyAnalyticsConsent(false);
    await flush();
    for (const event of STAGE_P_EVENTS) events.track(event);
    assert.deepEqual(sent, []);
    gate.applyAnalyticsConsent(true);
    await flush();
    for (const event of STAGE_P_EVENTS) events.track(event);
    const page = {page_location: 'https://yify.expo.app/shows', page_referrer: ''};
    assert.deepEqual(sent, STAGE_P_EVENTS.map((event) => [event.name, {...event.params, ...page}]));
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    delete scope.window;
    delete scope.document;
  }
});

test('no catalog event uses a name or prefix that RNFirebase rejects or GA4 reserves', () => {
  const {ANALYTICS_EVENT_NAMES} = loadTs<typeof import('@/core/platform/telemetry/events')>('src/core/platform/telemetry/events.ts', {'./analytics': analytics().module});
  const reserved = new Set([...RN_FIREBASE_27_2_RESERVED_EVENTS, ...GA4_WEB_RESERVED_EVENTS, ...GA4_APP_RESERVED_EVENTS]);
  const refused = ANALYTICS_EVENT_NAMES.filter((name) => reserved.has(name)
    || RN_FIREBASE_27_2_RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix))
    || !/^[a-z][a-z0-9_]{0,39}$/.test(name));
  assert.deepEqual(refused, []);
});
