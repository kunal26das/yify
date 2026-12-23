import type {AnalyticsEvent} from '@/core/platform/telemetry/events';
import type {OperationDetail, OperationOutcome} from '@/core/platform/telemetry/operations';
import type {KeyValueStore} from '@/core/storage/kv';
import type {V1EntitlementCache} from '@/core/storage/legacyV1';
import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';
import type {PlusEntitlement, PlusStatus} from '../public/types';
import type {PurchasesAdapter} from './adapter';
import {cacheIsStale, clearEntitlementCache, entitlementFromV1, readEntitlementCache, writeEntitlementCache} from './entitlementCache';
import type {PlusMode} from './mode';
import {orderOffers} from './offers';
import type {PlusEffect, PlusEvent, PlusState, PurchaseError} from './plusMachine';
import {initialPlusState, isIdentified, plusStatusAt, reducePlus} from './plusMachine';
import {normalizePurchaseError, purchaseOutcome} from './purchaseErrors';

export const ENSURE_KNOWN_TIMEOUT_MS = 5000;
export const PAYWALL_REFRESH_AFTER_MS = 600_000;

export interface PlusControllerDeps {
  mode: PlusMode;
  adapter: PurchasesAdapter;
  storage: KeyValueStore;
  now(): number;
  setTimer(callback: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  whenIdle(callback: () => void): void;
  subscribeUid(listener: (uid: string | null) => void): () => void;
  onAccountDeleted(listener: (uid: string) => Promise<void> | void): () => void;
  subscribeReturn(listener: () => void): () => void;
  isOnline(): boolean;
  track(event: AnalyticsEvent): void;
  reportOperation(operation: string, outcome: OperationOutcome, detail?: OperationDetail): void;
  setPlusProperty(plus: boolean): void;
  readV1Entitlement(uid: string): V1EntitlementCache | null;
}

export interface PlusController {
  readonly mode: PlusMode;
  readonly store: Store<PlusState>;
  dispatch(event: PlusEvent): void;
  start(): void;
  boot(): void;
  status(): PlusStatus;
  statusOf(state: PlusState): PlusStatus;
  ensureKnown(): Promise<'free' | 'plus'>;
  attachPaywall(): () => void;
}

type Result<T> = {ok: true; value: T} | {ok: false; error: PurchaseError};

export function createPlusController(deps: PlusControllerDeps): PlusController {
  const store = createStore<PlusState>({
    load: () => initialPlusState(deps.mode, readEntitlementCache(deps.storage), deps.now()),
    serverState: initialPlusState(deps.mode),
  });
  const queue: PlusEvent[] = [];
  let draining = false;
  let started = false;
  let booted = false;
  let staleChecked = false;
  let retryTimer: unknown = null;
  let reportedPlus: boolean | null = null;
  let surfaces = 0;
  let refreshPending = false;

  function statusOf(state: PlusState): PlusStatus {
    return plusStatusAt(state, deps.now());
  }

  function status(): PlusStatus {
    return statusOf(store.get());
  }

  function dispatch(event: PlusEvent): void {
    queue.push(event);
    if (draining) return;
    draining = true;
    try {
      while (queue.length > 0) {
        const next = queue.shift() as PlusEvent;
        const transition = reducePlus(store.get(), next);
        store.set(() => transition.state);
        for (const effect of transition.effects) run(effect);
        settle();
      }
    } finally {
      draining = false;
    }
  }

  function needsIdentity(state: PlusState): boolean {
    if (typeof state.identity.desired !== 'string') return false;
    return state.sdk === 'unconfigured' || (state.sdk === 'ready' && state.identity.active !== state.identity.desired);
  }

  function settle(): void {
    const state = store.get();
    const now = deps.now();
    const current = plusStatusAt(state, now);
    if (current !== 'unknown' && reportedPlus !== (current === 'plus')) {
      reportedPlus = current === 'plus';
      deps.setPlusProperty(reportedPlus);
    }
    if (booted && deps.mode === 'web_link' && needsIdentity(state)) {
      dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'account'});
      return;
    }
    if (booted && !staleChecked && typeof state.identity.desired === 'string') {
      staleChecked = true;
      if (cacheIsStale(state.entitlement, now)) dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'stale_cache'});
    }
    pumpPaywall(state, now);
  }

  function pumpPaywall(state: PlusState, now: number): void {
    if (surfaces === 0 || !booted) return;
    if (needsIdentity(state)) {
      dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'});
      return;
    }
    if (!isIdentified(state)) return;
    if (refreshPending) {
      refreshPending = false;
      const checkedAt = state.entitlement.checkedAt;
      if (state.entitlement.source !== 'store' || checkedAt === null || now - checkedAt > PAYWALL_REFRESH_AFTER_MS) {
        dispatch({type: 'REFRESH_REQUESTED'});
      }
    }
    if (state.mode === 'web_checkout' && (state.offers.status === 'idle' || state.offers.revision !== state.identity.revision)) {
      dispatch({type: 'OFFERS_REQUESTED'});
    }
  }

  async function call<T>(operation: string, task: () => Promise<T>): Promise<Result<T>> {
    try {
      const value = await task();
      deps.reportOperation(operation, 'ok', {attributes: {sdk_code: 'none'}});
      return {ok: true, value};
    } catch (raw) {
      const error = normalizePurchaseError(raw);
      deps.reportOperation(operation, purchaseOutcome(error, deps.isOnline()), {error: raw, attributes: {sdk_code: error.sdkCode ?? 'none'}});
      return {ok: false, error};
    }
  }

  async function identify(uid: string, revision: number): Promise<void> {
    const result = await call('purchases.identify', () => deps.adapter.identify(uid));
    dispatch(result.ok
      ? {type: 'IDENTITY_SYNCED', revision, customer: result.value, now: deps.now()}
      : {type: 'IDENTITY_FAILED', revision, error: result.error});
  }

  async function fetchCustomer(revision: number): Promise<void> {
    const result = await call('purchases.customer', () => deps.adapter.getCustomer());
    if (result.ok) dispatch({type: 'CUSTOMER_UPDATED', revision, customer: result.value, now: deps.now()});
  }

  async function fetchOffers(revision: number): Promise<void> {
    const result = await call('purchases.offers', () => deps.adapter.getOffers());
    dispatch(result.ok
      ? {type: 'OFFERS_LOADED', revision, offers: orderOffers(result.value)}
      : {type: 'OFFERS_FAILED', revision, error: result.error});
  }

  async function purchase(offerId: string, revision: number): Promise<void> {
    const result = await call('purchases.purchase', () => deps.adapter.purchase(offerId));
    dispatch(result.ok
      ? {type: 'PURCHASE_SUCCEEDED', revision, customer: result.value, now: deps.now()}
      : {type: 'PURCHASE_FAILED', revision, error: result.error});
  }

  async function restore(revision: number): Promise<void> {
    const result = await call('purchases.restore', () => deps.adapter.restore());
    dispatch(result.ok
      ? {type: 'RESTORE_SUCCEEDED', revision, customer: result.value, now: deps.now()}
      : {type: 'RESTORE_FAILED', revision, error: result.error});
  }

  function scheduleRetry(delayMs: number): void {
    if (retryTimer !== null) deps.clearTimer(retryTimer);
    retryTimer = deps.setTimer(() => {
      retryTimer = null;
      dispatch({type: 'RETRY_DUE'});
    }, delayMs);
  }

  function run(effect: PlusEffect): void {
    switch (effect.type) {
      case 'identify':
        void identify(effect.uid, effect.revision);
        return;
      case 'fetch_customer':
        void fetchCustomer(effect.revision);
        return;
      case 'fetch_offers':
        void fetchOffers(effect.revision);
        return;
      case 'purchase':
        void purchase(effect.offerId, effect.revision);
        return;
      case 'restore':
        void restore(effect.revision);
        return;
      case 'persist':
        writeEntitlementCache(deps.storage, effect.entitlement);
        return;
      case 'clear_cache':
        clearEntitlementCache(deps.storage);
        return;
      case 'schedule_retry':
        scheduleRetry(effect.delayMs);
        return;
      case 'track':
        deps.track(effect.event);
        return;
    }
  }

  function seedFromV1(uid: string): PlusEntitlement | null {
    const legacy = deps.readV1Entitlement(uid);
    if (legacy === null) return null;
    const seeded = entitlementFromV1(legacy, uid);
    writeEntitlementCache(deps.storage, seeded);
    return seeded;
  }

  function boot(): void {
    start();
    if (booted) return;
    booted = true;
    const desired = store.get().identity.desired;
    let cache = readEntitlementCache(deps.storage);
    if (cache === null && typeof desired === 'string') cache = seedFromV1(desired);
    dispatch({type: 'BOOT', now: deps.now(), cache, support: deps.adapter.hasKey ? 'supported' : 'no_key'});
  }

  function returned(): void {
    if (!booted || store.get().flow.kind !== 'awaiting_checkout') return;
    dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'});
    dispatch({type: 'REFRESH_REQUESTED'});
  }

  function start(): void {
    if (started) return;
    started = true;
    store.get();
    deps.subscribeUid((uid) => dispatch({type: 'AUTH_CHANGED', uid}));
    deps.onAccountDeleted(() => dispatch({type: 'ACCOUNT_DELETED'}));
    if (deps.mode === 'web_link') deps.subscribeReturn(returned);
    deps.whenIdle(boot);
  }

  function ensureKnown(): Promise<'free' | 'plus'> {
    const current = status();
    if (current !== 'unknown') return Promise.resolve(current);
    boot();
    dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'});
    return new Promise((resolve) => {
      let settled = false;
      let timer: unknown = null;
      let unsubscribe: () => void = () => undefined;
      const finish = (value: 'free' | 'plus') => {
        if (settled) return;
        settled = true;
        unsubscribe();
        if (timer !== null) deps.clearTimer(timer);
        resolve(value);
      };
      unsubscribe = store.subscribe(() => {
        const next = status();
        if (next !== 'unknown') {
          finish(next);
          return;
        }
        if (typeof store.get().identity.desired === 'string') dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'});
      });
      timer = deps.setTimer(() => finish('free'), ENSURE_KNOWN_TIMEOUT_MS);
      const now = status();
      if (now !== 'unknown') finish(now);
    });
  }

  function attachPaywall(): () => void {
    surfaces += 1;
    refreshPending = true;
    boot();
    dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'});
    let attached = true;
    return () => {
      if (!attached) return;
      attached = false;
      surfaces -= 1;
    };
  }

  return {mode: deps.mode, store, dispatch, start, boot, status, statusOf, ensureKnown, attachPaywall};
}
