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
import {purchaseError} from './purchaseErrors';

const NOW = Date.parse('2026-12-01T00:00:00.000Z');
const FUTURE = '2099-01-01T00:00:00.000Z';

const MONTHLY: PlusOffer = {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'};
const ANNUAL: PlusOffer = {...MONTHLY, id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', priceMicros: 10_000_000};

function entitlement(active: boolean): EntitlementSnapshot {
  return active ? {...NO_ENTITLEMENT, active: true, productId: 'remove_ads_monthly_web', store: 'rc_billing', expiresAt: FUTURE, willRenew: true} : NO_ENTITLEMENT;
}

function customer(appUserId: string, active = false): CustomerSnapshot {
  return {appUserId, entitlement: entitlement(active)};
}

function cached(appUserId: string, active: boolean, checkedAt: number): PlusEntitlement {
  return {...FREE_ENTITLEMENT, ...entitlement(active), status: active ? 'plus' : 'free', source: 'cache', appUserId, checkedAt};
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return {promise, resolve};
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
  const members = new Set(options.members ?? []);
  const storage = memoryStore(options.cache ? {'plus.entitlement.v1': JSON.stringify(options.cache)} : {});
  let identified: string | null = null;
  let uidListener: (uid: string | null) => void = () => undefined;
  let deletedListener: (uid: string) => Promise<void> | void = () => undefined;
  let returnListener: (() => void) | null = null;
  const read = (): CustomerSnapshot => customer(identified ?? '', identified !== null && members.has(identified));
  const adapter: PurchasesAdapter = {
    hasKey: options.hasKey ?? true,
    identify: async (uid) => {
      calls.push(`identify:${uid}`);
      identified = uid;
      return read();
    },
    getCustomer: async () => {
      calls.push('getCustomer');
      return read();
    },
    getOffers: async () => {
      calls.push('getOffers');
      return [ANNUAL, MONTHLY];
    },
    purchase: async (offerId) => {
      calls.push(`purchase:${offerId}`);
      if (identified !== null) members.add(identified);
      return read();
    },
    restore: async () => {
      calls.push('restore');
      return read();
    },
    ...options.adapter,
  };
  const controller = createPlusController({
    mode: options.mode ?? 'web_link',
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
    subscribeReturn: (listener) => {
      returnListener = listener;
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
    readV1Entitlement: () => options.v1 ?? null,
  });
  return {
    controller, storage, calls, reports, events, plusProperty, timers,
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
    subscribeOnWebsite: (uid: string) => {
      members.add(uid);
    },
    watchesReturn: () => returnListener !== null,
    returnToApp: () => returnListener?.(),
  };
}

describe('plusController in the Android and desktop apps', () => {
  it('boots from an idle callback after start and reads the signed-in account once', async () => {
    const h = harness({uid: 'uid-a'});
    h.controller.start();
    h.controller.start();
    assert.deepEqual(h.calls, []);
    assert.equal(h.controller.status(), 'unknown');
    h.runIdle();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    assert.equal(h.controller.status(), 'free');
    assert.equal(h.controller.store.get().sdk, 'ready');
    assert.deepEqual(h.reports, [{operation: 'purchases.identify', outcome: 'ok', detail: {attributes: {sdk_code: 'none'}}}]);
    assert.deepEqual(h.plusProperty, [false]);
    assert.equal(JSON.parse(h.storage.data.get('plus.entitlement.v1') ?? 'null').source, 'cache');
  });

  it('an account entitlement unlocks Plus in the app without any purchase call', async () => {
    const h = harness({uid: 'uid-a', members: ['uid-a']});
    const detach = h.controller.attachPaywall();
    await flush();
    assert.equal(h.controller.status(), 'plus');
    assert.equal(await h.controller.ensureKnown(), 'plus');
    h.controller.dispatch({type: 'OFFERS_REQUESTED'});
    h.controller.dispatch({type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'});
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    assert.deepEqual(h.plusProperty, [true]);
    assert.equal(JSON.parse(h.storage.data.get('plus.entitlement.v1') ?? 'null').status, 'plus');
    assert.deepEqual(h.events, []);
    assert.deepEqual(h.reports.map((report) => report.operation), ['purchases.identify']);
    detach();
  });

  it('a signed-out app settles free and never reads RevenueCat', async () => {
    const h = harness({uid: null});
    h.controller.start();
    h.runIdle();
    const detach = h.controller.attachPaywall();
    assert.equal(await h.controller.ensureKnown(), 'free');
    await flush();
    assert.equal(h.controller.status(), 'free');
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.reports, []);
    assert.deepEqual(h.plusProperty, [false]);
    detach();
  });

  it('without a key it settles free and never reads RevenueCat', async () => {
    const h = harness({uid: 'uid-a', hasKey: false});
    h.controller.start();
    h.runIdle();
    await flush();
    assert.equal(h.controller.status(), 'free');
    assert.equal(h.controller.store.get().sdk, 'unavailable');
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.reports, []);
  });

  it('opening the website checkout is recorded, and coming back re-reads the account and thanks a new member', async () => {
    const h = harness({uid: 'uid-a'});
    const detach = h.controller.attachPaywall();
    await flush();
    assert.equal(h.controller.status(), 'free');
    h.controller.dispatch({type: 'CHECKOUT_OPENED', placement: 'list_limit'});
    assert.deepEqual(h.controller.store.get().flow, {kind: 'awaiting_checkout'});
    assert.deepEqual(h.events, [{name: 'web_checkout_open', params: {placement: 'list_limit'}}]);
    h.subscribeOnWebsite('uid-a');
    h.returnToApp();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getCustomer']);
    assert.equal(h.controller.status(), 'plus');
    assert.deepEqual(h.controller.store.get().flow, {kind: 'idle'});
    assert.equal(h.controller.store.get().message, 'thanks');
    assert.deepEqual(h.plusProperty, [false, true]);
    h.returnToApp();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getCustomer']);
    detach();
  });

  it('coming back reads the account only while a checkout is open, and keeps waiting until Plus arrives', async () => {
    const h = harness({uid: 'uid-a'});
    h.controller.start();
    h.runIdle();
    await flush();
    h.returnToApp();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    h.controller.dispatch({type: 'CHECKOUT_OPENED', placement: 'you_card'});
    h.returnToApp();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getCustomer']);
    assert.equal(h.controller.status(), 'free');
    assert.deepEqual(h.controller.store.get().flow, {kind: 'awaiting_checkout'});
    assert.equal(h.controller.store.get().message, null);
    h.subscribeOnWebsite('uid-a');
    h.returnToApp();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getCustomer', 'getCustomer']);
    assert.equal(h.controller.status(), 'plus');
  });

  it('only the apps watch for the return from the website', () => {
    const app = harness({uid: 'uid-a'});
    app.controller.start();
    assert.equal(app.watchesReturn(), true);
    const site = harness({mode: 'web_checkout', uid: 'uid-a'});
    site.controller.start();
    assert.equal(site.watchesReturn(), false);
  });

  it('a cached Plus entitlement gates from the first read, and the launch read replaces it', async () => {
    const h = harness({uid: 'uid-a', cache: cached('uid-a', true, NOW - 1000)});
    assert.equal(h.controller.status(), 'plus');
    assert.deepEqual(h.calls, []);
    h.controller.start();
    h.runIdle();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    assert.equal(h.controller.status(), 'free');
    assert.equal(JSON.parse(h.storage.data.get('plus.entitlement.v1') ?? 'null').status, 'free');
  });

  it('a failed read reports the code and retries on the backoff timer', async () => {
    let attempts = 0;
    const h = harness({
      uid: 'uid-a',
      adapter: {
        identify: async (uid) => {
          attempts += 1;
          if (attempts === 1) throw purchaseError('store', '503');
          return customer(uid);
        },
      },
    });
    h.controller.start();
    h.runIdle();
    await flush();
    assert.equal(h.reports[0].operation, 'purchases.identify');
    assert.equal(h.reports[0].outcome, 'store');
    assert.deepEqual(h.reports[0].detail?.attributes, {sdk_code: '503'});
    assert.deepEqual([...h.timers.values()].map((timer) => timer.ms), [5000]);
    h.fire(5000);
    await flush();
    assert.equal(attempts, 2);
    assert.equal(h.controller.store.get().sdk, 'ready');
    assert.equal(h.controller.status(), 'free');
  });

  it('switching accounts reads the new account at once, and signing out clears Plus', async () => {
    const h = harness({uid: 'uid-a', members: ['uid-b']});
    h.controller.start();
    h.runIdle();
    await flush();
    assert.equal(h.controller.status(), 'free');
    h.signIn('uid-b');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'identify:uid-b']);
    assert.equal(h.controller.status(), 'plus');
    h.signIn(null);
    await flush();
    assert.equal(h.controller.status(), 'free');
    assert.equal(h.storage.data.has('plus.entitlement.v1'), false);
    assert.deepEqual(h.calls, ['identify:uid-a', 'identify:uid-b']);
  });

  it('an account switch during a slow read drops the old answer', async () => {
    const first = deferred<CustomerSnapshot>();
    const order: string[] = [];
    const h = harness({
      uid: 'uid-a',
      adapter: {
        identify: (uid) => {
          order.push(uid);
          return uid === 'uid-a' ? first.promise : Promise.resolve(customer(uid, true));
        },
      },
    });
    h.controller.start();
    h.runIdle();
    await flush();
    h.signIn('uid-b');
    await flush();
    assert.deepEqual(order, ['uid-a', 'uid-b']);
    assert.equal(h.controller.status(), 'plus');
    first.resolve(customer('uid-a'));
    await flush();
    assert.equal(h.controller.store.get().identity.active, 'uid-b');
    assert.equal(h.controller.status(), 'plus');
  });

  it('attaching a paywall refreshes only an old answer and never loads plans', async () => {
    const h = harness({uid: 'uid-a'});
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a']);
    detach();
    detach();
    h.advance(PAYWALL_REFRESH_AFTER_MS + 1);
    const again = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getCustomer']);
    assert.equal(h.controller.store.get().offers.status, 'idle');
    again();
  });

  it('ensureKnown answers free after five seconds when RevenueCat does not', async () => {
    const h = harness({uid: 'uid-a', adapter: {identify: () => new Promise(() => undefined)}});
    const answer = h.controller.ensureKnown();
    await flush();
    assert.ok([...h.timers.values()].some((timer) => timer.ms === ENSURE_KNOWN_TIMEOUT_MS));
    h.fire(ENSURE_KNOWN_TIMEOUT_MS);
    assert.equal(await answer, 'free');
  });

  it('seeds plus.entitlement.v1 once from the v1 per-uid cache when there is no v2 cache', async () => {
    const pending = {identify: () => new Promise<CustomerSnapshot>(() => undefined)};
    const h = harness({uid: 'uid-a', v1: {adsRemoved: true, expiresAt: null}, adapter: pending});
    h.controller.start();
    h.runIdle();
    await flush();
    const seeded = JSON.parse(h.storage.data.get('plus.entitlement.v1') ?? 'null');
    assert.equal(seeded.appUserId, 'uid-a');
    assert.equal(seeded.status, 'plus');
    assert.equal(h.controller.status(), 'plus');
    const existing = harness({uid: 'uid-a', cache: cached('uid-a', false, NOW), v1: {adsRemoved: true, expiresAt: null}, adapter: pending});
    existing.controller.start();
    existing.runIdle();
    await flush();
    assert.equal(existing.controller.status(), 'free');
  });

  it('account deletion clears the cache and settles free without another read', async () => {
    const h = harness({uid: 'uid-a', members: ['uid-a']});
    h.controller.start();
    h.runIdle();
    await flush();
    assert.equal(h.controller.status(), 'plus');
    await h.deleteAccount('uid-a');
    await flush();
    assert.equal(h.storage.data.has('plus.entitlement.v1'), false);
    assert.equal(h.controller.status(), 'free');
    assert.deepEqual(h.calls, ['identify:uid-a']);
    assert.deepEqual(h.plusProperty, [true, false]);
  });
});

describe('plusController on the website', () => {
  it('a signed-out visitor never loads the SDK, even with a paywall or a gate', async () => {
    const h = harness({mode: 'web_checkout'});
    h.controller.start();
    h.runIdle();
    const detach = h.controller.attachPaywall();
    assert.equal(await h.controller.ensureKnown(), 'free');
    await flush();
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.reports, []);
    detach();
  });

  it('a signed-in visitor loads the SDK only when a surface or gate asks, and a surface loads the plans', async () => {
    const h = harness({mode: 'web_checkout', uid: 'uid-a'});
    h.controller.start();
    h.runIdle();
    await flush();
    assert.deepEqual(h.calls, []);
    assert.equal(h.controller.status(), 'unknown');
    assert.equal(await h.controller.ensureKnown(), 'free');
    assert.deepEqual(h.calls, ['identify:uid-a']);
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers']);
    assert.deepEqual(h.controller.store.get().offers.items.map((offer) => offer.packageType), ['monthly', 'annual']);
    detach();
    detach();
    h.advance(PAYWALL_REFRESH_AFTER_MS + 1);
    const later = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers', 'getCustomer']);
    later();
  });

  it('signing in while a Plus surface is open identifies the member at once', async () => {
    const h = harness({mode: 'web_checkout', members: ['uid-a']});
    h.controller.start();
    h.runIdle();
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, []);
    assert.equal(h.controller.status(), 'free');
    h.signIn('uid-a');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers']);
    assert.equal(h.controller.store.get().sdk, 'ready');
    assert.equal(h.controller.status(), 'plus');
    h.signIn(null);
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers']);
    assert.equal(h.controller.status(), 'free');
    h.signIn('uid-a');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers', 'identify:uid-a', 'getOffers']);
    assert.equal(h.controller.status(), 'plus');
    detach();
  });

  it('a Plus surface opened before the controller starts identifies a signed-in visitor once, after the boot', async () => {
    const h = harness({mode: 'web_checkout', uid: 'uid-a', members: ['uid-a']});
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers']);
    assert.equal(h.controller.status(), 'plus');
    detach();
  });

  it('switching accounts while a Plus surface is open identifies the new account, and only then', async () => {
    const h = harness({mode: 'web_checkout', uid: 'uid-a', members: ['uid-b']});
    h.controller.start();
    h.runIdle();
    const detach = h.controller.attachPaywall();
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers']);
    assert.equal(h.controller.status(), 'free');
    h.signIn('uid-b');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers', 'identify:uid-b', 'getOffers']);
    assert.equal(h.controller.status(), 'plus');
    detach();
    h.signIn('uid-c');
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers', 'identify:uid-b', 'getOffers']);
    assert.equal(h.controller.status(), 'unknown');
  });

  it('a successful purchase persists Plus and reports granted', async () => {
    const h = harness({mode: 'web_checkout', uid: 'uid-a'});
    const detach = h.controller.attachPaywall();
    await flush();
    h.controller.dispatch({type: 'PURCHASE_REQUESTED', offerId: ANNUAL.id, placement: 'list_limit'});
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers', `purchase:${ANNUAL.id}`]);
    assert.equal(h.controller.status(), 'plus');
    assert.deepEqual(h.plusProperty, [false, true]);
    assert.equal(JSON.parse(h.storage.data.get('plus.entitlement.v1') ?? 'null').active, true);
    assert.deepEqual(h.events, [
      {name: 'purchase_start', params: {package: 'annual', placement: 'list_limit'}},
      {name: 'purchase_result', params: {result: 'granted', package: 'annual', error_code: 'none'}},
    ]);
    detach();
  });

  it('a cancelled checkout is a cancelled metric and a cancelled purchase_result', async () => {
    const h = harness({mode: 'web_checkout', uid: 'uid-a', adapter: {purchase: async () => Promise.reject(Object.assign(new Error('cancel'), {errorCode: 1}))}});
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

  it('restore reads the account again', async () => {
    const h = harness({mode: 'web_checkout', uid: 'uid-a'});
    const detach = h.controller.attachPaywall();
    await flush();
    h.controller.dispatch({type: 'RESTORE_REQUESTED'});
    await flush();
    assert.deepEqual(h.calls, ['identify:uid-a', 'getOffers', 'restore']);
    assert.equal(h.controller.store.get().message, 'restore_none');
    assert.deepEqual(h.events, [{name: 'restore_result', params: {result: 'none', reason: 'user'}}]);
    detach();
  });

  it('a matching cache older than 24 hours is refreshed once per load after the boot', async () => {
    const h = harness({mode: 'web_checkout', uid: 'uid-a', cache: cached('uid-a', true, NOW - STALE_CACHE_MS - 1)});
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
    for (const hasKey of [true, false]) {
      const h = harness({mode: 'web_checkout', authPending: true, hasKey, cache: cached('uid-a', true, NOW - 1000)});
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
    const other = harness({mode: 'web_checkout', authPending: true, cache: cached('uid-a', true, NOW - 1000)});
    other.controller.start();
    other.runIdle();
    other.signIn('uid-b');
    assert.equal(other.controller.status(), 'unknown');
    const signedOut = harness({mode: 'web_checkout', uid: null, cache: cached('uid-a', true, NOW - 1000)});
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
    const h = harness({mode: 'web_checkout', uid: 'uid-a', cache: cached('uid-a', true, NOW - 1000)});
    h.controller.start();
    h.runIdle();
    await flush();
    assert.equal(h.controller.status(), 'plus');
    assert.equal(await h.controller.ensureKnown(), 'plus');
    assert.deepEqual(h.calls, []);
  });

  it('statusOf reads any state on the controller clock, so an entitlement expires on that clock and not the wall clock', () => {
    const expiring = {...cached('uid-a', true, NOW - 1000), expiresAt: new Date(NOW + 60_000).toISOString()};
    const h = harness({mode: 'web_checkout', uid: 'uid-a', cache: expiring});
    const state = h.controller.store.get();
    assert.equal(h.controller.statusOf(state), 'plus');
    assert.equal(h.controller.statusOf(h.controller.store.serverState), 'unknown');
    h.advance(60_000);
    assert.equal(h.controller.statusOf(state), 'free');
    assert.equal(h.controller.status(), 'free');
  });
});
