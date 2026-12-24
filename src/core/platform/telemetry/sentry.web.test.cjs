const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');
const pkg = require('../../../../package.json');
const brand = require('../../../../config/brand.json');

function browserMock() {
  const calls = {init: [], capture: [], count: []};
  const integration = (name) => (options) => ({name, options});
  return {
    calls,
    module: {
      init: (options) => calls.init.push(options),
      captureException: (...args) => calls.capture.push(args),
      addBreadcrumb: () => undefined,
      metrics: {count: (...args) => calls.count.push(args)},
      breadcrumbsIntegration: integration('Breadcrumbs'),
      globalHandlersIntegration: integration('GlobalHandlers'),
      linkedErrorsIntegration: integration('LinkedErrors'),
      dedupeIntegration: integration('Dedupe'),
      httpContextIntegration: integration('HttpContext'),
      eventFiltersIntegration: integration('EventFilters'),
    },
  };
}

function fakeWindow(hostname) {
  const listeners = new Map();
  const idle = [];
  return {
    listeners,
    idle,
    location: {hostname},
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
    requestIdleCallback: (callback, options) => idle.push([callback, options]),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  delete globalThis.window;
  delete globalThis.__DEV__;
  delete globalThis.yifyDesktop;
  delete globalThis.SENTRY_RELEASE;
});

test('web buffers early errors, loads Sentry when idle and replays the buffer', async () => {
  globalThis.__DEV__ = false;
  globalThis.window = fakeWindow('yify--v2.expo.app');
  const browser = browserMock();
  const sentry = loadTs('src/core/platform/telemetry/sentry.web.ts', {'@sentry/browser': browser.module});
  assert.ok(globalThis.window.listeners.has('error'));
  assert.ok(globalThis.window.listeners.has('unhandledrejection'));
  assert.equal(globalThis.window.idle[0][1].timeout, 3000);
  sentry.reportError(new Error('early'), {boundary: 'root'});
  globalThis.window.listeners.get('error')({error: new Error('window')});
  await flush();
  await flush();
  assert.equal(browser.calls.init.length, 1);
  const options = browser.calls.init[0];
  assert.equal(options.environment, 'preview');
  assert.equal(options.release, `yify@${pkg.version}`);
  assert.equal(options.defaultIntegrations, false);
  assert.equal(options.tracesSampleRate, 0);
  assert.equal(options.enableMetrics, true);
  assert.deepEqual(options.integrations.map((item) => item.name), ['Breadcrumbs', 'GlobalHandlers', 'LinkedErrors', 'Dedupe', 'HttpContext', 'EventFilters', 'YifyTelemetryConsent']);
  assert.deepEqual(options.integrations[0].options, {console: false, dom: false});
  assert.deepEqual(options.initialScope, {tags: {platform: 'web'}});
  assert.equal(options.beforeSend({message: 'x'}, {originalException: {stack: 'at chrome-extension://abc/x.js:1:1'}}), null);
  assert.deepEqual(options.beforeSend({message: 'x', request: {url: 'https://yify--v2.expo.app/title/movie/38698?q=a', method: 'GET'}}, {}).request, {url: 'https://yify--v2.expo.app', method: 'GET'});
  assert.deepEqual(browser.calls.capture.map(([error, context]) => [error.message, context.tags]), [['early', {boundary: 'root'}], ['window', {}]]);
  assert.equal(globalThis.window.listeners.has('error'), false);
  sentry.reportError(new Error('late'));
  assert.equal(browser.calls.capture.length, 3);
  sentry.sentryCount('yify.operation', {operation: 'api.home'});
  assert.equal(browser.calls.count.length, 1);
  assert.equal(sentry.TELEMETRY_PLATFORM, 'web');
});

test('production is only the canonical host, and nothing loads during server rendering or development', async () => {
  globalThis.__DEV__ = false;
  globalThis.window = fakeWindow('yify.expo.app');
  const browser = browserMock();
  const sentry = loadTs('src/core/platform/telemetry/sentry.web.ts', {'@sentry/browser': browser.module});
  await sentry.loadSentry();
  assert.equal(browser.calls.init[0].environment, 'production');
  delete globalThis.window;
  const server = browserMock();
  const rendered = loadTs('src/core/platform/telemetry/sentry.web.ts', {'@sentry/browser': server.module});
  assert.equal(await rendered.loadSentry(), null);
  globalThis.__DEV__ = true;
  globalThis.window = fakeWindow('localhost');
  const dev = browserMock();
  const local = loadTs('src/core/platform/telemetry/sentry.web.ts', {'@sentry/browser': dev.module});
  assert.equal(globalThis.window.listeners.size, 0);
  local.reportError(new Error('dev'));
  await flush();
  assert.equal(dev.calls.init.length, 0);
});

test('the desktop app reports as desktop, takes its environment from the API origin and never sends the local page URL', async () => {
  globalThis.__DEV__ = false;
  globalThis.window = fakeWindow('127.0.0.1');
  globalThis.yifyDesktop = {isDesktop: true, platform: 'darwin', apiOrigin: 'https://yify.expo.app'};
  const browser = browserMock();
  const sentry = loadTs('src/core/platform/telemetry/sentry.web.ts', {'@sentry/browser': browser.module});
  assert.equal(sentry.TELEMETRY_PLATFORM, 'desktop');
  await sentry.loadSentry();
  const options = browser.calls.init[0];
  assert.equal(options.environment, 'production');
  assert.deepEqual(options.initialScope, {tags: {platform: 'desktop'}});
  assert.deepEqual(options.integrations.map((item) => item.name), ['Breadcrumbs', 'GlobalHandlers', 'LinkedErrors', 'Dedupe', 'EventFilters', 'YifyTelemetryConsent']);
  const sent = options.beforeSend({
    message: 'Failed to load http://127.0.0.1:41783/title/movie/38698',
    request: {url: 'http://127.0.0.1:41783/title/movie/38698', method: 'GET', headers: {Referer: 'http://127.0.0.1:41783/'}},
    tags: {platform: 'desktop', route: 'title'},
  }, {});
  assert.equal(sent.request, undefined);
  assert.deepEqual(sent.tags, {platform: 'desktop', route: 'title'});
  assert.equal(sent.message, 'Failed to load http://127.0.0.1:41783');

  globalThis.yifyDesktop = {isDesktop: true, platform: 'darwin', apiOrigin: 'http://127.0.0.1:8790'};
  const local = browserMock();
  await loadTs('src/core/platform/telemetry/sentry.web.ts', {'@sentry/browser': local.module}).loadSentry();
  assert.equal(local.calls.init[0].environment, 'preview');
  globalThis.yifyDesktop = {isDesktop: true, platform: 'linux', apiOrigin: 'ftp://example.com'};
  const invalid = browserMock();
  await loadTs('src/core/platform/telemetry/sentry.web.ts', {'@sentry/browser': invalid.module}).loadSentry();
  assert.equal(invalid.calls.init[0].environment, 'preview');
});

test('web events carry the release yify@<package version>, which the SDK cannot read from the release Metro injects', async () => {
  globalThis.__DEV__ = false;
  globalThis.window = fakeWindow('yify.expo.app');
  globalThis.SENTRY_RELEASE = {name: brand.appName, version: pkg.version};
  const real = require('@sentry/browser');
  const sent = [];
  const transport = () => ({send: async (envelope) => { sent.push(envelope); return {}; }, flush: async () => true});
  const browser = {...real, init: (options) => real.init({...options, transport})};
  const sentry = loadTs('src/core/platform/telemetry/sentry.web.ts', {'@sentry/browser': browser});
  assert.notEqual(await sentry.loadSentry(), null);
  sentry.reportError(new Error('release probe'), {boundary: 'root'});
  for (let attempt = 0; attempt < 50 && sent.length === 0; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  const events = sent.flatMap(([, items]) => items).filter(([header]) => header.type === 'event').map(([, event]) => event);
  assert.equal(events.length, 1);
  assert.equal(events[0].release, `yify@${pkg.version}`);
  assert.equal(events[0].environment, 'production');
  assert.deepEqual(events[0].tags, {platform: 'web', boundary: 'root'});
  await real.close();
  real.init({dsn: 'https://0@o0.ingest.sentry.io/0', defaultIntegrations: false, transport});
  assert.equal(real.getClient().getOptions().release, undefined);
  await real.close();
});
