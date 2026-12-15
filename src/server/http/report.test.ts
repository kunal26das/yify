import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {APP_VERSION} from '@/core/config/app';
import {SENTRY_DSN, SENTRY_ENVELOPE_URL} from '@/core/config/telemetry';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {FetchStub} from '@/server/testing/fetchStub';
import {resetServerState, stubFetch} from '@/server/testing/fetchStub';
import {REPORT_THROTTLE_MS, REPORT_TIMEOUT_MS, reportServerEvent, sentryEnvironment, serverEventEnvelope} from './report';

let fake: FakeClock;
let stub: FetchStub | null = null;

beforeEach(() => {
  resetServerState();
  fake = installFakeClock(Date.UTC(2026, 11, 15, 10, 0, 0));
});

afterEach(() => {
  stub?.restore();
  stub = null;
  fake.restore();
});

test('the envelope has the header, item and event lines of the spec', () => {
  const text = serverEventEnvelope('tmdb_auth', {route: 'title', colo: 'bom', forwardedHost: 'yify.expo.app'},
    '0123456789abcdef0123456789abcdef', Date.UTC(2026, 11, 15, 10, 0, 0));
  const [header, item, event, extra] = text.split('\n');
  assert.equal(extra, undefined);
  assert.deepEqual(JSON.parse(header), {event_id: '0123456789abcdef0123456789abcdef', sent_at: '2026-12-15T10:00:00.000Z', dsn: SENTRY_DSN});
  assert.deepEqual(JSON.parse(item), {type: 'event', length: new TextEncoder().encode(event).length});
  assert.deepEqual(JSON.parse(event), {
    event_id: '0123456789abcdef0123456789abcdef',
    timestamp: '2026-12-15T10:00:00.000Z',
    platform: 'javascript',
    level: 'error',
    logger: 'yify-server',
    environment: 'production',
    release: `yify@${APP_VERSION}`,
    message: {formatted: 'tmdb_auth'},
    tags: {route: 'title', colo: 'bom'},
  });
  assert.equal(sentryEnvironment('YIFY.expo.app'), 'production');
  assert.equal(sentryEnvironment('yify--v2.expo.app'), 'preview');
});

test('one event per kind per minute is posted to the envelope URL with no request data', async () => {
  const bodies: string[] = [];
  stub = stubFetch(async (input) => {
    bodies.push(await input.text());
    return new Response('{}', {status: 200});
  });
  const context = {route: 'home', colo: 'bom', forwardedHost: 'yify--v2.expo.app'};
  assert.equal(await reportServerEvent('internal', context), true);
  assert.equal(await reportServerEvent('internal', context), false);
  assert.equal(await reportServerEvent('tmdb_auth', context), true);
  await fake.advance(REPORT_THROTTLE_MS);
  assert.equal(await reportServerEvent('internal', context), true);
  assert.equal(stub.requests.length, 3);
  const [first] = stub.requests;
  assert.equal(first.url, SENTRY_ENVELOPE_URL);
  assert.equal(first.method, 'POST');
  assert.equal(first.headers.get('content-type'), 'application/x-sentry-envelope');
  assert.equal(first.headers.get('authorization'), null);
  const event = JSON.parse(bodies[0].split('\n')[2]);
  assert.equal(event.environment, 'preview');
  assert.deepEqual(Object.keys(event).sort(), ['environment', 'event_id', 'level', 'logger', 'message', 'platform', 'release', 'tags', 'timestamp']);
  assert.match(event.event_id, /^[0-9a-f]{32}$/);
});

test('local requests without X-Forwarded-Host never report, and a hung ingest gives up after one second', async () => {
  stub = stubFetch((input) => new Promise((_, reject) => {
    input.signal.addEventListener('abort', () => reject(input.signal.reason), {once: true});
  }));
  assert.equal(await reportServerEvent('internal', {route: 'home', colo: null, forwardedHost: null}), false);
  assert.equal(stub.requests.length, 0);
  const pending = reportServerEvent('internal', {route: 'home', colo: null, forwardedHost: 'yify.expo.app'});
  await fake.advance(REPORT_TIMEOUT_MS);
  assert.equal(await pending, false);
  assert.equal(stub.requests.length, 1);
  assert.equal(stub.requests[0].signal.aborted, true);
});
