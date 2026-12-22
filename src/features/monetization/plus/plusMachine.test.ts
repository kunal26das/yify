import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {EntitlementSnapshot, PlusEntitlement} from '../public/types';
import {FREE_ENTITLEMENT} from './entitlementCache';
import type {PlusMode} from './mode';
import type {CustomerSnapshot, PlusEffect, PlusEvent, PlusOffer, PlusState, PlusTransition} from './plusMachine';
import {adsEntitlement, canPurchase, initialPlusState, plusStatusAt, reducePlus, RETRY_BACKOFF_MS} from './plusMachine';

const NOW = Date.parse('2026-12-01T00:00:00.000Z');
const FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2026-11-01T00:00:00.000Z';
const ANON = '$RCAnonymousID:device';
const WEB_MODES: readonly PlusMode[] = ['play_link', 'web_checkout'];

const MONTHLY: PlusOffer = {
  id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD',
};
const ANNUAL: PlusOffer = {
  id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', pricePerMonthLabel: '$0.83', priceMicros: 10_000_000, currencyCode: 'USD',
};

function snapshot(active: boolean, extra: Partial<EntitlementSnapshot> = {}): EntitlementSnapshot {
  return {
    active,
    productId: active ? 'remove_ads_monthly:p1m' : null,
    store: active ? 'play_store' : null,
    expiresAt: active ? FUTURE : null,
    willRenew: active,
    billingIssue: false,
    managementUrl: null,
    ...extra,
  };
}

function customer(appUserId: string, active: boolean, extra: Partial<EntitlementSnapshot> = {}): CustomerSnapshot {
  return {appUserId, anonymous: appUserId.startsWith('$RCAnonymousID'), entitlement: snapshot(active, extra)};
}

function cache(active: boolean, expiresAt: string | null = null, appUserId: string | null = null): PlusEntitlement {
  return {...FREE_ENTITLEMENT, active, expiresAt, status: active ? 'plus' : 'free', source: 'cache', appUserId, checkedAt: NOW - 1000};
}

function play(state: PlusState, events: readonly PlusEvent[]): PlusTransition {
  let current = state;
  const effects: PlusEffect[] = [];
  for (const event of events) {
    const next = reducePlus(current, event);
    current = next.state;
    effects.push(...next.effects);
  }
  return {state: current, effects};
}

function booted(mode: PlusMode, entitlement: PlusEntitlement | null = null): PlusState {
  return reducePlus(initialPlusState(mode), {type: 'BOOT', now: NOW, cache: entitlement, support: 'supported'}).state;
}

function readyStore(active = false, offers: PlusOffer[] = [MONTHLY, ANNUAL]): PlusState {
  return play(booted('store'), [
    {type: 'CONFIGURED', customer: customer(ANON, active), now: NOW},
    {type: 'OFFERS_REQUESTED'},
    {type: 'OFFERS_LOADED', revision: 0, offers},
  ]).state;
}

function readyWeb(mode: PlusMode, uid = 'uid-a', active = false): PlusState {
  const signedIn = play(booted(mode), [{type: 'AUTH_CHANGED', uid}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'}]).state;
  return reducePlus(signedIn, {type: 'IDENTITY_SYNCED', revision: signedIn.identity.revision, previous: null, customer: customer(uid, active), now: NOW}).state;
}

function types(effects: readonly PlusEffect[]): string[] {
  return effects.map((effect) => effect.type);
}

function tracked(effects: readonly PlusEffect[]): unknown[] {
  return effects.flatMap((effect) => (effect.type === 'track' ? [effect.event] : []));
}

describe('BOOT (T1-T3)', () => {
  it('T1: without a key every mode is unavailable; store mode is free with or without a cache, and the web applies its cache rule with free for no match', () => {
    for (const entitlement of [null, cache(true, FUTURE, 'uid-a')]) {
      const {state, effects} = reducePlus(initialPlusState('store'), {type: 'BOOT', now: NOW, cache: entitlement, support: 'no_key'});
      assert.equal(state.sdk, 'unavailable');
      assert.equal(state.entitlement.status, 'free');
      assert.deepEqual(effects, []);
    }
    const cases: [string | null | undefined, PlusEntitlement | null, string][] = [
      [undefined, null, 'free'],
      [undefined, cache(true, FUTURE, 'uid-a'), 'plus'],
      [undefined, cache(true, PAST, 'uid-a'), 'free'],
      ['uid-a', cache(true, FUTURE, 'uid-a'), 'plus'],
      ['uid-b', cache(true, FUTURE, 'uid-a'), 'free'],
      [null, cache(true, FUTURE, 'uid-a'), 'free'],
    ];
    for (const mode of WEB_MODES) {
      for (const [desired, entitlement, expected] of cases) {
        const label = `${mode}, uid ${String(desired)}, cache ${entitlement?.status ?? 'none'}`;
        const start = desired === undefined ? initialPlusState(mode) : reducePlus(initialPlusState(mode), {type: 'AUTH_CHANGED', uid: desired}).state;
        const {state, effects} = reducePlus(start, {type: 'BOOT', now: NOW, cache: entitlement, support: 'no_key'});
        assert.equal(state.sdk, 'unavailable', label);
        assert.equal(plusStatusAt(state, NOW), expected, label);
        assert.deepEqual(effects, [], label);
      }
    }
  });

  it('T2: store mode configures and takes the entitlement from the cache', () => {
    const cases: [PlusEntitlement | null, string][] = [
      [null, 'unknown'],
      [cache(true, FUTURE), 'plus'],
      [cache(true, null), 'plus'],
      [cache(true, PAST), 'free'],
      [cache(false), 'free'],
    ];
    for (const [entitlement, expected] of cases) {
      const {state, effects} = reducePlus(initialPlusState('store'), {type: 'BOOT', now: NOW, cache: entitlement, support: 'supported'});
      assert.equal(state.sdk, 'configuring');
      assert.equal(state.entitlement.status, expected);
      assert.deepEqual(effects, [{type: 'configure'}]);
    }
    const stale = {...cache(true, FUTURE), checkedAt: NOW - 400 * 86_400_000};
    assert.equal(booted('store', stale).entitlement.status, 'plus');
  });

  it('T3: web modes stay unconfigured and keep the cache aside; until AUTH_CHANGED the cached status stands, then only the matching cache counts', () => {
    const cases: [string | null | undefined, PlusEntitlement | null, string][] = [
      [undefined, null, 'unknown'],
      [undefined, cache(true, FUTURE, 'uid-a'), 'plus'],
      [undefined, cache(true, null, 'uid-a'), 'plus'],
      [undefined, cache(true, PAST, 'uid-a'), 'free'],
      [undefined, cache(false, null, 'uid-a'), 'free'],
      ['uid-a', cache(true, FUTURE, 'uid-a'), 'plus'],
      ['uid-b', cache(true, FUTURE, 'uid-a'), 'unknown'],
      [null, cache(true, FUTURE, 'uid-a'), 'free'],
    ];
    for (const mode of WEB_MODES) {
      for (const [desired, entitlement, expected] of cases) {
        const label = `${mode}, uid ${String(desired)}, cache ${entitlement?.status ?? 'none'}`;
        const start = desired === undefined ? initialPlusState(mode) : reducePlus(initialPlusState(mode), {type: 'AUTH_CHANGED', uid: desired}).state;
        const {state, effects} = reducePlus(start, {type: 'BOOT', now: NOW, cache: entitlement, support: 'supported'});
        assert.equal(state.sdk, 'unconfigured', label);
        assert.equal(plusStatusAt(state, NOW), expected, label);
        assert.equal(state.bootCache?.appUserId ?? null, entitlement?.appUserId ?? null, label);
        assert.deepEqual(effects, [], label);
      }
    }
  });

  it('web: the first client state already reports the cached status, which T10 keeps for its own account and T11 drops', () => {
    for (const mode of WEB_MODES) {
      assert.equal(initialPlusState(mode).entitlement.status, 'unknown');
      assert.equal(plusStatusAt(initialPlusState(mode, cache(false, null, 'uid-a'), NOW), NOW), 'free');
      assert.equal(plusStatusAt(initialPlusState(mode, cache(true, PAST, 'uid-a'), NOW), NOW), 'free');
      const first = initialPlusState(mode, cache(true, FUTURE, 'uid-a'), NOW);
      assert.equal(first.sdk, 'unconfigured');
      assert.equal(first.identity.desired, undefined);
      assert.equal(plusStatusAt(first, NOW), 'plus');
      const boot = reducePlus(first, {type: 'BOOT', now: NOW, cache: cache(true, FUTURE, 'uid-a'), support: 'supported'});
      assert.equal(plusStatusAt(boot.state, NOW), 'plus');
      assert.deepEqual(boot.effects, []);
      const own = reducePlus(boot.state, {type: 'AUTH_CHANGED', uid: 'uid-a'});
      assert.equal(plusStatusAt(own.state, NOW), 'plus');
      assert.deepEqual(own.effects, []);
      const other = reducePlus(boot.state, {type: 'AUTH_CHANGED', uid: 'uid-b'});
      assert.equal(other.state.entitlement.status, 'unknown');
      assert.deepEqual(other.effects, []);
      const signedOut = reducePlus(first, {type: 'AUTH_CHANGED', uid: null});
      assert.equal(signedOut.state.entitlement.status, 'free');
      assert.equal(signedOut.state.bootCache, null);
      assert.deepEqual(signedOut.effects, [{type: 'clear_cache'}]);
    }
    assert.equal(plusStatusAt(initialPlusState('store', cache(true, FUTURE), NOW), NOW), 'plus');
  });
});

describe('configuration (T4-T6)', () => {
  it('T4: CONFIGURED applies the customer, persists it and identifies only a different desired uid', () => {
    const anonymous = reducePlus(booted('store'), {type: 'CONFIGURED', customer: customer(ANON, true), now: NOW});
    assert.equal(anonymous.state.sdk, 'ready');
    assert.equal(anonymous.state.failures, 0);
    assert.equal(anonymous.state.entitlement.status, 'plus');
    assert.equal(anonymous.state.entitlement.source, 'store');
    assert.equal(anonymous.state.entitlement.checkedAt, NOW);
    assert.equal(anonymous.state.identity.active, ANON);
    assert.deepEqual(types(anonymous.effects), ['persist']);

    const signedIn = play(booted('store'), [{type: 'AUTH_CHANGED', uid: 'uid-a'}]).state;
    const differs = reducePlus(signedIn, {type: 'CONFIGURED', customer: customer(ANON, false), now: NOW});
    assert.deepEqual(differs.effects.at(-1), {type: 'identify', uid: 'uid-a', revision: signedIn.identity.revision});
    const same = reducePlus(signedIn, {type: 'CONFIGURED', customer: customer('uid-a', false), now: NOW});
    assert.deepEqual(types(same.effects), ['persist']);
  });

  it('T5: CONFIGURE_FAILED counts the failure and schedules the retry', () => {
    const {state, effects} = reducePlus(booted('store'), {type: 'CONFIGURE_FAILED', error: {code: 'network', sdkCode: '10'}});
    assert.equal(state.failures, 1);
    assert.equal(state.sdk, 'configuring');
    assert.deepEqual(effects, [{type: 'schedule_retry', delayMs: 5000}]);
  });

  it('backoff follows RETRY_BACKOFF_MS and caps at 300000 ms', () => {
    let state = booted('store');
    const delays: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const next = reducePlus(state, {type: 'CONFIGURE_FAILED', error: {code: 'network', sdkCode: '10'}});
      state = next.state;
      for (const effect of next.effects) if (effect.type === 'schedule_retry') delays.push(effect.delayMs);
    }
    assert.deepEqual(RETRY_BACKOFF_MS, [5000, 15000, 60000, 300000]);
    assert.deepEqual(delays, [5000, 15000, 60000, 300000, 300000, 300000]);
  });

  it('T6: BILLING_UNAVAILABLE marks the SDK unavailable with its message', () => {
    const {state, effects} = reducePlus(readyStore(), {type: 'BILLING_UNAVAILABLE'});
    assert.equal(state.sdk, 'unavailable');
    assert.equal(state.message, 'billing_unavailable');
    assert.deepEqual(effects, []);
    assert.equal(canPurchase(state, NOW), false);
  });
});

describe('identity (T7-T14)', () => {
  it('T7: the same uid changes nothing', () => {
    const state = play(readyStore(), [{type: 'AUTH_CHANGED', uid: 'uid-a'}]).state;
    const again = reducePlus(state, {type: 'AUTH_CHANGED', uid: 'uid-a'});
    assert.equal(again.state, state);
    assert.deepEqual(again.effects, []);
  });

  it('T8: store sign-in bumps the revision, resets offers and identifies a ready SDK', () => {
    const ready = readyStore();
    const {state, effects} = reducePlus(ready, {type: 'AUTH_CHANGED', uid: 'uid-a'});
    assert.equal(state.identity.desired, 'uid-a');
    assert.equal(state.identity.revision, ready.identity.revision + 1);
    assert.equal(state.offers.status, 'idle');
    assert.deepEqual(effects, [{type: 'identify', uid: 'uid-a', revision: state.identity.revision}]);
    const early = reducePlus(booted('store'), {type: 'AUTH_CHANGED', uid: 'uid-a'});
    assert.deepEqual(early.effects, []);
  });

  it('T8: a store sign-in keeps a pending payment pending until Google Play confirms it', () => {
    const pending = play(readyStore(), [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'},
      {type: 'PURCHASE_FAILED', revision: 0, error: {code: 'pending', sdkCode: '20'}},
    ]).state;
    const signedIn = reducePlus(pending, {type: 'AUTH_CHANGED', uid: 'uid-a'}).state;
    assert.deepEqual(signedIn.flow, {kind: 'pending', offerId: MONTHLY.id});
    assert.equal(signedIn.message, 'pending');
    const revision = signedIn.identity.revision;
    const loaded = play(signedIn, [
      {type: 'IDENTITY_SYNCED', revision, previous: customer(ANON, false), customer: customer('uid-a', false), now: NOW},
      {type: 'OFFERS_REQUESTED'},
      {type: 'OFFERS_LOADED', revision, offers: [MONTHLY, ANNUAL]},
    ]).state;
    assert.equal(loaded.offers.status, 'ready');
    assert.deepEqual(loaded.flow, {kind: 'pending', offerId: MONTHLY.id});
    assert.equal(loaded.message, 'pending');
    assert.equal(canPurchase(loaded, NOW), false);
    for (const uid of ['uid-b', null]) assert.equal(reducePlus(loaded, {type: 'AUTH_CHANGED', uid}).state.flow.kind, 'pending');
    const confirmed = reducePlus(loaded, {type: 'CUSTOMER_UPDATED', customer: customer('uid-a', true), now: NOW}).state;
    assert.deepEqual(confirmed.flow, {kind: 'idle'});
    assert.equal(confirmed.message, 'thanks');
    assert.equal(confirmed.entitlement.status, 'plus');
  });

  it('T9: store sign-out bumps the revision and keeps the RevenueCat identity and Plus', () => {
    const plus = play(readyStore(true), [{type: 'AUTH_CHANGED', uid: 'uid-a'}]).state;
    const {state, effects} = reducePlus(plus, {type: 'AUTH_CHANGED', uid: null});
    assert.equal(state.identity.desired, null);
    assert.equal(state.identity.revision, plus.identity.revision + 1);
    assert.equal(state.entitlement.status, 'plus');
    assert.deepEqual(effects, []);
    assert.equal(effects.some((effect) => effect.type === 'reset_identity'), false);
  });

  it('results from an older revision are ignored', () => {
    const ready = readyStore();
    const purchasing = reducePlus(ready, {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state;
    const switched = reducePlus(purchasing, {type: 'AUTH_CHANGED', uid: 'uid-a'}).state;
    const staleOffers = reducePlus(switched, {type: 'OFFERS_LOADED', revision: ready.identity.revision, offers: [MONTHLY]});
    assert.equal(staleOffers.state, switched);
    assert.deepEqual(staleOffers.effects, []);
    const stalePurchase = reducePlus(switched, {type: 'PURCHASE_SUCCEEDED', revision: ready.identity.revision, customer: customer(ANON, true), now: NOW});
    assert.equal(stalePurchase.state, switched);
    assert.deepEqual(stalePurchase.effects, []);
  });

  it('T10: web sign-in loads nothing and reads only the matching cache', () => {
    for (const mode of WEB_MODES) {
      const start = booted(mode, cache(true, FUTURE, 'uid-a'));
      const match = reducePlus(start, {type: 'AUTH_CHANGED', uid: 'uid-a'});
      assert.deepEqual(match.effects, []);
      assert.equal(match.state.sdk, 'unconfigured');
      assert.equal(match.state.identity.revision, start.identity.revision + 1);
      assert.equal(match.state.entitlement.status, 'plus');
      const other = reducePlus(start, {type: 'AUTH_CHANGED', uid: 'uid-b'});
      assert.deepEqual(other.effects, []);
      assert.equal(other.state.entitlement.status, 'unknown');
    }
  });

  it('T11: web sign-out is free and clears the cache', () => {
    for (const mode of WEB_MODES) {
      const signedIn = readyWeb(mode, 'uid-a', true);
      const {state, effects} = reducePlus(signedIn, {type: 'AUTH_CHANGED', uid: null});
      assert.equal(state.identity.desired, null);
      assert.equal(state.identity.revision, signedIn.identity.revision + 1);
      assert.equal(state.entitlement.status, 'free');
      assert.equal(state.entitlement.source, 'none');
      assert.deepEqual(effects, [{type: 'clear_cache'}]);
    }
  });

  it('T12: account deletion resets the RevenueCat identity and clears the cache', () => {
    const plus = play(readyStore(true), [{type: 'AUTH_CHANGED', uid: 'uid-a'}]).state;
    const {state, effects} = reducePlus(plus, {type: 'ACCOUNT_DELETED'});
    assert.equal(state.identity.revision, plus.identity.revision + 1);
    assert.equal(state.entitlement.status, 'free');
    assert.deepEqual(effects, [{type: 'reset_identity', revision: state.identity.revision}, {type: 'clear_cache'}]);
  });

  it('T13: identity sync applies the customer, and the reconcile runs once per revision for anonymous Plus only', () => {
    const signedIn = reducePlus(readyStore(true), {type: 'AUTH_CHANGED', uid: 'uid-a'}).state;
    const revision = signedIn.identity.revision;
    const lost: PlusEvent = {type: 'IDENTITY_SYNCED', revision, previous: customer(ANON, true), customer: customer('uid-a', false), now: NOW};
    const first = reducePlus(signedIn, lost);
    assert.equal(first.state.identity.active, 'uid-a');
    assert.equal(first.state.entitlement.status, 'free');
    assert.equal(first.state.reconciledRevision, revision);
    assert.deepEqual(first.effects.map((effect) => effect.type), ['persist', 'restore']);
    const second = reducePlus(first.state, lost);
    assert.deepEqual(types(second.effects), ['persist']);

    const kept = reducePlus(signedIn, {type: 'IDENTITY_SYNCED', revision, previous: customer(ANON, true), customer: customer('uid-a', true), now: NOW});
    assert.deepEqual(types(kept.effects), ['persist']);
    const wasFree = reducePlus(signedIn, {type: 'IDENTITY_SYNCED', revision, previous: customer(ANON, false), customer: customer('uid-a', false), now: NOW});
    assert.deepEqual(types(wasFree.effects), ['persist']);
    const identified = reducePlus(signedIn, {type: 'IDENTITY_SYNCED', revision, previous: customer('uid-b', true), customer: customer('uid-a', false), now: NOW});
    assert.deepEqual(types(identified.effects), ['persist']);
  });

  it('T13: on the web identity sync makes the SDK ready', () => {
    const configuring = play(booted('play_link'), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'}]).state;
    assert.equal(configuring.sdk, 'configuring');
    const {state, effects} = reducePlus(configuring, {type: 'IDENTITY_SYNCED', revision: configuring.identity.revision, previous: null, customer: customer('uid-a', true), now: NOW});
    assert.equal(state.sdk, 'ready');
    assert.equal(state.entitlement.status, 'plus');
    assert.deepEqual(types(effects), ['persist']);
  });

  it('T14: identity failure counts and schedules a retry', () => {
    const signedIn = reducePlus(readyStore(), {type: 'AUTH_CHANGED', uid: 'uid-a'}).state;
    const {state, effects} = reducePlus(signedIn, {type: 'IDENTITY_FAILED', revision: signedIn.identity.revision, error: {code: 'network', sdkCode: '10'}});
    assert.equal(state.failures, signedIn.failures + 1);
    assert.deepEqual(effects, [{type: 'schedule_retry', delayMs: 5000}]);
  });
});

describe('customer and offers (T15-T19)', () => {
  it('T15: customer updates apply only to a ready SDK, and a pending purchase unlocks with thanks', () => {
    const unready = reducePlus(booted('store'), {type: 'CUSTOMER_UPDATED', customer: customer(ANON, true), now: NOW});
    assert.deepEqual(unready.effects, []);
    assert.equal(unready.state.entitlement.status, 'unknown');

    const pending = play(readyStore(), [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'},
      {type: 'PURCHASE_FAILED', revision: 0, error: {code: 'pending', sdkCode: '20'}},
    ]).state;
    assert.equal(pending.flow.kind, 'pending');
    const {state, effects} = reducePlus(pending, {type: 'CUSTOMER_UPDATED', customer: customer(ANON, true), now: NOW});
    assert.deepEqual(state.flow, {kind: 'idle'});
    assert.equal(state.message, 'thanks');
    assert.equal(state.entitlement.status, 'plus');
    assert.deepEqual(types(effects), ['persist']);
  });

  it('T16: refresh fetches a fresh customer only when ready', () => {
    assert.deepEqual(reducePlus(readyStore(), {type: 'REFRESH_REQUESTED'}).effects, [{type: 'fetch_customer', revision: 0, fresh: true}]);
    assert.deepEqual(reducePlus(booted('store'), {type: 'REFRESH_REQUESTED'}).effects, []);
  });

  it('T17: offers load when idle, failed or from an older revision, and never twice at once', () => {
    const configured = reducePlus(booted('store'), {type: 'CONFIGURED', customer: customer(ANON, false), now: NOW}).state;
    const loading = reducePlus(configured, {type: 'OFFERS_REQUESTED'});
    assert.equal(loading.state.offers.status, 'loading');
    assert.deepEqual(loading.effects, [{type: 'fetch_offers', revision: 0}]);
    assert.deepEqual(reducePlus(loading.state, {type: 'OFFERS_REQUESTED'}).effects, []);
    const failed = reducePlus(loading.state, {type: 'OFFERS_FAILED', revision: 0, error: {code: 'network', sdkCode: '10'}}).state;
    assert.deepEqual(reducePlus(failed, {type: 'OFFERS_REQUESTED'}).effects, [{type: 'fetch_offers', revision: 0}]);
    const switched = reducePlus(readyStore(), {type: 'AUTH_CHANGED', uid: null}).state;
    assert.deepEqual(reducePlus(switched, {type: 'OFFERS_REQUESTED'}).effects, [{type: 'fetch_offers', revision: switched.identity.revision}]);
    assert.deepEqual(reducePlus(readyStore(), {type: 'OFFERS_REQUESTED'}).effects, []);
    assert.deepEqual(reducePlus(booted('store'), {type: 'OFFERS_REQUESTED'}).effects, []);
    assert.deepEqual(reducePlus(readyWeb('play_link'), {type: 'OFFERS_REQUESTED'}).effects, []);
  });

  it('T18: loaded offers are ready, or empty when there are none', () => {
    assert.equal(readyStore().offers.status, 'ready');
    assert.deepEqual(readyStore().offers.items, [MONTHLY, ANNUAL]);
    assert.equal(readyStore(false, []).offers.status, 'empty');
  });

  it('T19: failed offers wait for the user to retry', () => {
    const configured = reducePlus(booted('store'), {type: 'CONFIGURED', customer: customer(ANON, false), now: NOW}).state;
    const loading = reducePlus(configured, {type: 'OFFERS_REQUESTED'}).state;
    const {state, effects} = reducePlus(loading, {type: 'OFFERS_FAILED', revision: 0, error: {code: 'store', sdkCode: '2'}});
    assert.equal(state.offers.status, 'error');
    assert.deepEqual(effects, []);
  });
});

describe('purchase (T20-T26)', () => {
  it('T20: a valid request starts the purchase and tracks purchase_start', () => {
    const {state, effects} = reducePlus(readyStore(), {type: 'PURCHASE_REQUESTED', offerId: ANNUAL.id, placement: 'list_limit'});
    assert.deepEqual(state.flow, {kind: 'purchasing', offerId: ANNUAL.id});
    assert.equal(state.message, null);
    assert.deepEqual(effects, [
      {type: 'purchase', offerId: ANNUAL.id, revision: 0},
      {type: 'track', event: {name: 'purchase_start', params: {package: 'annual', placement: 'list_limit'}}},
    ]);
  });

  it('T21: no purchase while Plus, while purchasing, in play_link, in web_checkout without a uid, or for an unknown offer', () => {
    const request: PlusEvent = {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'};
    const purchasing = reducePlus(readyStore(), request).state;
    const webCheckoutSignedOut: PlusState = {...readyWeb('web_checkout'), identity: {desired: null, active: null, revision: 9}, offers: {status: 'ready', items: [MONTHLY], revision: 9}};
    const playLink: PlusState = {...readyWeb('play_link'), offers: {status: 'ready', items: [MONTHLY], revision: 1}};
    for (const blocked of [readyStore(true), purchasing, playLink, webCheckoutSignedOut]) {
      const {state, effects} = reducePlus(blocked, request);
      assert.equal(state.message, 'offer_unavailable');
      assert.deepEqual(effects, []);
    }
    const unknownOffer = reducePlus(readyStore(), {type: 'PURCHASE_REQUESTED', offerId: 'default:$rc_lifetime', placement: 'plus_route'});
    assert.equal(unknownOffer.state.message, 'offer_unavailable');
    assert.deepEqual(unknownOffer.effects, []);
  });

  it('T22: success applies the customer, persists it and reports granted or not_granted', () => {
    const purchasing = reducePlus(readyStore(), {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state;
    const granted = reducePlus(purchasing, {type: 'PURCHASE_SUCCEEDED', revision: 0, customer: customer(ANON, true), now: NOW});
    assert.deepEqual(granted.state.flow, {kind: 'idle'});
    assert.equal(granted.state.message, 'thanks');
    assert.equal(adsEntitlement(granted.state, NOW), 'plus');
    assert.deepEqual(types(granted.effects), ['persist', 'track']);
    assert.deepEqual(tracked(granted.effects), [{name: 'purchase_result', params: {result: 'granted', package: 'monthly', error_code: 'none'}}]);
    const notGranted = reducePlus(purchasing, {type: 'PURCHASE_SUCCEEDED', revision: 0, customer: customer(ANON, false), now: NOW});
    assert.equal(notGranted.state.message, 'not_granted');
    assert.deepEqual(tracked(notGranted.effects), [{name: 'purchase_result', params: {result: 'not_granted', package: 'monthly', error_code: 'none'}}]);
  });

  it('T23-T26: failures set the flow, the message and the purchase_result payload', () => {
    const purchasing = reducePlus(readyStore(), {type: 'PURCHASE_REQUESTED', offerId: ANNUAL.id, placement: 'plus_route'}).state;
    const cases = [
      {code: 'pending', sdkCode: '20', flow: {kind: 'pending', offerId: ANNUAL.id}, message: 'pending', result: 'pending'},
      {code: 'cancelled', sdkCode: '1', flow: {kind: 'idle'}, message: null, result: 'cancelled'},
      {code: 'already_owned', sdkCode: '6', flow: {kind: 'idle'}, message: 'already_owned', result: 'already_owned'},
      {code: 'network', sdkCode: '10', flow: {kind: 'idle'}, message: 'purchase_failed', result: 'failed'},
      {code: 'unknown', sdkCode: null, flow: {kind: 'idle'}, message: 'purchase_failed', result: 'failed'},
    ] as const;
    for (const item of cases) {
      const {state, effects} = reducePlus(purchasing, {type: 'PURCHASE_FAILED', revision: 0, error: {code: item.code, sdkCode: item.sdkCode}});
      assert.deepEqual(state.flow, item.flow);
      assert.equal(state.message, item.message);
      assert.deepEqual(tracked(effects), [{name: 'purchase_result', params: {result: item.result, package: 'annual', error_code: item.code}}]);
    }
  });
});

describe('restore (T27-T29)', () => {
  it('T27: restore starts from idle or pending, not while purchasing or before the SDK is ready', () => {
    const idle = reducePlus(readyStore(), {type: 'RESTORE_REQUESTED', reason: 'user'});
    assert.deepEqual(idle.state.flow, {kind: 'restoring'});
    assert.deepEqual(idle.effects, [{type: 'restore', revision: 0}]);
    const pending = play(readyStore(), [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'},
      {type: 'PURCHASE_FAILED', revision: 0, error: {code: 'pending', sdkCode: '20'}},
    ]).state;
    assert.deepEqual(reducePlus(pending, {type: 'RESTORE_REQUESTED', reason: 'user'}).effects, [{type: 'restore', revision: 0}]);
    const purchasing = reducePlus(readyStore(), {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state;
    assert.deepEqual(reducePlus(purchasing, {type: 'RESTORE_REQUESTED', reason: 'user'}).effects, []);
    assert.deepEqual(reducePlus(booted('store'), {type: 'RESTORE_REQUESTED', reason: 'user'}).effects, []);
  });

  it('T28: a user restore reports thanks or restore_none; the reconcile stays silent', () => {
    const restoring = reducePlus(readyStore(), {type: 'RESTORE_REQUESTED', reason: 'user'}).state;
    const found = reducePlus(restoring, {type: 'RESTORE_SUCCEEDED', revision: 0, customer: customer(ANON, true), now: NOW});
    assert.equal(found.state.message, 'thanks');
    assert.deepEqual(found.state.flow, {kind: 'idle'});
    assert.deepEqual(types(found.effects), ['persist', 'track']);
    assert.deepEqual(tracked(found.effects), [{name: 'restore_result', params: {result: 'restored', reason: 'user'}}]);
    const none = reducePlus(restoring, {type: 'RESTORE_SUCCEEDED', revision: 0, customer: customer(ANON, false), now: NOW});
    assert.equal(none.state.message, 'restore_none');
    assert.deepEqual(tracked(none.effects), [{name: 'restore_result', params: {result: 'none', reason: 'user'}}]);

    const reconciling = reducePlus(readyStore(), {type: 'AUTH_CHANGED', uid: 'uid-a'}).state;
    const reconciled = reducePlus(reconciling, {type: 'RESTORE_SUCCEEDED', revision: reconciling.identity.revision, customer: customer('uid-a', true), now: NOW});
    assert.equal(reconciled.state.message, null);
    assert.equal(reconciled.state.entitlement.status, 'plus');
    assert.deepEqual(tracked(reconciled.effects), [{name: 'restore_result', params: {result: 'restored', reason: 'post_login_reconcile'}}]);
  });

  it('T29: a failed user restore says so; a failed reconcile is silent', () => {
    const restoring = reducePlus(readyStore(), {type: 'RESTORE_REQUESTED', reason: 'user'}).state;
    const failed = reducePlus(restoring, {type: 'RESTORE_FAILED', revision: 0, error: {code: 'network', sdkCode: '10'}});
    assert.equal(failed.state.message, 'restore_failed');
    assert.deepEqual(failed.state.flow, {kind: 'idle'});
    assert.deepEqual(tracked(failed.effects), [{name: 'restore_result', params: {result: 'failed', reason: 'user'}}]);
    const silent = reducePlus(readyStore(), {type: 'RESTORE_FAILED', revision: 0, error: {code: 'network', sdkCode: '10'}});
    assert.equal(silent.state.message, null);
    assert.deepEqual(tracked(silent.effects), [{name: 'restore_result', params: {result: 'failed', reason: 'post_login_reconcile'}}]);
  });
});

describe('retries and messages (T30-T31)', () => {
  it('T30: a due retry configures in store mode and identifies on the web', () => {
    const failedStore = reducePlus(booted('store'), {type: 'CONFIGURE_FAILED', error: {code: 'network', sdkCode: '10'}}).state;
    assert.deepEqual(reducePlus(failedStore, {type: 'RETRY_DUE'}).effects, [{type: 'configure'}]);
    const configuring = play(booted('play_link'), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'}]).state;
    const failedWeb = reducePlus(configuring, {type: 'IDENTITY_FAILED', revision: configuring.identity.revision, error: {code: 'network', sdkCode: '10'}}).state;
    assert.deepEqual(reducePlus(failedWeb, {type: 'RETRY_DUE'}).effects, [{type: 'identify', uid: 'uid-a', revision: configuring.identity.revision}]);
    assert.deepEqual(reducePlus(readyStore(), {type: 'RETRY_DUE'}).effects, []);
  });

  it('T31: dismissing clears the message', () => {
    const shown = reducePlus(readyStore(), {type: 'BILLING_UNAVAILABLE'}).state;
    const {state, effects} = reducePlus(shown, {type: 'MESSAGE_DISMISSED'});
    assert.equal(state.message, null);
    assert.deepEqual(effects, []);
  });
});

describe('web identify (T32-T35)', () => {
  it('T32: a signed-in, unconfigured web SDK starts identifying', () => {
    const signedIn = play(booted('play_link'), [{type: 'AUTH_CHANGED', uid: 'uid-a'}]).state;
    const {state, effects} = reducePlus(signedIn, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'});
    assert.equal(state.sdk, 'configuring');
    assert.deepEqual(effects, [{type: 'identify', uid: 'uid-a', revision: signedIn.identity.revision}]);
  });

  it('T33: another account on a ready SDK identifies again', () => {
    const switched = reducePlus(readyWeb('play_link', 'uid-a'), {type: 'AUTH_CHANGED', uid: 'uid-b'}).state;
    const {state, effects} = reducePlus(switched, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'});
    assert.equal(state.sdk, 'configuring');
    assert.deepEqual(effects, [{type: 'identify', uid: 'uid-b', revision: switched.identity.revision}]);
  });

  it('T34: a stale cache on a ready, current SDK fetches a fresh customer', () => {
    const ready = readyWeb('play_link');
    assert.deepEqual(reducePlus(ready, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'stale_cache'}).effects, [{type: 'fetch_customer', revision: ready.identity.revision, fresh: true}]);
  });

  it('T35: everything else is a no-op', () => {
    const configuring = play(booted('play_link'), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'}]).state;
    const signedOut = play(booted('play_link'), [{type: 'AUTH_CHANGED', uid: null}]).state;
    const ready = readyWeb('play_link');
    const cases: [PlusState, 'paywall' | 'gate' | 'stale_cache'][] = [
      [signedOut, 'paywall'],
      [configuring, 'paywall'],
      [readyStore(), 'paywall'],
      [ready, 'paywall'],
      [ready, 'gate'],
    ];
    for (const [state, reason] of cases) {
      const next = reducePlus(state, {type: 'WEB_IDENTIFY_REQUESTED', reason});
      assert.equal(next.state, state);
      assert.deepEqual(next.effects, []);
    }
  });

  it('the web flow loads the SDK once, waits while configuring and identifies again after a switch', () => {
    const signedIn = reducePlus(booted('play_link'), {type: 'AUTH_CHANGED', uid: 'uid-a'});
    assert.deepEqual(signedIn.effects, []);
    const first = reducePlus(signedIn.state, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'});
    assert.deepEqual(types(first.effects), ['identify']);
    assert.deepEqual(reducePlus(first.state, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'}).effects, []);
    const ready = reducePlus(first.state, {type: 'IDENTITY_SYNCED', revision: first.state.identity.revision, previous: null, customer: customer('uid-a', false), now: NOW}).state;
    const switched = reducePlus(ready, {type: 'AUTH_CHANGED', uid: 'uid-b'});
    assert.deepEqual(switched.effects, []);
    assert.deepEqual(types(reducePlus(switched.state, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'}).effects), ['identify']);
    assert.deepEqual(types(reducePlus(ready, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'stale_cache'}).effects), ['fetch_customer']);
  });
});

describe('selectors', () => {
  it('canPurchase needs a ready SDK, an idle flow, ready offers, no Plus, and store mode or a signed-in web checkout', () => {
    assert.equal(canPurchase(readyStore(), NOW), true);
    assert.equal(canPurchase(readyStore(true), NOW), false);
    assert.equal(canPurchase(booted('store'), NOW), false);
    assert.equal(canPurchase(readyStore(false, []), NOW), false);
    assert.equal(canPurchase(reducePlus(readyStore(), {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state, NOW), false);
    const checkout = play(readyWeb('web_checkout'), [{type: 'OFFERS_REQUESTED'}]).state;
    const loaded = reducePlus(checkout, {type: 'OFFERS_LOADED', revision: checkout.identity.revision, offers: [MONTHLY]}).state;
    assert.equal(canPurchase(loaded, NOW), true);
    assert.equal(canPurchase({...loaded, identity: {...loaded.identity, active: null}}, NOW), false);
    assert.equal(canPurchase({...loaded, mode: 'play_link'}, NOW), false);
  });

  it('plusStatusAt flips to free at expiresAt', () => {
    const state = reducePlus(booted('store'), {type: 'CONFIGURED', customer: customer(ANON, true, {expiresAt: FUTURE}), now: NOW}).state;
    const expiry = Date.parse(FUTURE);
    assert.equal(plusStatusAt(state, expiry - 1), 'plus');
    assert.equal(plusStatusAt(state, expiry), 'free');
    const lifetime = reducePlus(booted('store'), {type: 'CONFIGURED', customer: customer(ANON, true, {expiresAt: null}), now: NOW}).state;
    assert.equal(plusStatusAt(lifetime, expiry * 2), 'plus');
    assert.equal(plusStatusAt(booted('store'), NOW), 'unknown');
  });

  it('adsEntitlement is unknown until the first answer when there is no cache', () => {
    assert.equal(adsEntitlement(initialPlusState('store'), NOW), 'unknown');
    assert.equal(adsEntitlement(booted('store'), NOW), 'unknown');
    assert.equal(adsEntitlement(booted('store', cache(true, FUTURE)), NOW), 'plus');
    assert.equal(adsEntitlement(booted('store', cache(true, PAST)), NOW), 'free');
    assert.equal(adsEntitlement(initialPlusState('store', cache(true, FUTURE), NOW), NOW), 'plus');
    assert.equal(adsEntitlement(readyStore(), NOW), 'free');
  });
});
