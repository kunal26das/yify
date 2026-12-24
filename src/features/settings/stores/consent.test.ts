import assert from 'node:assert/strict';
import {test} from 'node:test';
import {V2_NOTICE_VERSION} from '@/core/domain/preferences';
import {analyticsConsented, applyTelemetryConsent, consentPermits, consentToken} from '@/core/platform/telemetry/consent';
import type {KeyValueStore} from '@/core/storage/kv';
import type {VisibilityEnvironment} from './consent';
import {createConsentStore, DEFER_AFTER_TITLE_PAGES, DEFER_AFTER_VISIBLE_MS, watchVisibleTime} from './consent';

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

const NOW = Date.parse('2026-12-01T10:00:00.000Z');

function setup(kv = memoryKv()) {
  const applied: boolean[] = [];
  const changes: boolean[] = [];
  const store = createConsentStore({
    kv,
    now: () => NOW,
    applyTelemetryConsent: (analytics) => applied.push(analytics),
    onAnalyticsChange: (analytics) => changes.push(analytics),
  });
  return {kv, store, applied, changes};
}

function v1Record(noticeVersion: string): string {
  return JSON.stringify({v: 1, d: {analytics: true, youtube: true, noticeVersion, decidedAt: '2026-03-01T08:00:00.000Z'}});
}

function fakeVisibility(foreground = true) {
  let now = 0;
  let active = foreground;
  let timer: {at: number; run: () => void} | null = null;
  const listeners = new Set<(value: boolean) => void>();
  const env: VisibilityEnvironment = {
    now: () => now,
    setTimer: (callback, ms) => {
      timer = {at: now + ms, run: callback};
      return timer;
    },
    clearTimer: (handle) => {
      if (timer === handle) timer = null;
    },
    isForeground: () => active,
    subscribeForeground: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    env,
    advance(ms: number) {
      const target = now + ms;
      while (timer !== null && timer.at <= target) {
        const due = timer;
        timer = null;
        now = due.at;
        due.run();
      }
      now = target;
    },
    setForeground(value: boolean) {
      active = value;
      for (const listener of [...listeners]) listener(value);
    },
  };
}

test('a fresh install shows the prompt with analytics off', () => {
  const {store, applied} = setup();
  store.start();
  assert.equal(store.get().analytics, false);
  assert.equal(store.get().decidedAt, null);
  assert.equal(store.isPromptDue(), true);
  assert.equal(store.isResolved(), false);
  assert.deepEqual(applied, [false]);
});

test('a migrated v1 record keeps its choice but shows the prompt once, until answered', () => {
  const kv = memoryKv({'v2.consent': v1Record('2')});
  const first = setup(kv);
  first.store.start();
  assert.deepEqual(first.applied, [true]);
  assert.equal(first.store.isPromptDue(), true);
  first.store.answer(false);
  assert.equal(first.store.isPromptDue(), false);
  const next = setup(kv);
  next.store.start();
  assert.equal(next.store.isPromptDue(), false);
  assert.equal(next.store.get().analytics, false);
  assert.equal(next.store.get().noticeVersion, V2_NOTICE_VERSION);
});

test('an answer records the decision and the notice version and hides the prompt for good', () => {
  const allow = setup();
  allow.store.answer(true);
  assert.deepEqual(allow.store.get(), {analytics: true, youtube: false, noticeVersion: V2_NOTICE_VERSION, decidedAt: '2026-12-01T10:00:00.000Z'});
  assert.deepEqual(allow.applied, [true]);
  assert.deepEqual(allow.changes, [true]);
  const stored = JSON.parse(allow.kv.data.get('v2.consent') ?? 'null');
  assert.equal(stored.d.decidedAt, '2026-12-01T10:00:00.000Z');
  const reloaded = setup(allow.kv);
  assert.equal(reloaded.store.isPromptDue(), false);
  assert.equal(reloaded.store.get().analytics, true);

  const decline = setup();
  decline.store.answer(false);
  assert.equal(decline.store.get().analytics, false);
  assert.equal(decline.store.get().decidedAt, '2026-12-01T10:00:00.000Z');
  assert.equal(decline.store.isPromptDue(), false);
  assert.deepEqual(decline.changes, []);
});

test('60 s of foreground visibility defers the prompt for the session without setting analytics', () => {
  const {kv, store} = setup();
  const visibility = fakeVisibility();
  const stop = watchVisibleTime(store, visibility.env);
  visibility.advance(30_000);
  visibility.setForeground(false);
  visibility.advance(600_000);
  assert.equal(store.isResolved(), false);
  visibility.setForeground(true);
  visibility.advance(DEFER_AFTER_VISIBLE_MS - 30_001);
  assert.equal(store.isResolved(), false);
  visibility.advance(1);
  assert.equal(store.isResolved(), true);
  assert.equal(store.isPromptDue(), false);
  assert.equal(store.get().analytics, false);
  assert.equal(store.get().decidedAt, null);
  assert.equal(kv.data.has('v2.consent'), false);
  stop();
  const nextStart = setup(kv);
  assert.equal(nextStart.store.isPromptDue(), true);
  assert.equal(nextStart.store.isResolved(), false);
});

test('opening the third title page while the card is visible defers it; hidden-card visits do not count', () => {
  const {kv, store} = setup();
  store.observePath('/', true);
  store.observePath('/title/movie-603-the-matrix', true);
  store.observePath('/search', true);
  store.observePath('/title/tv-1399-game-of-thrones', false);
  store.observePath('/title/movie-27205-inception', true);
  assert.equal(store.isResolved(), false);
  store.observePath('/title/movie-27205-inception', true);
  assert.equal(store.isResolved(), false);
  store.observePath('/title/movie-155-the-dark-knight', true);
  assert.equal(DEFER_AFTER_TITLE_PAGES, 3);
  assert.equal(store.isResolved(), true);
  assert.equal(store.get().analytics, false);
  assert.equal(kv.data.has('v2.consent'), false);
  assert.equal(setup(kv).store.isPromptDue(), true);
});

test('a cold start on a title deep link does not count as an opened title page', () => {
  const {store} = setup();
  store.observePath('/title/movie-603-the-matrix', true);
  store.observePath('/title/movie-604-the-matrix-reloaded', true);
  store.observePath('/title/movie-605-the-matrix-revolutions', true);
  assert.equal(store.isResolved(), false);
});

test('the Privacy switch changes analytics consent and telemetry at once; YouTube alone does not touch it', () => {
  const {store, applied, changes} = setup();
  store.start();
  store.set({youtube: false});
  assert.equal(store.get().youtube, false);
  assert.equal(store.get().decidedAt, null);
  store.set({analytics: true});
  store.set({analytics: false});
  assert.deepEqual(applied, [false, true, false]);
  assert.deepEqual(changes, [true, false]);
  assert.equal(store.get().youtube, false);
});

test('allowing and revoking analytics flips the shared telemetry gate used by GA4 and Sentry metrics', () => {
  const kv = memoryKv();
  const store = createConsentStore({kv, now: () => NOW, applyTelemetryConsent});
  store.start();
  assert.equal(analyticsConsented(), false);
  assert.equal(consentToken(), undefined);
  store.set({analytics: true});
  assert.equal(analyticsConsented(), true);
  const token = consentToken();
  assert.equal(typeof token, 'number');
  assert.equal(consentPermits(token), true);
  store.set({analytics: false});
  assert.equal(analyticsConsented(), false);
  assert.equal(consentPermits(token), false);
});

test('a store built without a clock stamps a decision with Date.now when it is made, not when the store is created', (t) => {
  const kv = memoryKv();
  const store = createConsentStore({kv, applyTelemetryConsent: () => undefined});
  t.mock.timers.enable({apis: ['Date'], now: NOW});
  store.answer(true);
  assert.equal(store.get().decidedAt, '2026-12-01T10:00:00.000Z');
  assert.equal(JSON.parse(kv.data.get('v2.consent') ?? 'null').d.decidedAt, '2026-12-01T10:00:00.000Z');
});
