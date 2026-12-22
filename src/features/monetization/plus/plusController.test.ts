import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {AnalyticsEvent} from '@/core/platform/telemetry/events';
import type {OperationDetail} from '@/core/platform/telemetry/operations';
import type {V1EntitlementCache} from '@/core/storage/legacyV1';
import type {EntitlementSnapshot, PlusEntitlement} from '../public/types';
import {memoryStore} from '../testing/memoryStore';
import type {PurchasesAdapter} from './adapter';
import {NO_ENTITLEMENT} from './adapter';
import {FREE_ENTITLEMENT, STALE_CACHE_MS} from './entitlementCache';
import type {PlusMode} from './mode';
import {ENSURE_KNOWN_TIMEOUT_MS, PAYWALL_REFRESH_AFTER_MS, createPlusController} from './plusController';
import type {CustomerSnapshot, PlusOffer} from './plusMachine';

const NOW = Date.parse('2026-12-01T00:00:00.000Z');
const ANON = '$RCAnonymousID:device';
const FUTURE = '2099-01-01T00:00:00.000Z';

const MONTHLY: PlusOffer = {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'};
const ANNUAL: PlusOffer = {...MONTHLY, id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', priceMicros: 10_000_000};

function entitlement(active: boolean): EntitlementSnapshot {
  return active ? {...NO_ENTITLEMENT, active: true, productId: 'remove_ads_monthly:p1m', store: 'play_store', expiresAt: FUTURE, willRenew: true} : NO_ENTITLEMENT;
}

function customer(appUserId: string, active = false): CustomerSnapshot {
  return {appUserId, anonymous: appUserId.startsWith('$RCAnonymousID'), entitlement: entitlement(active)};
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return {promise, resolve, reject};
}

async function flush(): Promise<void> {
  for (let round = 0; round < 5; round += 1) await new Promise((done) => setImmediate(done));
}

interface Options {
  mode?: PlusMode;
  hasKey?: boolean;
  uid?: string | null;
  authPending?: boolean;
  cache?: PlusEntitlement;
  v1?: V1EntitlementCache | null;
  consented?: boolean;
  members?: readonly string[];
  adapter?: Partial<PurchasesAdapter>;
}

function harness(options: Options = {}) {
  let now = NOW;
  let nextTimer = 1;
  const timers = new Map<number, {callback: () => void; ms: number}>();
  const idle: (() => void)[] = [];
  const calls: string[] = [];
  const reports: {operation: string; outcome: string; detail?: OperationDetail}[] = [];
  const events: AnalyticsEvent[] = [];
  const plusProperty: boolean[] = [];
  const analyticsIds: (string | null)[] = [];
  const storage = memoryStore(options.cache ? {'plus.entitlement.v1': JSON.stringify(options.cache)} : {});
  let uidListener: (uid: string | null) => void = () => undefined;
  let deletedListener: (uid: string) => Promise<void> | void = () => undefined;
  let consentListener: (analytics: boolean) => void = () => undefined;
  let consented = options.consented ?? true;
  const adapter: PurchasesAdapter = {
    platform: options.mode === undefined || options.mode === 'store' ? 'android' : 'web',
    hasKey: options.hasKey ?? true,
    configure: async () => {
      calls.push('configure');
      return customer(ANON);
    },
    canMakePayments: async () => true,
    identify: async (uid) => {
      calls.push(`identify:${uid}`);
      return {previous: null, customer: customer(uid, options.members?.includes(uid) ?? false)};
    },
    resetIdentity: async () => {
      calls.push('resetIdentity');
      return customer(ANON);
    },
    getCustomer: async (fresh) => {
      calls.push(`getCustomer:${fresh}`);
      return customer(ANON);
    },
    getOffers: async () => {
      calls.push('getOffers');
      return [ANNUAL, MONTHLY];
    },
    purchase: async (offerId) => {
      calls.push(`purchase:${offerId}`);
      return customer(ANON, true);
    },
    restore: async () => {
      calls.push('restore');
      return customer(ANON);
    },
    onCustomerUpdate: () => () => undefined,
    setAnalyticsInstanceId: async (id) => {
      analyticsIds.push(id);
    },
    ...options.adapter,
  };
  const controller = createPlusController({
    mode: options.mode ?? 'store',
    adapter,
    storage,
    now: () => now,
    setTimer: (callback, ms) => {
      const id = nextTimer;
      nextTimer += 1;
      timers.set(id, {callback, ms});
      return id;
    },
    clearTimer: (handle) => {
      timers.delete(handle as number);
    },
    whenIdle: (callback) => {
      idle.push(callback);
    },
    subscribeUid: (listener) => {
      uidListener = listener;
      if (options.authPending !== true) listener(options.uid ?? null);
      return () => undefined;
    },
    onAccountDeleted: (listener) => {
      deletedListener = listener;
      return () => undefined;
    },
    isOnline: () => true,
    track: (event) => {
      events.push(event);
    },
    reportOperation: (operation, outcome, detail) => {
      reports.push({operation, outcome, detail});
    },
    setPlusProperty: (plus) => {
      plusProperty.push(plus);
    },
    analyticsConsented: () => consented,
    subscribeAnalyticsConsent: (listener) => {
      consentListener = listener;
      return () => undefined;
    },
    getAppInstanceId: async () => 'instance-1',
    readV1Entitlement: () => options.v1 ?? null,
  });
  return {
    controller, storage, calls, reports, events, plusProperty, analyticsIds, timers,
    advance: (ms: number) => {
      now += ms;
    },
    runIdle: () => {
      for (const callback of idle.splice(0)) callback();
    },
    fire: (ms: number) => {
      for (const [id, timer] of [...timers]) {
        if (timer.ms !== ms) continue;
        timers.delete(id);
        timer.callback();
      }
    },
    signIn: (uid: string | null) => uidListener(uid),
    deleteAccount: (uid: string) => deletedListener(uid),
    setConsent: (value: boolean) => {
      consented = value;
      consentListener(value);
    },
  };
}

describe('plusController', () => {
  it('boots from an idle callback after start, configures once and reports the call', async () => {
    const h = harness();
    h.controller.start();
    h.controller.start();
    assert.deepEqual(h.calls, []);
    assert.equal(h.controller.status(), 'unknown');
    h.runIdle();
    await flush();
    assert.deepEqual(h.calls, ['configure']);
    assert.equal(h.controller.status(), 'free');
    assert.equal(h.controller.store.get().sdk, 'ready');
    assert.deepEqual(h.reports, [{operation: 'purchases.configure', outcome: 'ok', detail: {attributes: {sdk_code: 'none'}}}]);
    assert.deepEqual(h.plusProperty, [false]);
    assert.deepEqual(h.analyticsIds, ['instance-1']);
    assert.equal(JSON.parse(h.storage.data.get('plus.entitlement.v1') ?? 'null').source, 'cache');
  });

  it('a cached Plus entitlement gates from the first read, before the boot', () => {
    const cache: PlusEntitlement = {...FREE_ENTITLEMENT, ...entitlement(true), status: 'plus', source: 'cache', appUserId: ANON, checkedAt: NOW - 1000};
    const h = harness({cache});
    assert.equal(h.controller.status(), 'plus');
    assert.deepEqual(h.calls, []);
  });

  it('without a key it settles free and never touches the SDK', async () => {
    const h = harness({hasKey: false});
    h.controller.start();
    h.runIdle();
    await flush();
    assert.equal(h.controller.status(), 'free');
    assert.equal(h.controller.store.get().sdk, 'unavailable');
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.reports, []);
    assert.deepEqual(h.analyticsIds, []);
  });

  it('a failed configure reports the SDK code and retries on the backoff timer', async () => {
    let attempts = 0;
    const h = harness({
      adapter: {
        configure: async () => {
          attempts += 1;
          if (attempts === 1) throw Object.assign(new Error('offline'), {code: '10'});
          return customer(ANON);
        },
      },
    });
    h.controller.start();
    h.runIdle();
    await flush();
    assert.equal(h.reports[0].operation, 'purchases.configure');
    assert.equal(h.reports[0].outcome, 'network');
    assert.deepEqual(h.reports[0].detail?.attributes, {sdk_code: '10'});
    assert.deepEqual([...h.timers.values()].map((timer) => timer.ms), [5000]);
    h.fire(5000);
    await flush();
    assert.equal(attempts, 2);
    assert.equal(h.controller.store.get().sdk, 'ready');
  });

  it('a cancelled purchase is a cancelled metric and a cancelled purchase_result', async () => {
    const h = harness({adapter: {purchase: async () => Promise.reject(Object.assign(new Error('cancel'), {code: '1', userCancelled: true}))}});
    const detach = h.controller.attachPaywall();
    await flush();
    h.controller.dispatch({type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'});
    await flush();
    const report = h.reports.find((item) => item.operation === 'purchases.purchase');
    assert.equal(report?.outcome, 'cancelled');
    assert.deepEqual(report?.detail?.attributes, {sdk_code: '1'});
    assert.deepEqual(h.events.at(-1), {name: 'purchase_result', params: {result: 'cancelled', package: 'monthly', error_code: 'cancelled'}});
    assert.deepEqual(h.controller.store.get().flow, {kind: 'idle'});
    detach();
  });

  it('attaching a paywall boots, loads offers once in monthly-first order and refreshes only an old answer', async () => {
    const h = harness();
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['configure', 'getOffers']);
    assert.deepEqual(h.controller.store.get().offers.items.map((offer) => offer.packageType), ['monthly', 'annual']);
    detach();
    detach();
    h.advance(PAYWALL_REFRESH_AFTER_MS + 1);
    const again = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['configure', 'getOffers', 'getCustomer:true']);
    again();
  });

  it('a successful purchase persists Plus and reports granted', async () => {
    const h = harness();
    const detach = h.controller.attachPaywall();
    await flush();
    h.controller.dispatch({type: 'PURCHASE_REQUESTED', offerId: ANNUAL.id, placement: 'list_limit'});
    await flush();
    assert.equal(h.controller.status(), 'plus');
    assert.deepEqual(h.plusProperty, [false, true]);
    assert.equal(JSON.parse(h.storage.data.get('plus.entitlement.v1') ?? 'null').active, true);
    assert.deepEqual(h.events, [
      {name: 'purchase_start', params: {package: 'annual', placement: 'list_limit'}},
      {name: 'purchase_result', params: {result: 'granted', package: 'annual', error_code: 'none'}},
    ]);
    detach();
  });

  it('seeds plus.entitlement.v1 once from the v1 per-uid cache when there is no v2 cache', async () => {
    const h = harness({uid: 'uid-a', v1: {adsRemoved: true, expiresAt: null}, adapter: {configure: () => new Promise(() => undefined)}});
    h.controller.start();
    h.runIdle();
    await flush();
    const seeded = JSON.parse(h.storage.data.get('plus.entitlement.v1') ?? 'null');
    assert.equal(seeded.appUserId, 'uid-a');
    assert.equal(seeded.status, 'plus');
    assert.equal(h.controller.status(), 'plus');
    const cache: PlusEntitlement = {...FREE_ENTITLEMENT, source: 'cache', appUserId: 'uid-a', checkedAt: NOW};
    const existing = harness({uid: 'uid-a', cache, v1: {adsRemoved: true, expiresAt: null}, adapter: {configure: () => new Promise(() => undefined)}});
    existing.controller.start();
    existing.runIdle();
    await flush();
    assert.equal(existing.controller.status(), 'free');
  });

  it('account deletion logs RevenueCat out, clears the cache and waits for the reset', async () => {
    const reset = deferred<CustomerSnapshot>();
    const h = harness({uid: 'uid-a', adapter: {resetIdentity: () => reset.promise}});
    h.controller.start();
    h.runIdle();
    await flush();
    let finished = false;
    const pending = Promise.resolve(h.deleteAccount('uid-a')).then(() => {
      finished = true;
    });
    await flush();
    assert.equal(h.storage.data.has('plus.entitlement.v1'), false);
    assert.equal(h.controller.status(), 'free');
    assert.equal(finished, false);
    reset.resolve(customer(ANON));
    await pending;
    assert.equal(finished, true);
  });

  it('analytics linking follows consent', async () => {
    const h = harness({consented: false});
    h.controller.start();
    h.runIdle();
    await flush();
    h.setConsent(true);
    await flush();
    assert.deepEqual(h.analyticsIds, [null, 'instance-1']);
  });
});

describe('plusController on the web', () => {
  it('a signed-out visitor never loads the SDK, even with a paywall or a gate', async () => {
    const h = harness({mode: 'play_link'});
    h.controller.start();
    h.runIdle();
    const detach = h.controller.attachPaywall();
    assert.equal(await h.controller.ensureKnown(), 'free');
    await flush();
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.reports, []);
    detach();
  });

  it('a signed-in visitor loads the SDK only when a surface or gate asks', async () => {
    const h = harness({mode: 'play_link', uid: 'uid-a'});
    h.controller.start();
    h.runIdle();
    await flush();
    assert.deepEqual(h.calls, []);
    assert.equal(h.controller.status(), 'unknown');
    assert.equal(await h.controller.ensureKnown(), 'free');
    assert.deepEqual(h.calls, ['identify:uid-a']);
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    detach();
    h.advance(PAYWALL_REFRESH_AFTER_MS + 1);
    const later = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getCustomer:true']);
    later();
  });

  it('signing in while a Plus surface is open identifies the member at once', async () => {
    const h = harness({mode: 'play_link', members: ['uid-a']});
    h.controller.start();
    h.runIdle();
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, []);
    assert.equal(h.controller.status(), 'free');
    h.signIn('uid-a');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    assert.equal(h.controller.store.get().sdk, 'ready');
    assert.equal(h.controller.status(), 'plus');
    h.signIn(null);
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    assert.equal(h.controller.status(), 'free');
    h.signIn('uid-a');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'identify:uid-a']);
    assert.equal(h.controller.status(), 'plus');
    detach();
  });

  it('a Plus surface opened before the controller starts identifies a signed-in visitor once, after the boot', async () => {
    const h = harness({mode: 'play_link', uid: 'uid-a', members: ['uid-a']});
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    assert.equal(h.controller.status(), 'plus');
    detach();
  });

  it('switching accounts while a Plus surface is open identifies the new account, and only then', async () => {
    const h = harness({mode: 'play_link', uid: 'uid-a', members: ['uid-b']});
    h.controller.start();
    h.runIdle();
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    assert.equal(h.controller.status(), 'free');
    h.signIn('uid-b');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'identify:uid-b']);
    assert.equal(h.controller.status(), 'plus');
    detach();
    h.signIn('uid-c');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'identify:uid-b']);
    assert.equal(h.controller.status(), 'unknown');
  });

  it('an account switch during a slow identify drops the old answer and identifies the new account', async () => {
    const first = deferred<{previous: CustomerSnapshot | null; customer: CustomerSnapshot}>();
    const calls: string[] = [];
    const h = harness({
      mode: 'play_link',
      uid: 'uid-a',
      adapter: {
        identify: (uid) => {
          calls.push(uid);
          return uid === 'uid-a' ? first.promise : Promise.resolve({previous: null, customer: customer(uid, true)});
        },
      },
    });
    h.controller.start();
    h.runIdle();
    const detach = h.controller.attachPaywall();
    await flush();
    h.signIn('uid-b');
    await flush();
    assert.deepEqual(calls, ['uid-a', 'uid-b']);
    assert.equal(h.controller.status(), 'plus');
    first.resolve({previous: null, customer: customer('uid-a')});
    await flush();
    assert.equal(h.controller.store.get().identity.active, 'uid-b');
    assert.equal(h.controller.status(), 'plus');
    detach();
  });

  it('ensureKnown answers free after five seconds when the SDK does not', async () => {
    const h = harness({mode: 'play_link', uid: 'uid-a', adapter: {identify: () => new Promise(() => undefined)}});
    const answer = h.controller.ensureKnown();
    await flush();
    assert.ok([...h.timers.values()].some((timer) => timer.ms === ENSURE_KNOWN_TIMEOUT_MS));
    h.fire(ENSURE_KNOWN_TIMEOUT_MS);
    assert.equal(await answer, 'free');
  });

  it('a matching cache older than 24 hours is refreshed once per load after the boot', async () => {
    const cache: PlusEntitlement = {...FREE_ENTITLEMENT, ...entitlement(true), status: 'plus', source: 'cache', appUserId: 'uid-a', checkedAt: NOW - STALE_CACHE_MS - 1};
    const h = harness({mode: 'play_link', uid: 'uid-a', cache});
    h.controller.start();
    assert.deepEqual(h.calls, []);
    h.runIdle();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    h.signIn(null);
    h.signIn('uid-a');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
  });

  it('a cached entitlement gates from the first read while the stored session loads, and its own account keeps it', async () => {
    const cache: PlusEntitlement = {...FREE_ENTITLEMENT, ...entitlement(true), status: 'plus', source: 'cache', appUserId: 'uid-a', checkedAt: NOW - 1000};
    for (const hasKey of [true, false]) {
      const h = harness({mode: 'play_link', authPending: true, hasKey, cache});
      assert.equal(h.controller.status(), 'plus');
      h.controller.start();
      h.runIdle();
      await flush();
      assert.equal(h.controller.status(), 'plus');
      assert.equal(await h.controller.ensureKnown(), 'plus');
      assert.deepEqual(h.plusProperty, [true]);
      h.signIn('uid-a');
      await flush();
      assert.equal(h.controller.status(), 'plus');
      assert.deepEqual(h.calls, []);
      assert.ok(h.storage.data.has('plus.entitlement.v1'));
    }
  });

  it('a cached entitlement yields to the account that signs in: unknown for another uid, free and cleared when signed out', async () => {
    const cache: PlusEntitlement = {...FREE_ENTITLEMENT, ...entitlement(true), status: 'plus', source: 'cache', appUserId: 'uid-a', checkedAt: NOW - 1000};
    const other = harness({mode: 'play_link', authPending: true, cache});
    other.controller.start();
    other.runIdle();
    other.signIn('uid-b');
    assert.equal(other.controller.status(), 'unknown');
    const signedOut = harness({mode: 'play_link', uid: null, cache});
    assert.equal(signedOut.controller.status(), 'plus');
    signedOut.controller.start();
    assert.equal(signedOut.controller.status(), 'free');
    assert.equal(signedOut.storage.data.has('plus.entitlement.v1'), false);
    signedOut.runIdle();
    await flush();
    assert.equal(signedOut.controller.status(), 'free');
    assert.deepEqual(signedOut.calls, []);
  });

  it('a fresh matching cache gates without loading the SDK', async () => {
    const cache: PlusEntitlement = {...FREE_ENTITLEMENT, ...entitlement(true), status: 'plus', source: 'cache', appUserId: 'uid-a', checkedAt: NOW - 1000};
    const h = harness({mode: 'play_link', uid: 'uid-a', cache});
    h.controller.start();
    h.runIdle();
    await flush();
    assert.equal(h.controller.status(), 'plus');
    assert.equal(await h.controller.ensureKnown(), 'plus');
    assert.deepEqual(h.calls, []);
  });
});
