import type {AnalyticsEvent, PlusPackage} from '@/core/platform/telemetry/events';
import type {EntitlementSnapshot, PaywallPlacement, PlusEntitlement, PlusStatus} from '../public/types';
import {FREE_ENTITLEMENT, interpretCache, UNKNOWN_ENTITLEMENT} from './entitlementCache';
import type {PlusMode} from './mode';
import type {PurchaseError} from './purchaseErrors';

export type {PurchaseError, PurchaseErrorCode} from './purchaseErrors';

export interface CustomerSnapshot {
  appUserId: string;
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
  | 'restore_failed' | 'purchase_failed' | 'thanks' | null;

export type PlusFlow =
  | {kind: 'idle'}
  | {kind: 'purchasing'; offerId: string}
  | {kind: 'pending'; offerId: string}
  | {kind: 'restoring'}
  | {kind: 'awaiting_checkout'};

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
}

export type IdentifyReason = 'paywall' | 'gate' | 'stale_cache' | 'account';

export type PlusEvent =
  | {type: 'BOOT'; now: number; cache: PlusEntitlement | null; support: 'supported' | 'no_key'}
  | {type: 'AUTH_CHANGED'; uid: string | null}
  | {type: 'ACCOUNT_DELETED'}
  | {type: 'IDENTITY_SYNCED'; revision: number; customer: CustomerSnapshot; now: number}
  | {type: 'IDENTITY_FAILED'; revision: number; error: PurchaseError}
  | {type: 'CUSTOMER_UPDATED'; revision: number; customer: CustomerSnapshot; now: number}
  | {type: 'REFRESH_REQUESTED'}
  | {type: 'OFFERS_REQUESTED'}
  | {type: 'OFFERS_LOADED'; revision: number; offers: PlusOffer[]}
  | {type: 'OFFERS_FAILED'; revision: number; error: PurchaseError}
  | {type: 'PURCHASE_REQUESTED'; offerId: string; placement: PaywallPlacement}
  | {type: 'PURCHASE_SUCCEEDED'; revision: number; customer: CustomerSnapshot; now: number}
  | {type: 'PURCHASE_FAILED'; revision: number; error: PurchaseError}
  | {type: 'RESTORE_REQUESTED'}
  | {type: 'RESTORE_SUCCEEDED'; revision: number; customer: CustomerSnapshot; now: number}
  | {type: 'RESTORE_FAILED'; revision: number; error: PurchaseError}
  | {type: 'CHECKOUT_OPENED'; placement: PaywallPlacement}
  | {type: 'RETRY_DUE'}
  | {type: 'MESSAGE_DISMISSED'}
  | {type: 'WEB_IDENTIFY_REQUESTED'; reason: IdentifyReason};

export type PlusEffect =
  | {type: 'identify'; uid: string; revision: number}
  | {type: 'fetch_customer'; revision: number}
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

export function isIdentified(state: PlusState): boolean {
  return state.sdk === 'ready' && typeof state.identity.desired === 'string' && state.identity.active === state.identity.desired;
}

export function canPurchase(state: PlusState, now: number = Date.now()): boolean {
  if (state.mode !== 'web_checkout' || !isIdentified(state)) return false;
  if (state.flow.kind !== 'idle' || state.offers.status !== 'ready') return false;
  return plusStatusAt(state, now) !== 'plus';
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

function confirmWaiting(state: PlusState, customer: CustomerSnapshot): PlusState {
  const waiting = state.flow.kind === 'pending' || state.flow.kind === 'awaiting_checkout';
  return waiting && customer.entitlement.active ? {...state, flow: {kind: 'idle'}, message: 'thanks'} : state;
}

function accountEntitlement(desired: string | null | undefined, bootCache: PlusEntitlement | null, unmatched: PlusEntitlement): PlusEntitlement {
  if (desired === null) return FREE_ENTITLEMENT;
  if (desired === undefined) return bootCache ?? unmatched;
  return bootCache !== null && bootCache.appUserId === desired ? bootCache : unmatched;
}

function boot(state: PlusState, event: Extract<PlusEvent, {type: 'BOOT'}>): PlusTransition {
  const bootCache = event.cache === null ? null : interpretCache(event.cache, event.now);
  const desired = state.identity.desired;
  if (event.support === 'no_key') {
    return unchanged({...state, sdk: 'unavailable', bootCache, entitlement: accountEntitlement(desired, bootCache, FREE_ENTITLEMENT)});
  }
  return unchanged({...state, sdk: 'unconfigured', bootCache, entitlement: accountEntitlement(desired, bootCache, UNKNOWN_ENTITLEMENT)});
}

function authChanged(state: PlusState, uid: string | null): PlusTransition {
  if (uid === state.identity.desired) return unchanged(state);
  const revision = state.identity.revision + 1;
  const sdk = state.sdk === 'configuring' ? 'unconfigured' : state.sdk;
  const offers = {status: 'idle' as const, items: [], revision};
  const flow: PlusFlow = {kind: 'idle'};
  if (uid === null) {
    return {
      state: {...state, sdk, bootCache: null, identity: {desired: null, active: null, revision}, entitlement: FREE_ENTITLEMENT, offers, flow, message: null},
      effects: [{type: 'clear_cache'}],
    };
  }
  const entitlement = accountEntitlement(uid, state.bootCache, state.sdk === 'unavailable' ? FREE_ENTITLEMENT : UNKNOWN_ENTITLEMENT);
  return unchanged({...state, sdk, identity: {...state.identity, desired: uid, revision}, entitlement, offers, flow, message: null});
}

function accountDeleted(state: PlusState): PlusTransition {
  const revision = state.identity.revision + 1;
  return {
    state: {
      ...state,
      sdk: state.sdk === 'configuring' ? 'unconfigured' : state.sdk,
      bootCache: null,
      identity: {desired: null, active: null, revision},
      entitlement: FREE_ENTITLEMENT,
      offers: {status: 'idle', items: [], revision},
      flow: {kind: 'idle'},
      message: null,
    },
    effects: [{type: 'clear_cache'}],
  };
}

function identitySynced(state: PlusState, event: Extract<PlusEvent, {type: 'IDENTITY_SYNCED'}>): PlusTransition {
  const applied = apply(state, event.customer, event.now);
  const next: PlusState = {
    ...applied.state,
    sdk: state.sdk === 'unavailable' ? 'unavailable' : 'ready',
    failures: 0,
    identity: {...state.identity, active: event.customer.appUserId},
  };
  return {state: confirmWaiting(next, event.customer), effects: [{type: 'persist', entitlement: applied.entitlement}]};
}

function customerUpdated(state: PlusState, event: Extract<PlusEvent, {type: 'CUSTOMER_UPDATED'}>): PlusTransition {
  if (!isIdentified(state) || event.customer.appUserId !== state.identity.active) return unchanged(state);
  const applied = apply(state, event.customer, event.now);
  return {state: confirmWaiting(applied.state, event.customer), effects: [{type: 'persist', entitlement: applied.entitlement}]};
}

function offersRequested(state: PlusState): PlusTransition {
  if (state.mode !== 'web_checkout' || !isIdentified(state)) return unchanged(state);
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

function restoreRequested(state: PlusState): PlusTransition {
  if (!isIdentified(state) || (state.flow.kind !== 'idle' && state.flow.kind !== 'pending')) return unchanged(state);
  return {state: {...state, flow: {kind: 'restoring'}}, effects: [{type: 'restore', revision: state.identity.revision}]};
}

function restoreSucceeded(state: PlusState, event: Extract<PlusEvent, {type: 'RESTORE_SUCCEEDED'}>): PlusTransition {
  const applied = apply(state, event.customer, event.now);
  const active = event.customer.entitlement.active;
  let next: PlusState = applied.state;
  if (state.flow.kind === 'restoring') next = {...next, flow: {kind: 'idle'}, message: active ? 'thanks' : 'restore_none'};
  return {
    state: next,
    effects: [
      {type: 'persist', entitlement: applied.entitlement},
      {type: 'track', event: {name: 'restore_result', params: {result: active ? 'restored' : 'none', reason: 'user'}}},
    ],
  };
}

function restoreFailed(state: PlusState): PlusTransition {
  return {
    state: state.flow.kind === 'restoring' ? {...state, flow: {kind: 'idle'}, message: 'restore_failed'} : state,
    effects: [{type: 'track', event: {name: 'restore_result', params: {result: 'failed', reason: 'user'}}}],
  };
}

function checkoutOpened(state: PlusState, placement: PaywallPlacement): PlusTransition {
  if (state.mode !== 'web_link' || (state.flow.kind !== 'idle' && state.flow.kind !== 'awaiting_checkout')) return unchanged(state);
  return {
    state: {...state, flow: {kind: 'awaiting_checkout'}, message: null},
    effects: [{type: 'track', event: {name: 'web_checkout_open', params: {placement}}}],
  };
}

function retryDue(state: PlusState): PlusTransition {
  if (state.sdk !== 'configuring') return unchanged(state);
  const desired = state.identity.desired;
  if (typeof desired !== 'string') return unchanged({...state, sdk: 'unconfigured'});
  return {state, effects: [{type: 'identify', uid: desired, revision: state.identity.revision}]};
}

function webIdentifyRequested(state: PlusState, reason: IdentifyReason): PlusTransition {
  const desired = state.identity.desired;
  if (typeof desired !== 'string') return unchanged(state);
  const revision = state.identity.revision;
  if (state.sdk === 'unconfigured') {
    return {state: {...state, sdk: 'configuring'}, effects: [{type: 'identify', uid: desired, revision}]};
  }
  if (state.sdk !== 'ready') return unchanged(state);
  if (state.identity.active !== desired) {
    return {state: {...state, sdk: 'configuring'}, effects: [{type: 'identify', uid: desired, revision}]};
  }
  if (reason === 'stale_cache') return {state, effects: [{type: 'fetch_customer', revision}]};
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
    case 'IDENTITY_SYNCED':
      return identitySynced(state, event);
    case 'IDENTITY_FAILED':
      return {state: {...state, failures: state.failures + 1, sdk: 'configuring'}, effects: [{type: 'schedule_retry', delayMs: backoff(state.failures)}]};
    case 'CUSTOMER_UPDATED':
      return customerUpdated(state, event);
    case 'REFRESH_REQUESTED':
      return isIdentified(state) ? {state, effects: [{type: 'fetch_customer', revision: state.identity.revision}]} : unchanged(state);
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
      return restoreRequested(state);
    case 'RESTORE_SUCCEEDED':
      return restoreSucceeded(state, event);
    case 'RESTORE_FAILED':
      return restoreFailed(state);
    case 'CHECKOUT_OPENED':
      return checkoutOpened(state, event.placement);
    case 'RETRY_DUE':
      return retryDue(state);
    case 'MESSAGE_DISMISSED':
      return state.message === null ? unchanged(state) : unchanged({...state, message: null});
    case 'WEB_IDENTIFY_REQUESTED':
      return webIdentifyRequested(state, event.reason);
  }
}
