import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {AnalyticsEvent} from '@/core/platform/telemetry/events';
import type {OperationDetail, OperationOutcome} from '@/core/platform/telemetry/operations';
import type {AdLoadOutcome} from '@/features/monetization/ads/adFailure';
import type {AdsController, AdsControllerDeps} from '@/features/monetization/ads/adsController';
import type {AdConsentAdapter, AdConsentResult, AdLoadResult, InterstitialGateway, PresentHandlers, PresentResult} from '@/features/monetization/ads/types';
import type {OpenTitleInput} from '@/features/monetization/public/types';
import type {MemoryStore} from '@/features/monetization/testing/memoryStore';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

type Entitlement = ReturnType<AdsControllerDeps['entitlement']>;
type TitleOpenFixture = Omit<OpenTitleInput, 'surface'> & {surface: string};
type OpenTitleFixture = (navigate: () => void, input: TitleOpenFixture) => void;
type AdsControllerModule = Omit<typeof import('@/features/monetization/ads/adsController'), 'createAdsController'> & {
  createAdsController(deps: AdsControllerDeps): Omit<AdsController, 'openTitle'> & {openTitle: OpenTitleFixture};
};

interface HarnessOptions {
  entitlement?: Entitlement;
  promptResolved?: boolean;
  consent?: AdConsentResult;
  platform?: 'android' | 'web';
}

interface Presentation {
  handlers: PresentHandlers;
  resolve: (result: PresentResult) => void;
  reject: (error: unknown) => void;
}

interface FakeGateway extends InterstitialGateway {
  loaded: number | null;
  presents: Presentation[];
  loadListener: ((result: AdLoadResult) => void) | null;
}

interface Metric {
  operation: string;
  outcome: OperationOutcome;
  attributes: OperationDetail['attributes'];
}

const events = {contentId: (type: string, id: number) => `${type}_${id}`};
const {createAdsController, UMP_DELAY_MS, UMP_RECHECK_MS} = loadTs<AdsControllerModule>('src/features/monetization/ads/adsController.ts', {'@/core/platform/telemetry/events': events});
const {createAdSession} = loadTs<typeof import('@/features/monetization/ads/adSession')>('src/features/monetization/ads/adSession.ts');

const MOVIE: TitleOpenFixture = {source: 'tap', surface: 'rail', contentType: 'movie', contentId: 603, title: 'The Matrix', posterPath: '/matrix.jpg'};

function flush() {
  return new Promise((done) => setImmediate(done)).then(() => new Promise((done) => setImmediate(done)));
}

function memoryStore(): MemoryStore {
  const data = new Map<string, string>();
  return {
    data,
    getString: (key) => data.get(key),
    setString: (key, value) => {
      data.set(key, value);
      return true;
    },
    remove: (key) => data.delete(key),
    keys: () => [...data.keys()],
  };
}

function harness(options: HarnessOptions = {}) {
  let now = 1_000_000_000;
  let nextTimer = 1;
  const timers = new Map<unknown, {callback: () => void; ms: number}>();
  const log: string[] = [];
  const tracked: AnalyticsEvent[] = [];
  const metrics: Metric[] = [];
  const entitlementListeners = new Set<() => void>();
  const promptListeners = new Set<() => void>();
  const playerListeners = new Set<() => void>();
  let foregroundListener: (active: boolean) => void = () => undefined;
  let entitlement = options.entitlement ?? 'free';
  let playerOpen = false;
  let promptResolved = options.promptResolved ?? true;
  let online = true;
  let loading = false;
  const gateway: FakeGateway = {
    supported: true,
    loaded: null,
    presents: [],
    loadListener: null,
    ensureInitialized: async () => {
      log.push('init');
      return true;
    },
    preload: () => {
      if (loading || gateway.loaded !== null) return;
      loading = true;
      log.push('preload');
    },
    loadedAt: () => gateway.loaded,
    present: (handlers) => new Promise((resolve, reject) => {
      log.push('present');
      gateway.loaded = null;
      gateway.presents.push({handlers, resolve, reject});
    }),
    discard: () => {
      log.push('discard');
      gateway.loaded = null;
    },
    onLoadResult: (listener) => {
      gateway.loadListener = listener;
      return () => undefined;
    },
  };
  const consent: AdConsentAdapter = {
    supported: true,
    gather: async () => {
      log.push('gather');
      return options.consent ?? {consent: 'can_request', privacyOptionsRequired: false, outcome: 'can_request'};
    },
    showPrivacyOptions: async () => {
      log.push('privacy');
      return {consent: 'denied', privacyOptionsRequired: true, outcome: 'denied'};
    },
  };
  const surface: ({shown: {title: string; posterPath: string | null}} | 'hidden')[] = [];
  const privacy: boolean[] = [];
  const session = createAdSession({storage: memoryStore(), now: () => now});
  const controller = createAdsController({
    platform: options.platform ?? 'android',
    enabled: true,
    gateway,
    consent,
    session,
    now: () => now,
    setTimer: (callback, ms) => {
      const id = nextTimer;
      nextTimer += 1;
      timers.set(id, {callback, ms});
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    isOnline: () => online,
    entitlement: () => entitlement,
    subscribeEntitlement: (listener) => {
      entitlementListeners.add(listener);
      return () => entitlementListeners.delete(listener);
    },
    isPlayerOpen: () => playerOpen,
    subscribePlayerOpen: (listener) => {
      playerListeners.add(listener);
      return () => playerListeners.delete(listener);
    },
    subscribeForeground: (listener) => {
      foregroundListener = listener;
      return () => undefined;
    },
    isConsentPromptResolved: () => promptResolved,
    subscribeConsentPrompt: (listener) => {
      promptListeners.add(listener);
      return () => promptListeners.delete(listener);
    },
    track: (event) => tracked.push(event),
    reportOperation: (operation, outcome, detail) => metrics.push({operation, outcome, attributes: detail?.attributes}),
    showSurface: (value) => surface.push({shown: value}),
    hideSurface: () => surface.push('hidden'),
    setPrivacyRequired: (required) => privacy.push(required),
  });
  const navigations: number[] = [];
  return {
    controller, gateway, log, tracked, metrics, surface, privacy, session, timers, navigations,
    advance: (ms: number) => {
      now += ms;
    },
    now: () => now,
    fire: (ms: number) => {
      for (const [id, timer] of [...timers]) {
        if (timer.ms !== ms) continue;
        timers.delete(id);
        timer.callback();
      }
    },
    tap: (input = MOVIE) => {
      const index = navigations.length;
      controller.openTitle(() => navigations.push(index), input);
    },
    setEntitlement: (value: Entitlement) => {
      entitlement = value;
      for (const listener of entitlementListeners) listener();
    },
    setPlayerOpen: (value: boolean) => {
      playerOpen = value;
      for (const listener of playerListeners) listener();
    },
    resolvePrompt: (notify = true) => {
      promptResolved = true;
      if (notify) for (const listener of promptListeners) listener();
    },
    setOnline: (value: boolean) => {
      online = value;
    },
    foreground: (active: boolean) => foregroundListener(active),
    loaded: () => {
      loading = false;
      gateway.loaded = now;
      gateway.loadListener!({outcome: 'ok', code: 'ok'});
    },
    failLoad: (outcome: AdLoadOutcome, code: string) => {
      loading = false;
      gateway.loadListener!({outcome, code});
    },
  };
}

type Harness = ReturnType<typeof harness>;

async function ready(options?: HarnessOptions) {
  const h = harness(options);
  h.controller.start();
  h.fire(UMP_DELAY_MS);
  await flush();
  return h;
}

function decisions(h: Harness) {
  return h.metrics.filter((metric) => metric.operation === 'ads.decision').map((metric) => metric.attributes!.reason);
}

function pendingTimers(h: Harness): number[] {
  return [...h.timers.values()].map((timer) => timer.ms);
}

function skipped(h: Harness) {
  return h.tracked.filter((event) => event.name === 'ad_skipped').map((event) => event.params.reason);
}

describe('ads controller (C2.6, C2.7)', () => {
  it('starts nothing at launch and gathers UMP consent once, two seconds after start', async () => {
    assert.equal(UMP_DELAY_MS, 2000);
    assert.equal(UMP_RECHECK_MS, 5000);
    const h = harness();
    h.controller.start();
    h.controller.start();
    assert.deepEqual(h.log, []);
    assert.deepEqual(pendingTimers(h), [2000]);
    h.fire(UMP_DELAY_MS);
    await flush();
    assert.deepEqual(h.log, ['gather']);
    assert.equal(h.controller.consent(), 'can_request');
    assert.deepEqual(h.privacy, [false]);
    assert.deepEqual(h.metrics, [{operation: 'ads.consent', outcome: 'ok', attributes: {result: 'can_request'}}]);
    h.setPlayerOpen(false);
    h.controller.reportTrailerState('stopped');
    await flush();
    assert.deepEqual(h.log, ['gather']);
  });

  it('UMP waits while the privacy prompt is unanswered, rechecking every 5 s, and runs once it is answered or deferred', async () => {
    const h = harness({promptResolved: false});
    h.controller.start();
    h.fire(UMP_DELAY_MS);
    await flush();
    assert.deepEqual(h.log, []);
    assert.deepEqual(pendingTimers(h), [5000]);
    for (let check = 0; check < 12; check += 1) {
      h.fire(UMP_RECHECK_MS);
      await flush();
    }
    assert.deepEqual(h.log, []);
    assert.deepEqual(pendingTimers(h), [5000]);
    h.resolvePrompt();
    await flush();
    assert.deepEqual(h.log, ['gather']);
    h.fire(UMP_RECHECK_MS);
    await flush();
    assert.deepEqual(h.log, ['gather']);
    assert.deepEqual(pendingTimers(h), []);
  });

  it('UMP picks up a prompt resolved without a notification at the next 5 s recheck', async () => {
    const h = harness({promptResolved: false});
    h.controller.start();
    h.fire(UMP_DELAY_MS);
    await flush();
    h.resolvePrompt(false);
    await flush();
    assert.deepEqual(h.log, []);
    h.fire(UMP_RECHECK_MS);
    await flush();
    assert.deepEqual(h.log, ['gather']);
    assert.deepEqual(pendingTimers(h), []);
  });

  it('UMP waits for the entitlement to be known as free', async () => {
    const h = harness({entitlement: 'unknown'});
    h.controller.start();
    h.fire(UMP_DELAY_MS);
    await flush();
    assert.deepEqual(h.log, []);
    assert.deepEqual(pendingTimers(h), []);
    h.setEntitlement('unknown');
    await flush();
    assert.deepEqual(h.log, []);
    h.setEntitlement('free');
    await flush();
    assert.deepEqual(h.log, ['gather']);
  });

  it('UMP waits for an open trailer to close', async () => {
    const h = harness();
    h.setPlayerOpen(true);
    h.controller.start();
    h.fire(UMP_DELAY_MS);
    await flush();
    assert.deepEqual(h.log, []);
    h.setPlayerOpen(false);
    await flush();
    assert.deepEqual(h.log, ['gather']);
  });

  it('with the prompt ignored, the deferral at the third title page runs UMP before open 4, which shows the ad', async () => {
    const h = harness({promptResolved: false});
    h.controller.start();
    h.fire(UMP_DELAY_MS);
    await flush();
    for (let open = 0; open < 3; open += 1) h.tap();
    await flush();
    assert.deepEqual(h.log, []);
    assert.deepEqual(h.navigations, [0, 1, 2]);
    h.resolvePrompt();
    await flush();
    assert.deepEqual(h.log, ['gather', 'init', 'preload']);
    h.loaded();
    h.tap();
    h.fire(400);
    assert.equal(h.gateway.presents.length, 1);
    h.gateway.presents[0].resolve('closed');
    await flush();
    assert.deepEqual(h.navigations, [0, 1, 2, 3]);
    assert.deepEqual(decisions(h), ['session_warmup', 'session_warmup', 'session_warmup', 'show']);
  });

  it('a consent error leaves consent unknown and is a configuration metric', async () => {
    const h = await ready({consent: {consent: 'unknown', privacyOptionsRequired: false, outcome: 'error'}});
    assert.equal(h.controller.consent(), 'unknown');
    assert.deepEqual(h.metrics, [{operation: 'ads.consent', outcome: 'configuration', attributes: {result: 'error'}}]);
  });

  it('opens 1-3 navigate at once, preloading starts after the 2nd and the 4th shows the ad after the surface', async () => {
    const h = await ready();
    h.tap();
    await flush();
    assert.deepEqual(h.navigations, [0]);
    assert.deepEqual(h.log, ['gather']);
    h.tap();
    await flush();
    assert.deepEqual(h.log, ['gather', 'init', 'preload']);
    h.loaded();
    h.tap();
    await flush();
    assert.deepEqual(h.navigations, [0, 1, 2]);
    assert.deepEqual(h.log, ['gather', 'init', 'preload']);
    assert.deepEqual(decisions(h), ['session_warmup', 'session_warmup', 'session_warmup']);
    assert.deepEqual(h.tracked.map((event) => event.name), ['select_content', 'select_content', 'select_content']);
    assert.deepEqual(h.tracked[0], {name: 'select_content', params: {content_type: 'movie', content_id: 'movie_603', surface: 'rail'}});

    h.tap();
    assert.deepEqual(h.navigations, [0, 1, 2]);
    assert.deepEqual(h.surface, [{shown: {title: 'The Matrix', posterPath: '/matrix.jpg'}}]);
    assert.deepEqual([...h.timers.values()].map((timer) => timer.ms), [400]);
    h.tap();
    assert.equal(h.tracked.length, 4);
    h.fire(400);
    assert.equal(h.gateway.presents.length, 1);
    h.gateway.presents[0].handlers.onOpened();
    assert.deepEqual(h.tracked.at(-1), {name: 'ad_shown', params: {placement: 'title_open', open_ordinal: 4}});
    assert.equal(h.session.snapshot().lastAdOrdinal, 4);
    assert.deepEqual(h.navigations, [0, 1, 2]);
    h.gateway.presents[0].resolve('closed');
    await flush();
    assert.deepEqual(h.navigations, [0, 1, 2, 3]);
    assert.deepEqual(h.surface.at(-1), 'hidden');
    assert.deepEqual(h.metrics.filter((metric) => metric.operation === 'ads.present'), [{operation: 'ads.present', outcome: 'ok', attributes: {result: 'closed'}}]);
    assert.deepEqual(decisions(h).at(-1), 'show');
  });

  it('after an ad, the next one waits four opens and the three-minute cooldown', async () => {
    const h = await ready();
    for (let open = 0; open < 3; open += 1) h.tap();
    await flush();
    h.loaded();
    h.tap();
    h.fire(400);
    h.gateway.presents[0].handlers.onOpened();
    h.gateway.presents[0].resolve('closed');
    await flush();
    h.tap();
    await flush();
    assert.equal(h.log.filter((entry) => entry === 'preload').length, 1);
    h.tap();
    await flush();
    assert.equal(h.log.filter((entry) => entry === 'preload').length, 2);
    h.loaded();
    h.tap();
    h.tap();
    await flush();
    assert.deepEqual(decisions(h).slice(-4), ['frequency', 'frequency', 'frequency', 'cooldown']);
    h.advance(179_999);
    h.tap();
    assert.equal(decisions(h).at(-1), 'cooldown');
    h.advance(1);
    h.session.reset();
    for (let open = 0; open < 4; open += 1) h.tap();
    assert.equal(decisions(h).at(-1), 'show');
  });

  it('a 2 s open timeout navigates once, discards the ad and tracks show_timeout; a late open is counted', async () => {
    const h = await ready();
    for (let open = 0; open < 3; open += 1) h.tap();
    await flush();
    h.loaded();
    h.tap();
    h.fire(400);
    h.gateway.presents[0].resolve('timeout');
    await flush();
    assert.deepEqual(h.navigations, [0, 1, 2, 3]);
    assert.ok(h.log.includes('discard'));
    assert.deepEqual(h.tracked.at(-1), {name: 'ad_skipped', params: {reason: 'show_timeout'}});
    assert.deepEqual(h.metrics.at(-1), {operation: 'ads.present', outcome: 'timeout', attributes: {result: 'timeout'}});
    h.gateway.presents[0].handlers.onLateOpen();
    assert.deepEqual(h.metrics.at(-1), {operation: 'ads.present', outcome: 'timeout', attributes: {result: 'late_open'}});
    assert.equal(h.session.snapshot().lastAdOrdinal, 4);
    assert.deepEqual(h.navigations, [0, 1, 2, 3]);
  });

  it('a failed or rejected show still navigates exactly once', async () => {
    for (const settle of [(present: Presentation) => present.resolve('failed'), (present: Presentation) => present.reject(new Error('activity gone'))]) {
      const h = await ready();
      for (let open = 0; open < 3; open += 1) h.tap();
      await flush();
      h.loaded();
      h.tap();
      h.fire(400);
      settle(h.gateway.presents[0]);
      await flush();
      assert.deepEqual(h.navigations, [0, 1, 2, 3]);
      assert.deepEqual(h.metrics.at(-1), {operation: 'ads.present', outcome: 'blocked', attributes: {result: 'failed'}});
    }
  });

  it('deep links never show an ad and do not count', async () => {
    const h = await ready();
    for (let open = 0; open < 3; open += 1) h.tap();
    await flush();
    h.loaded();
    h.tap({...MOVIE, source: 'deep_link', surface: 'deep_link'});
    assert.deepEqual(h.navigations, [0, 1, 2, 3]);
    assert.equal(decisions(h).at(-1), 'not_tap');
    assert.equal(h.session.snapshot().openOrdinal, 3);
    assert.deepEqual(h.tracked.at(-1), {name: 'select_content', params: {content_type: 'movie', content_id: 'movie_603', surface: 'deep_link'}});
  });

  it('a trailer request blocks the ad for 30 s and logs a trailer skip', async () => {
    const h = await ready();
    for (let open = 0; open < 3; open += 1) h.tap();
    await flush();
    h.loaded();
    h.controller.reportTrailerState('requested');
    h.controller.reportTrailerState('playing');
    h.tap();
    assert.equal(decisions(h).at(-1), 'trailer');
    assert.deepEqual(h.tracked.at(-1), {name: 'ad_skipped', params: {reason: 'trailer'}});
    h.controller.reportTrailerState('stopped');
    h.advance(29_000);
    h.tap();
    assert.equal(decisions(h).at(-1), 'trailer');
    h.advance(2_000);
    h.tap();
    assert.equal(decisions(h).at(-1), 'show');
    assert.equal(h.gateway.presents.length, 0);
  });

  it('twenty trailer opens while a trailer plays never present an ad', async () => {
    const h = await ready();
    h.loaded();
    h.setPlayerOpen(true);
    h.controller.reportTrailerState('requested');
    for (let open = 0; open < 20; open += 1) h.tap();
    for (const ms of [400]) h.fire(ms);
    await flush();
    assert.equal(h.gateway.presents.length, 0);
    assert.equal(h.navigations.length, 20);
  });

  it('lost opportunities are logged only when pacing allowed an ad', async () => {
    const h = await ready();
    h.controller.reportTrailerState('requested');
    h.tap();
    assert.deepEqual(decisions(h), ['trailer']);
    assert.deepEqual(skipped(h), []);
    h.advance(31_000);
    h.tap();
    h.tap();
    h.controller.reportTrailerState('requested');
    h.tap();
    assert.deepEqual(decisions(h), ['trailer', 'session_warmup', 'session_warmup', 'trailer']);
    assert.deepEqual(skipped(h), ['trailer']);

    const unknown = await ready({entitlement: 'unknown'});
    for (let open = 0; open < 3; open += 1) unknown.tap();
    assert.deepEqual(decisions(unknown), ['entitlement_unknown', 'entitlement_unknown', 'entitlement_unknown']);
    assert.deepEqual(skipped(unknown), []);
    unknown.tap();
    assert.deepEqual(skipped(unknown), ['entitlement_unknown']);
    assert.deepEqual(unknown.log, []);
  });

  it('denied consent is logged from open 4 only, shows the privacy row and never initialises the SDK', async () => {
    const h = await ready({consent: {consent: 'denied', privacyOptionsRequired: true, outcome: 'denied'}});
    for (let open = 0; open < 4; open += 1) h.tap();
    assert.deepEqual(decisions(h), ['session_warmup', 'session_warmup', 'session_warmup', 'consent']);
    assert.deepEqual(h.tracked.filter((event) => event.name === 'ad_skipped'), [{name: 'ad_skipped', params: {reason: 'consent'}}]);
    assert.deepEqual(h.privacy, [true]);
    assert.deepEqual(h.log, ['gather']);
  });

  it('offline and not-loaded skips are logged', async () => {
    const h = await ready();
    for (let open = 0; open < 3; open += 1) h.tap();
    h.gateway.loaded = null;
    h.tap();
    h.setOnline(false);
    h.advance(1);
    h.session.reset();
    for (let open = 0; open < 4; open += 1) h.tap();
    assert.deepEqual(h.tracked.filter((event) => event.name === 'ad_skipped').map((event) => event.params.reason), ['not_loaded', 'offline']);
  });

  it('load failures back off 30, 60 and 120 seconds', async () => {
    const h = await ready();
    h.tap();
    h.tap();
    await flush();
    const delays: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      h.failLoad('no_fill', '3');
      const [timer] = [...h.timers.values()];
      delays.push(timer.ms);
      h.tap();
      await flush();
      h.fire(timer.ms);
      await flush();
    }
    assert.deepEqual(delays, [30_000, 60_000, 120_000, 120_000]);
    assert.equal(h.log.filter((entry) => entry === 'preload').length, 5);
    assert.deepEqual(h.metrics.filter((metric) => metric.operation === 'ads.load')[0], {operation: 'ads.load', outcome: 'no_fill', attributes: {result: 'no_fill', code: '3'}});
    h.failLoad('error', '0');
    assert.deepEqual(h.metrics.at(-1), {operation: 'ads.load', outcome: 'blocked', attributes: {result: 'error', code: '0'}});
  });

  it('Plus discards the ad and never loads again in this process', async () => {
    const h = await ready();
    h.tap();
    h.tap();
    await flush();
    h.loaded();
    h.setEntitlement('plus');
    assert.deepEqual(h.log.slice(-1), ['discard']);
    h.setEntitlement('free');
    h.tap();
    h.tap();
    h.tap();
    await flush();
    assert.equal(h.log.filter((entry) => entry === 'preload').length, 1);
    assert.equal(h.gateway.presents.length, 0);
  });

  it('a Plus member never gathers consent or initialises the SDK', async () => {
    const h = await ready({entitlement: 'plus'});
    for (let open = 0; open < 6; open += 1) h.tap();
    await flush();
    assert.deepEqual(h.log, ['discard']);
    assert.deepEqual(decisions(h), ['plus', 'plus', 'plus', 'plus', 'plus', 'plus']);
    assert.equal(h.tracked.filter((event) => event.name === 'ad_skipped').length, 0);
  });

  it('the privacy options form updates consent and drops a loaded ad when consent is withdrawn', async () => {
    const h = await ready();
    await h.controller.showPrivacyOptions();
    assert.equal(h.controller.consent(), 'denied');
    assert.deepEqual(h.privacy, [false, true]);
    assert.deepEqual(h.log, ['gather', 'privacy', 'discard']);
  });

  it('returning after 30 minutes in the background starts a new warm-up', async () => {
    const h = await ready();
    for (let open = 0; open < 3; open += 1) h.tap();
    h.foreground(false);
    h.advance(1_800_000);
    h.foreground(true);
    assert.equal(h.session.snapshot().openOrdinal, 0);
  });
});

describe('openTitle twins', () => {
  it('Android delegates to the ads controller with the same arguments', () => {
    const calls: [() => void, TitleOpenFixture][] = [];
    const {openTitle} = loadTs<{openTitle: OpenTitleFixture}>('src/features/monetization/platform/openTitle.ts', {
      '../ads/adsRuntime': {adsController: () => ({openTitle: (navigate: () => void, input: TitleOpenFixture) => calls.push([navigate, input])})},
    });
    const navigate = () => undefined;
    openTitle(navigate, MOVIE);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], navigate);
    assert.equal(calls[0][1], MOVIE);
  });

  it('the web tracks select_content and navigates at once, with no ad path', () => {
    const tracked: AnalyticsEvent[] = [];
    const {openTitle} = loadTs<{openTitle: OpenTitleFixture}>('src/features/monetization/platform/openTitle.web.ts', {
      '@/core/platform/telemetry/events': {...events, track: (event: AnalyticsEvent) => tracked.push(event)},
    });
    let navigated = 0;
    openTitle(() => {
      navigated += 1;
    }, MOVIE);
    assert.equal(navigated, 1);
    assert.deepEqual(tracked, [{name: 'select_content', params: {content_type: 'movie', content_id: 'movie_603', surface: 'rail'}}]);
  });
});
