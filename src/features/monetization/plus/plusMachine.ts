import type {AnalyticsEvent, PlusPackage} from '@/core/platform/telemetry/events';
import type {EntitlementSnapshot, PaywallPlacement, PlusEntitlement, PlusStatus} from '../public/types';
import {FREE_ENTITLEMENT, interpretCache, UNKNOWN_ENTITLEMENT} from './entitlementCache';
import type {PlusMode} from './mode';
import type {PurchaseError} from './purchaseErrors';

export type {PurchaseError, PurchaseErrorCode} from './purchaseErrors';

export interface CustomerSnapshot {
  appUserId: string;
  anonymous: boolean;
  entitlement: EntitlementSnapshot;
}

export interface PlusOffer {
  id: string;
  packageType: 'monthly' | 'annual';
  period: 'P1M' | 'P1Y';
  priceLabel: string;
  pricePerMonthLabel: string | null;
  priceMicros: number;
  currencyCode: string;
}

export type PlusMessage =
  | 'pending' | 'already_owned' | 'not_granted' | 'offer_unavailable' | 'restore_none'
  | 'restore_failed' | 'purchase_failed' | 'billing_unavailable' | 'thanks' | null;

export type PlusFlow =
  | {kind: 'idle'}
  | {kind: 'purchasing'; offerId: string}
  | {kind: 'pending'; offerId: string}
  | {kind: 'restoring'};

export interface PlusState {
  mode: PlusMode;
  bootCache: PlusEntitlement | null;
  sdk: 'unconfigured' | 'configuring' | 'ready' | 'unavailable';
  identity: {desired: string | null | undefined; active: string | null; revision: number};
  entitlement: PlusEntitlement;
  offers: {status: 'idle' | 'loading' | 'ready' | 'empty' | 'error'; items: PlusOffer[]; revision: number};
  flow: PlusFlow;
  message: PlusMessage;
  failures: number;
  reconciledRevision: number;
}

export type PlusEvent =
  | {type: 'BOOT'; now: number; cache: PlusEntitlement | null; support: 'supported' | 'no_key'}
  | {type: 'AUTH_CHANGED'; uid: string | null}
  | {type: 'ACCOUNT_DELETED'}
  | {type: 'CONFIGURED'; customer: CustomerSnapshot; now: number}
  | {type: 'CONFIGURE_FAILED'; error: PurchaseError}
  | {type: 'BILLING_UNAVAILABLE'}
  | {type: 'IDENTITY_SYNCED'; revision: number; previous: CustomerSnapshot | null; customer: CustomerSnapshot; now: number}
  | {type: 'IDENTITY_FAILED'; revision: number; error: PurchaseError}
  | {type: 'CUSTOMER_UPDATED'; customer: CustomerSnapshot; now: number}
  | {type: 'REFRESH_REQUESTED'}
  | {type: 'OFFERS_REQUESTED'}
  | {type: 'OFFERS_LOADED'; revision: number; offers: PlusOffer[]}
  | {type: 'OFFERS_FAILED'; revision: number; error: PurchaseError}
  | {type: 'PURCHASE_REQUESTED'; offerId: string; placement: PaywallPlacement}
  | {type: 'PURCHASE_SUCCEEDED'; revision: number; customer: CustomerSnapshot; now: number}
  | {type: 'PURCHASE_FAILED'; revision: number; error: PurchaseError}
  | {type: 'RESTORE_REQUESTED'; reason: 'user' | 'post_login_reconcile'}
  | {type: 'RESTORE_SUCCEEDED'; revision: number; customer: CustomerSnapshot; now: number}
  | {type: 'RESTORE_FAILED'; revision: number; error: PurchaseError}
  | {type: 'RETRY_DUE'}
  | {type: 'MESSAGE_DISMISSED'}
  | {type: 'WEB_IDENTIFY_REQUESTED'; reason: 'paywall' | 'gate' | 'stale_cache'};

export type PlusEffect =
  | {type: 'configure'}
  | {type: 'identify'; uid: string; revision: number}
  | {type: 'reset_identity'; revision: number}
  | {type: 'fetch_customer'; revision: number; fresh: boolean}
  | {type: 'fetch_offers'; revision: number}
  | {type: 'purchase'; offerId: string; revision: number}
  | {type: 'restore'; revision: number}
  | {type: 'persist'; entitlement: PlusEntitlement}
  | {type: 'clear_cache'}
  | {type: 'schedule_retry'; delayMs: number}
  | {type: 'track'; event: AnalyticsEvent};

export interface PlusTransition {
  state: PlusState;
  effects: PlusEffect[];
}

export const RETRY_BACKOFF_MS: readonly number[] = [5000, 15000, 60000, 300000];

export function initialPlusState(mode: PlusMode, cache: PlusEntitlement | null = null, now = 0): PlusState {
  const bootCache = cache === null ? null : interpretCache(cache, now);
  return {
    mode,
    bootCache,
    sdk: 'unconfigured',
    identity: {desired: undefined, active: null, revision: 0},
    entitlement: bootCache ?? UNKNOWN_ENTITLEMENT,
    offers: {status: 'idle', items: [], revision: 0},
    flow: {kind: 'idle'},
    message: null,
    failures: 0,
    reconciledRevision: -1,
  };
}

export function entitlementStatusAt(entitlement: PlusEntitlement, now: number): PlusStatus {
  if (entitlement.status !== 'plus') return entitlement.status;
  if (entitlement.expiresAt === null) return 'plus';
  const expires = Date.parse(entitlement.expiresAt);
  return Number.isFinite(expires) && expires > now ? 'plus' : 'free';
}

export function plusStatusAt(state: PlusState, now: number): PlusStatus {
  return entitlementStatusAt(state.entitlement, now);
}

export function adsEntitlement(state: PlusState, now: number): 'plus' | 'free' | 'unknown' {
  if (state.entitlement.status === 'unknown') return 'unknown';
  return plusStatusAt(state, now) === 'plus' ? 'plus' : 'free';
}

export function canPurchase(state: PlusState, now: number = Date.now()): boolean {
  if (state.sdk !== 'ready' || state.flow.kind !== 'idle' || state.offers.status !== 'ready') return false;
  if (plusStatusAt(state, now) === 'plus') return false;
  return state.mode === 'store' || (state.mode === 'web_checkout' && state.identity.active !== null);
}

export function entitlementFromCustomer(customer: CustomerSnapshot, now: number): PlusEntitlement {
  return {
    ...customer.entitlement,
    status: customer.entitlement.active ? 'plus' : 'free',
    source: 'store',
    appUserId: customer.appUserId,
    checkedAt: now,
  };
}

function backoff(failures: number): number {
  return RETRY_BACKOFF_MS[Math.min(Math.max(failures, 0), RETRY_BACKOFF_MS.length - 1)];
}

function packageOf(state: PlusState, offerId: string | null): PlusPackage {
  const offer = offerId === null ? undefined : state.offers.items.find((item) => item.id === offerId);
  return offer?.packageType ?? 'monthly';
}

function flowOfferId(flow: PlusFlow): string | null {
  return flow.kind === 'purchasing' || flow.kind === 'pending' ? flow.offerId : null;
}

function unchanged(state: PlusState): PlusTransition {
  return {state, effects: []};
}

function apply(state: PlusState, customer: CustomerSnapshot, now: number): {state: PlusState; entitlement: PlusEntitlement} {
  const entitlement = entitlementFromCustomer(customer, now);
  return {state: {...state, entitlement}, entitlement};
}

function webEntitlement(desired: string | null | undefined, bootCache: PlusEntitlement | null, unmatched: PlusEntitlement): PlusEntitlement {
  if (desired === null) return FREE_ENTITLEMENT;
  if (desired === undefined) return bootCache ?? unmatched;
  return bootCache !== null && bootCache.appUserId === desired ? bootCache : unmatched;
}

function boot(state: PlusState, event: Extract<PlusEvent, {type: 'BOOT'}>): PlusTransition {
  const bootCache = event.cache === null ? null : interpretCache(event.cache, event.now);
  if (state.mode === 'store') {
    if (event.support === 'no_key') return unchanged({...state, sdk: 'unavailable', bootCache, entitlement: FREE_ENTITLEMENT});
    return {
      state: {...state, sdk: 'configuring', bootCache, entitlement: bootCache ?? UNKNOWN_ENTITLEMENT},
      effects: [{type: 'configure'}],
    };
  }
  const desired = state.identity.desired;
  if (event.support === 'no_key') {
    return unchanged({...state, sdk: 'unavailable', bootCache, entitlement: webEntitlement(desired, bootCache, FREE_ENTITLEMENT)});
  }
  return unchanged({...state, sdk: 'unconfigured', bootCache, entitlement: webEntitlement(desired, bootCache, UNKNOWN_ENTITLEMENT)});
}

function authChanged(state: PlusState, uid: string | null): PlusTransition {
  if (uid === state.identity.desired) return unchanged(state);
  const revision = state.identity.revision + 1;
  const flow: PlusFlow = state.flow.kind === 'pending' && state.mode === 'store' ? state.flow : {kind: 'idle'};
  if (state.mode === 'store') {
    if (uid === null) {
      return unchanged({...state, identity: {...state.identity, desired: null, revision}, flow});
    }
    const next: PlusState = {
      ...state,
      identity: {...state.identity, desired: uid, revision},
      offers: {status: 'idle', items: [], revision},
      flow,
    };
    return {state: next, effects: state.sdk === 'ready' ? [{type: 'identify', uid, revision}] : []};
  }
  const sdk = state.sdk === 'configuring' ? 'unconfigured' : state.sdk;
  const offers = {status: 'idle' as const, items: [], revision};
  if (uid === null) {
    return {
      state: {...state, sdk, bootCache: null, identity: {desired: null, active: null, revision}, entitlement: FREE_ENTITLEMENT, offers, flow, message: null},
      effects: [{type: 'clear_cache'}],
    };
  }
  const entitlement = webEntitlement(uid, state.bootCache, state.sdk === 'unavailable' ? FREE_ENTITLEMENT : UNKNOWN_ENTITLEMENT);
  return unchanged({...state, sdk, identity: {...state.identity, desired: uid, revision}, entitlement, offers, flow, message: null});
}

function accountDeleted(state: PlusState): PlusTransition {
  const revision = state.identity.revision + 1;
  return {
    state: {
      ...state,
      bootCache: null,
      identity: {...state.identity, active: null, revision},
      entitlement: FREE_ENTITLEMENT,
      offers: {status: 'idle', items: [], revision},
      flow: {kind: 'idle'},
      message: null,
    },
    effects: [{type: 'reset_identity', revision}, {type: 'clear_cache'}],
  };
}

function configured(state: PlusState, event: Extract<PlusEvent, {type: 'CONFIGURED'}>): PlusTransition {
  const applied = apply(state, event.customer, event.now);
  const next: PlusState = {...applied.state, sdk: 'ready', failures: 0, identity: {...state.identity, active: event.customer.appUserId}};
  const effects: PlusEffect[] = [{type: 'persist', entitlement: applied.entitlement}];
  const desired = state.identity.desired;
  if (typeof desired === 'string' && desired !== event.customer.appUserId) {
    effects.push({type: 'identify', uid: desired, revision: state.identity.revision});
  }
  return {state: next, effects};
}

function identitySynced(state: PlusState, event: Extract<PlusEvent, {type: 'IDENTITY_SYNCED'}>): PlusTransition {
  const applied = apply(state, event.customer, event.now);
  let next: PlusState = {
    ...applied.state,
    sdk: state.sdk === 'unavailable' ? 'unavailable' : 'ready',
    failures: 0,
    identity: {...state.identity, active: event.customer.appUserId},
  };
  const effects: PlusEffect[] = [{type: 'persist', entitlement: applied.entitlement}];
  const previous = event.previous;
  const lost = previous !== null && previous.anonymous && previous.entitlement.active && !event.customer.entitlement.active;
  if (lost && state.reconciledRevision !== event.revision) {
    next = {...next, reconciledRevision: event.revision};
    effects.push({type: 'restore', revision: event.revision});
  }
  return {state: next, effects};
}

function customerUpdated(state: PlusState, event: Extract<PlusEvent, {type: 'CUSTOMER_UPDATED'}>): PlusTransition {
  if (state.sdk !== 'ready') return unchanged(state);
  const active = state.identity.active;
  if (active !== null && active !== event.customer.appUserId) return unchanged(state);
  const applied = apply(state, event.customer, event.now);
  let next: PlusState = {...applied.state, identity: {...state.identity, active: event.customer.appUserId}};
  if (state.flow.kind === 'pending' && event.customer.entitlement.active) {
    next = {...next, flow: {kind: 'idle'}, message: 'thanks'};
  }
  return {state: next, effects: [{type: 'persist', entitlement: applied.entitlement}]};
}

function offersRequested(state: PlusState): PlusTransition {
  if (state.sdk !== 'ready' || state.mode === 'play_link') return unchanged(state);
  const revision = state.identity.revision;
  const stale = state.offers.status === 'idle' || state.offers.status === 'error' || state.offers.revision !== revision;
  if (!stale) return unchanged(state);
  return {state: {...state, offers: {status: 'loading', items: [], revision}}, effects: [{type: 'fetch_offers', revision}]};
}

function purchaseRequested(state: PlusState, event: Extract<PlusEvent, {type: 'PURCHASE_REQUESTED'}>): PlusTransition {
  const offer = state.offers.items.find((item) => item.id === event.offerId);
  if (!canPurchase(state) || offer === undefined) return unchanged({...state, message: 'offer_unavailable'});
  const revision = state.identity.revision;
  return {
    state: {...state, flow: {kind: 'purchasing', offerId: offer.id}, message: null},
    effects: [
      {type: 'purchase', offerId: offer.id, revision},
      {type: 'track', event: {name: 'purchase_start', params: {package: offer.packageType, placement: event.placement}}},
    ],
  };
}

function purchaseSucceeded(state: PlusState, event: Extract<PlusEvent, {type: 'PURCHASE_SUCCEEDED'}>): PlusTransition {
  const packageType = packageOf(state, flowOfferId(state.flow));
  const applied = apply(state, event.customer, event.now);
  const granted = event.customer.entitlement.active;
  return {
    state: {...applied.state, flow: {kind: 'idle'}, message: granted ? 'thanks' : 'not_granted'},
    effects: [
      {type: 'persist', entitlement: applied.entitlement},
      {type: 'track', event: {name: 'purchase_result', params: {result: granted ? 'granted' : 'not_granted', package: packageType, error_code: 'none'}}},
    ],
  };
}

function purchaseFailed(state: PlusState, event: Extract<PlusEvent, {type: 'PURCHASE_FAILED'}>): PlusTransition {
  const offerId = flowOfferId(state.flow);
  const packageType = packageOf(state, offerId);
  const {code} = event.error;
  const track = (result: 'cancelled' | 'pending' | 'already_owned' | 'failed'): PlusEffect => ({
    type: 'track',
    event: {name: 'purchase_result', params: {result, package: packageType, error_code: code}},
  });
  if (code === 'pending') return {state: {...state, flow: {kind: 'pending', offerId: offerId ?? ''}, message: 'pending'}, effects: [track('pending')]};
  if (code === 'cancelled') return {state: {...state, flow: {kind: 'idle'}, message: null}, effects: [track('cancelled')]};
  if (code === 'already_owned') return {state: {...state, flow: {kind: 'idle'}, message: 'already_owned'}, effects: [track('already_owned')]};
  return {state: {...state, flow: {kind: 'idle'}, message: 'purchase_failed'}, effects: [track('failed')]};
}

function restoreRequested(state: PlusState, event: Extract<PlusEvent, {type: 'RESTORE_REQUESTED'}>): PlusTransition {
  if (state.sdk !== 'ready' || (state.flow.kind !== 'idle' && state.flow.kind !== 'pending')) return unchanged(state);
  const revision = state.identity.revision;
  if (event.reason === 'post_login_reconcile') return {state, effects: [{type: 'restore', revision}]};
  return {state: {...state, flow: {kind: 'restoring'}}, effects: [{type: 'restore', revision}]};
}

function restoreSucceeded(state: PlusState, event: Extract<PlusEvent, {type: 'RESTORE_SUCCEEDED'}>): PlusTransition {
  const user = state.flow.kind === 'restoring';
  const applied = apply(state, event.customer, event.now);
  const active = event.customer.entitlement.active;
  let next: PlusState = applied.state;
  if (user) next = {...next, flow: {kind: 'idle'}, message: active ? 'thanks' : 'restore_none'};
  else if (state.flow.kind === 'pending' && active) next = {...next, flow: {kind: 'idle'}, message: 'thanks'};
  return {
    state: next,
    effects: [
      {type: 'persist', entitlement: applied.entitlement},
      {type: 'track', event: {name: 'restore_result', params: {result: active ? 'restored' : 'none', reason: user ? 'user' : 'post_login_reconcile'}}},
    ],
  };
}

function restoreFailed(state: PlusState): PlusTransition {
  const user = state.flow.kind === 'restoring';
  return {
    state: user ? {...state, flow: {kind: 'idle'}, message: 'restore_failed'} : state,
    effects: [{type: 'track', event: {name: 'restore_result', params: {result: 'failed', reason: user ? 'user' : 'post_login_reconcile'}}}],
  };
}

function retryDue(state: PlusState): PlusTransition {
  if (state.sdk !== 'configuring') return unchanged(state);
  if (state.mode === 'store') return {state, effects: [{type: 'configure'}]};
  const desired = state.identity.desired;
  if (typeof desired !== 'string') return unchanged({...state, sdk: 'unconfigured'});
  return {state, effects: [{type: 'identify', uid: desired, revision: state.identity.revision}]};
}

function webIdentifyRequested(state: PlusState, reason: 'paywall' | 'gate' | 'stale_cache'): PlusTransition {
  const desired = state.identity.desired;
  if (state.mode === 'store' || typeof desired !== 'string') return unchanged(state);
  const revision = state.identity.revision;
  if (state.sdk === 'unconfigured') {
    return {state: {...state, sdk: 'configuring'}, effects: [{type: 'identify', uid: desired, revision}]};
  }
  if (state.sdk !== 'ready') return unchanged(state);
  if (state.identity.active !== desired) {
    return {state: {...state, sdk: 'configuring'}, effects: [{type: 'identify', uid: desired, revision}]};
  }
  if (reason === 'stale_cache') return {state, effects: [{type: 'fetch_customer', revision, fresh: true}]};
  return unchanged(state);
}

export function reducePlus(state: PlusState, event: PlusEvent): PlusTransition {
  if ('revision' in event && event.revision !== state.identity.revision) return unchanged(state);
  switch (event.type) {
    case 'BOOT':
      return boot(state, event);
    case 'AUTH_CHANGED':
      return authChanged(state, event.uid);
    case 'ACCOUNT_DELETED':
      return accountDeleted(state);
    case 'CONFIGURED':
      return configured(state, event);
    case 'CONFIGURE_FAILED':
      return {state: {...state, failures: state.failures + 1, sdk: 'configuring'}, effects: [{type: 'schedule_retry', delayMs: backoff(state.failures)}]};
    case 'BILLING_UNAVAILABLE':
      return unchanged({...state, sdk: 'unavailable', message: 'billing_unavailable', offers: {...state.offers, status: 'empty', items: []}});
    case 'IDENTITY_SYNCED':
      return identitySynced(state, event);
    case 'IDENTITY_FAILED':
      return {state: {...state, failures: state.failures + 1, sdk: 'configuring'}, effects: [{type: 'schedule_retry', delayMs: backoff(state.failures)}]};
    case 'CUSTOMER_UPDATED':
      return customerUpdated(state, event);
    case 'REFRESH_REQUESTED':
      return state.sdk === 'ready' ? {state, effects: [{type: 'fetch_customer', revision: state.identity.revision, fresh: true}]} : unchanged(state);
    case 'OFFERS_REQUESTED':
      return offersRequested(state);
    case 'OFFERS_LOADED':
      return unchanged({...state, offers: {status: event.offers.length > 0 ? 'ready' : 'empty', items: event.offers, revision: event.revision}});
    case 'OFFERS_FAILED':
      return unchanged({...state, offers: {status: 'error', items: [], revision: event.revision}});
    case 'PURCHASE_REQUESTED':
      return purchaseRequested(state, event);
    case 'PURCHASE_SUCCEEDED':
      return purchaseSucceeded(state, event);
    case 'PURCHASE_FAILED':
      return purchaseFailed(state, event);
    case 'RESTORE_REQUESTED':
      return restoreRequested(state, event);
    case 'RESTORE_SUCCEEDED':
      return restoreSucceeded(state, event);
    case 'RESTORE_FAILED':
      return restoreFailed(state);
    case 'RETRY_DUE':
      return retryDue(state);
    case 'MESSAGE_DISMISSED':
      return state.message === null ? unchanged(state) : unchanged({...state, message: null});
    case 'WEB_IDENTIFY_REQUESTED':
      return webIdentifyRequested(state, event.reason);
  }
}
