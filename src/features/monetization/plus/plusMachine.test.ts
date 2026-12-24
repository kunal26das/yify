import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {EntitlementSnapshot, PlusEntitlement} from '../public/types';
import {FREE_ENTITLEMENT} from './entitlementCache';
import type {PlusMode} from './mode';
import type {CustomerSnapshot, IdentifyReason, PlusEffect, PlusEvent, PlusOffer, PlusState, PlusTransition} from './plusMachine';
import {adsEntitlement, canPurchase, initialPlusState, isIdentified, plusStatusAt, reducePlus, RETRY_BACKOFF_MS} from './plusMachine';

const NOW = Date.parse('2026-12-01T00:00:00.000Z');
const FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2026-11-01T00:00:00.000Z';
const MODES: readonly PlusMode[] = ['web_checkout', 'web_link'];

const MONTHLY: PlusOffer = {
  id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD',
};
const ANNUAL: PlusOffer = {
  id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', pricePerMonthLabel: '$0.83', priceMicros: 10_000_000, currencyCode: 'USD',
};

function snapshot(active: boolean, extra: Partial<EntitlementSnapshot> = {}): EntitlementSnapshot {
  return {
    active,
    productId: active ? 'remove_ads_monthly_web' : null,
    store: active ? 'rc_billing' : null,
    expiresAt: active ? FUTURE : null,
    willRenew: active,
    billingIssue: false,
    managementUrl: null,
    ...extra,
  };
}

function customer(appUserId: string, active: boolean, extra: Partial<EntitlementSnapshot> = {}): CustomerSnapshot {
  return {appUserId, entitlement: snapshot(active, extra)};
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

function identifiedState(mode: PlusMode, uid = 'uid-a', active = false, extra: Partial<EntitlementSnapshot> = {}): PlusState {
  const signedIn = play(booted(mode), [{type: 'AUTH_CHANGED', uid}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'}]).state;
  return reducePlus(signedIn, {type: 'IDENTITY_SYNCED', revision: signedIn.identity.revision, customer: customer(uid, active, extra), now: NOW}).state;
}

function checkoutReady(active = false, offers: PlusOffer[] = [MONTHLY, ANNUAL]): PlusState {
  const identified = identifiedState('web_checkout', 'uid-a', active);
  return play(identified, [{type: 'OFFERS_REQUESTED'}, {type: 'OFFERS_LOADED', revision: identified.identity.revision, offers}]).state;
}

function revisionOf(state: PlusState): number {
  return state.identity.revision;
}

function types(effects: readonly PlusEffect[]): string[] {
  return effects.map((effect) => effect.type);
}

function tracked(effects: readonly PlusEffect[]): unknown[] {
  return effects.flatMap((effect) => (effect.type === 'track' ? [effect.event] : []));
}

describe('BOOT (T1, T3)', () => {
  it('T1: without a key both modes are unavailable and apply the cache rule, free when nothing matches', () => {
    const cases: [string | null | undefined, PlusEntitlement | null, string][] = [
      [undefined, null, 'free'],
      [undefined, cache(true, FUTURE, 'uid-a'), 'plus'],
      [undefined, cache(true, PAST, 'uid-a'), 'free'],
      ['uid-a', cache(true, FUTURE, 'uid-a'), 'plus'],
      ['uid-b', cache(true, FUTURE, 'uid-a'), 'free'],
      [null, cache(true, FUTURE, 'uid-a'), 'free'],
    ];
    for (const mode of MODES) {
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

  it('T3: both modes stay unconfigured and keep the cache aside; until AUTH_CHANGED the cached status stands, then only the matching cache counts', () => {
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
    for (const mode of MODES) {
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

  it('the first client state already reports the cached status, which T10 keeps for its own account and T11 drops', () => {
    for (const mode of MODES) {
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
  });
});

describe('identity (T7, T10-T14)', () => {
  it('T7: the same uid changes nothing', () => {
    for (const mode of MODES) {
      const state = identifiedState(mode);
      const again = reducePlus(state, {type: 'AUTH_CHANGED', uid: 'uid-a'});
      assert.equal(again.state, state);
      assert.deepEqual(again.effects, []);
    }
  });

  it('T10: sign-in loads nothing and reads only the matching cache', () => {
    for (const mode of MODES) {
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

  it('T11: sign-out is free, clears the cache and leaves any checkout wait', () => {
    for (const mode of MODES) {
      const signedIn = identifiedState(mode, 'uid-a', true);
      const {state, effects} = reducePlus(signedIn, {type: 'AUTH_CHANGED', uid: null});
      assert.equal(state.identity.desired, null);
      assert.equal(state.identity.active, null);
      assert.equal(state.identity.revision, signedIn.identity.revision + 1);
      assert.equal(state.entitlement.status, 'free');
      assert.equal(state.entitlement.source, 'none');
      assert.deepEqual(effects, [{type: 'clear_cache'}]);
    }
    const waiting = reducePlus(identifiedState('web_link'), {type: 'CHECKOUT_OPENED', placement: 'you_card'}).state;
    assert.deepEqual(reducePlus(waiting, {type: 'AUTH_CHANGED', uid: null}).state.flow, {kind: 'idle'});
  });

  it('T12: account deletion makes the app free, forgets the account and clears the cache without a store call', () => {
    for (const mode of MODES) {
      const plus = identifiedState(mode, 'uid-a', true);
      const {state, effects} = reducePlus(plus, {type: 'ACCOUNT_DELETED'});
      assert.equal(state.identity.revision, plus.identity.revision + 1);
      assert.deepEqual(state.identity, {desired: null, active: null, revision: state.identity.revision});
      assert.equal(state.entitlement.status, 'free');
      assert.equal(state.bootCache, null);
      assert.deepEqual(effects, [{type: 'clear_cache'}]);
      const late = reducePlus(state, {type: 'IDENTITY_SYNCED', revision: plus.identity.revision, customer: customer('uid-a', true), now: NOW});
      assert.equal(late.state, state);
    }
    const configuring = play(booted('web_link'), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'account'}]).state;
    assert.equal(reducePlus(configuring, {type: 'ACCOUNT_DELETED'}).state.sdk, 'unconfigured');
  });

  it('T13: identity sync makes the SDK ready, applies the account and persists it', () => {
    for (const mode of MODES) {
      const configuring = play(booted(mode), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'}]).state;
      assert.equal(configuring.sdk, 'configuring');
      const {state, effects} = reducePlus(configuring, {type: 'IDENTITY_SYNCED', revision: configuring.identity.revision, customer: customer('uid-a', true), now: NOW});
      assert.equal(state.sdk, 'ready');
      assert.equal(state.identity.active, 'uid-a');
      assert.equal(state.entitlement.status, 'plus');
      assert.equal(state.entitlement.source, 'store');
      assert.equal(state.entitlement.appUserId, 'uid-a');
      assert.equal(state.entitlement.checkedAt, NOW);
      assert.equal(state.failures, 0);
      assert.deepEqual(effects, [{type: 'persist', entitlement: state.entitlement}]);
    }
  });

  it('T14: identity failure counts and schedules a retry on RETRY_BACKOFF_MS, capped at 300000 ms', () => {
    let state = play(booted('web_link'), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'account'}]).state;
    const delays: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const next = reducePlus(state, {type: 'IDENTITY_FAILED', revision: state.identity.revision, error: {code: 'network', sdkCode: null}});
      assert.equal(next.state.failures, state.failures + 1);
      assert.equal(next.state.sdk, 'configuring');
      state = next.state;
      for (const effect of next.effects) if (effect.type === 'schedule_retry') delays.push(effect.delayMs);
    }
    assert.deepEqual(RETRY_BACKOFF_MS, [5000, 15000, 60000, 300000]);
    assert.deepEqual(delays, [5000, 15000, 60000, 300000, 300000, 300000]);
  });

  it('results from an older revision are ignored', () => {
    const ready = checkoutReady();
    const purchasing = reducePlus(ready, {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state;
    const switched = reducePlus(purchasing, {type: 'AUTH_CHANGED', uid: 'uid-b'}).state;
    for (const event of [
      {type: 'OFFERS_LOADED', revision: revisionOf(ready), offers: [MONTHLY]},
      {type: 'PURCHASE_SUCCEEDED', revision: revisionOf(ready), customer: customer('uid-a', true), now: NOW},
      {type: 'CUSTOMER_UPDATED', revision: revisionOf(ready), customer: customer('uid-a', true), now: NOW},
      {type: 'RESTORE_SUCCEEDED', revision: revisionOf(ready), customer: customer('uid-a', true), now: NOW},
      {type: 'IDENTITY_FAILED', revision: revisionOf(ready), error: {code: 'network', sdkCode: null}},
    ] satisfies PlusEvent[]) {
      const stale = reducePlus(switched, event);
      assert.equal(stale.state, switched, event.type);
      assert.deepEqual(stale.effects, [], event.type);
    }
  });
});

describe('customer and offers (T15-T19)', () => {
  it('T15: a customer update applies only to the identified account, and a pending purchase unlocks with thanks', () => {
    const unready = booted('web_link');
    assert.deepEqual(reducePlus(unready, {type: 'CUSTOMER_UPDATED', revision: 0, customer: customer('uid-a', true), now: NOW}).effects, []);
    const signedOut = reducePlus(identifiedState('web_link', 'uid-a', true), {type: 'AUTH_CHANGED', uid: null}).state;
    assert.equal(signedOut.sdk, 'ready');
    const leftover = reducePlus(signedOut, {type: 'CUSTOMER_UPDATED', revision: revisionOf(signedOut), customer: customer('uid-a', true), now: NOW});
    assert.equal(leftover.state, signedOut);
    assert.equal(plusStatusAt(leftover.state, NOW), 'free');
    const ready = identifiedState('web_link');
    const stranger = reducePlus(ready, {type: 'CUSTOMER_UPDATED', revision: revisionOf(ready), customer: customer('uid-b', true), now: NOW});
    assert.equal(stranger.state, ready);
    const own = reducePlus(ready, {type: 'CUSTOMER_UPDATED', revision: revisionOf(ready), customer: customer('uid-a', true), now: NOW});
    assert.equal(own.state.entitlement.status, 'plus');
    assert.deepEqual(types(own.effects), ['persist']);

    const base = checkoutReady();
    const pending = play(base, [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'},
      {type: 'PURCHASE_FAILED', revision: revisionOf(base), error: {code: 'pending', sdkCode: '20'}},
    ]).state;
    assert.equal(pending.flow.kind, 'pending');
    const {state, effects} = reducePlus(pending, {type: 'CUSTOMER_UPDATED', revision: revisionOf(base), customer: customer('uid-a', true), now: NOW});
    assert.deepEqual(state.flow, {kind: 'idle'});
    assert.equal(state.message, 'thanks');
    assert.equal(state.entitlement.status, 'plus');
    assert.deepEqual(types(effects), ['persist']);
  });

  it('T16: refresh reads the account again only once it is identified', () => {
    for (const mode of MODES) {
      const ready = identifiedState(mode);
      assert.deepEqual(reducePlus(ready, {type: 'REFRESH_REQUESTED'}).effects, [{type: 'fetch_customer', revision: revisionOf(ready)}]);
      assert.deepEqual(reducePlus(booted(mode), {type: 'REFRESH_REQUESTED'}).effects, []);
      assert.deepEqual(reducePlus(reducePlus(ready, {type: 'AUTH_CHANGED', uid: null}).state, {type: 'REFRESH_REQUESTED'}).effects, []);
      assert.deepEqual(reducePlus(reducePlus(ready, {type: 'AUTH_CHANGED', uid: 'uid-b'}).state, {type: 'REFRESH_REQUESTED'}).effects, []);
    }
  });

  it('T17: offers load on the website for the identified account when idle, failed or from an older revision, and never twice at once', () => {
    const identified = identifiedState('web_checkout');
    const loading = reducePlus(identified, {type: 'OFFERS_REQUESTED'});
    assert.equal(loading.state.offers.status, 'loading');
    assert.deepEqual(loading.effects, [{type: 'fetch_offers', revision: revisionOf(identified)}]);
    assert.deepEqual(reducePlus(loading.state, {type: 'OFFERS_REQUESTED'}).effects, []);
    const failed = reducePlus(loading.state, {type: 'OFFERS_FAILED', revision: revisionOf(identified), error: {code: 'network', sdkCode: '10'}}).state;
    assert.deepEqual(reducePlus(failed, {type: 'OFFERS_REQUESTED'}).effects, [{type: 'fetch_offers', revision: revisionOf(identified)}]);
    assert.deepEqual(reducePlus(checkoutReady(), {type: 'OFFERS_REQUESTED'}).effects, []);
    const signedOut = reducePlus(checkoutReady(), {type: 'AUTH_CHANGED', uid: null}).state;
    assert.deepEqual(reducePlus(signedOut, {type: 'OFFERS_REQUESTED'}).effects, []);
    assert.deepEqual(reducePlus(booted('web_checkout'), {type: 'OFFERS_REQUESTED'}).effects, []);
    assert.deepEqual(reducePlus(identifiedState('web_link'), {type: 'OFFERS_REQUESTED'}).effects, []);
  });

  it('T18: loaded offers are ready, or empty when there are none', () => {
    assert.equal(checkoutReady().offers.status, 'ready');
    assert.deepEqual(checkoutReady().offers.items, [MONTHLY, ANNUAL]);
    assert.equal(checkoutReady(false, []).offers.status, 'empty');
  });

  it('T19: failed offers wait for the user to retry', () => {
    const identified = identifiedState('web_checkout');
    const loading = reducePlus(identified, {type: 'OFFERS_REQUESTED'}).state;
    const {state, effects} = reducePlus(loading, {type: 'OFFERS_FAILED', revision: revisionOf(identified), error: {code: 'store', sdkCode: '2'}});
    assert.equal(state.offers.status, 'error');
    assert.deepEqual(effects, []);
  });
});

describe('purchase on the website (T20-T26)', () => {
  it('T20: a valid request starts the purchase and tracks purchase_start', () => {
    const ready = checkoutReady();
    const {state, effects} = reducePlus(ready, {type: 'PURCHASE_REQUESTED', offerId: ANNUAL.id, placement: 'list_limit'});
    assert.deepEqual(state.flow, {kind: 'purchasing', offerId: ANNUAL.id});
    assert.equal(state.message, null);
    assert.deepEqual(effects, [
      {type: 'purchase', offerId: ANNUAL.id, revision: revisionOf(ready)},
      {type: 'track', event: {name: 'purchase_start', params: {package: 'annual', placement: 'list_limit'}}},
    ]);
  });

  it('T21: no purchase while Plus, while purchasing, in the apps, signed out, during an account switch or for an unknown offer', () => {
    const request: PlusEvent = {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'};
    const ready = checkoutReady();
    const purchasing = reducePlus(ready, request).state;
    const apps: PlusState = {...identifiedState('web_link'), offers: {status: 'ready', items: [MONTHLY], revision: revisionOf(identifiedState('web_link'))}};
    const signedOut: PlusState = {...ready, identity: {desired: null, active: null, revision: revisionOf(ready)}};
    const switching: PlusState = {...ready, identity: {...ready.identity, desired: 'uid-b'}};
    for (const blocked of [checkoutReady(true), purchasing, apps, signedOut, switching]) {
      const {state, effects} = reducePlus(blocked, request);
      assert.equal(state.message, 'offer_unavailable');
      assert.deepEqual(effects, []);
    }
    const unknownOffer = reducePlus(ready, {type: 'PURCHASE_REQUESTED', offerId: 'default:$rc_lifetime', placement: 'plus_route'});
    assert.equal(unknownOffer.state.message, 'offer_unavailable');
    assert.deepEqual(unknownOffer.effects, []);
  });

  it('T22: success applies the customer, persists it and reports granted or not_granted', () => {
    const ready = checkoutReady();
    const purchasing = reducePlus(ready, {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state;
    const granted = reducePlus(purchasing, {type: 'PURCHASE_SUCCEEDED', revision: revisionOf(ready), customer: customer('uid-a', true), now: NOW});
    assert.deepEqual(granted.state.flow, {kind: 'idle'});
    assert.equal(granted.state.message, 'thanks');
    assert.equal(adsEntitlement(granted.state, NOW), 'plus');
    assert.deepEqual(types(granted.effects), ['persist', 'track']);
    assert.deepEqual(tracked(granted.effects), [{name: 'purchase_result', params: {result: 'granted', package: 'monthly', error_code: 'none'}}]);
    const notGranted = reducePlus(purchasing, {type: 'PURCHASE_SUCCEEDED', revision: revisionOf(ready), customer: customer('uid-a', false), now: NOW});
    assert.equal(notGranted.state.message, 'not_granted');
    assert.deepEqual(tracked(notGranted.effects), [{name: 'purchase_result', params: {result: 'not_granted', package: 'monthly', error_code: 'none'}}]);
  });

  it('T23-T26: failures set the flow, the message and the purchase_result payload', () => {
    const ready = checkoutReady();
    const purchasing = reducePlus(ready, {type: 'PURCHASE_REQUESTED', offerId: ANNUAL.id, placement: 'plus_route'}).state;
    const cases = [
      {code: 'pending', sdkCode: '20', flow: {kind: 'pending', offerId: ANNUAL.id}, message: 'pending', result: 'pending'},
      {code: 'cancelled', sdkCode: '1', flow: {kind: 'idle'}, message: null, result: 'cancelled'},
      {code: 'already_owned', sdkCode: '6', flow: {kind: 'idle'}, message: 'already_owned', result: 'already_owned'},
      {code: 'not_allowed', sdkCode: null, flow: {kind: 'idle'}, message: 'purchase_failed', result: 'failed'},
      {code: 'product_unavailable', sdkCode: null, flow: {kind: 'idle'}, message: 'purchase_failed', result: 'failed'},
      {code: 'network', sdkCode: '10', flow: {kind: 'idle'}, message: 'purchase_failed', result: 'failed'},
      {code: 'unknown', sdkCode: null, flow: {kind: 'idle'}, message: 'purchase_failed', result: 'failed'},
    ] as const;
    for (const item of cases) {
      const {state, effects} = reducePlus(purchasing, {type: 'PURCHASE_FAILED', revision: revisionOf(ready), error: {code: item.code, sdkCode: item.sdkCode}});
      assert.deepEqual(state.flow, item.flow, item.code);
      assert.equal(state.message, item.message, item.code);
      assert.deepEqual(tracked(effects), [{name: 'purchase_result', params: {result: item.result, package: 'annual', error_code: item.code}}], item.code);
    }
  });
});

describe('restore (T27-T29)', () => {
  it('T27: restore starts from idle or pending for the identified account only', () => {
    const ready = checkoutReady();
    const idle = reducePlus(ready, {type: 'RESTORE_REQUESTED'});
    assert.deepEqual(idle.state.flow, {kind: 'restoring'});
    assert.deepEqual(idle.effects, [{type: 'restore', revision: revisionOf(ready)}]);
    const pending = play(ready, [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'},
      {type: 'PURCHASE_FAILED', revision: revisionOf(ready), error: {code: 'pending', sdkCode: '20'}},
    ]).state;
    assert.deepEqual(reducePlus(pending, {type: 'RESTORE_REQUESTED'}).effects, [{type: 'restore', revision: revisionOf(ready)}]);
    const purchasing = reducePlus(ready, {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state;
    assert.deepEqual(reducePlus(purchasing, {type: 'RESTORE_REQUESTED'}).effects, []);
    assert.deepEqual(reducePlus(booted('web_checkout'), {type: 'RESTORE_REQUESTED'}).effects, []);
    assert.deepEqual(reducePlus(reducePlus(ready, {type: 'AUTH_CHANGED', uid: null}).state, {type: 'RESTORE_REQUESTED'}).effects, []);
  });

  it('T28: a restore reports thanks or restore_none', () => {
    const ready = checkoutReady();
    const restoring = reducePlus(ready, {type: 'RESTORE_REQUESTED'}).state;
    const found = reducePlus(restoring, {type: 'RESTORE_SUCCEEDED', revision: revisionOf(ready), customer: customer('uid-a', true), now: NOW});
    assert.equal(found.state.message, 'thanks');
    assert.deepEqual(found.state.flow, {kind: 'idle'});
    assert.equal(found.state.entitlement.status, 'plus');
    assert.deepEqual(types(found.effects), ['persist', 'track']);
    assert.deepEqual(tracked(found.effects), [{name: 'restore_result', params: {result: 'restored', reason: 'user'}}]);
    const none = reducePlus(restoring, {type: 'RESTORE_SUCCEEDED', revision: revisionOf(ready), customer: customer('uid-a', false), now: NOW});
    assert.equal(none.state.message, 'restore_none');
    assert.deepEqual(tracked(none.effects), [{name: 'restore_result', params: {result: 'none', reason: 'user'}}]);
  });

  it('T29: a failed restore says so', () => {
    const ready = checkoutReady();
    const restoring = reducePlus(ready, {type: 'RESTORE_REQUESTED'}).state;
    const failed = reducePlus(restoring, {type: 'RESTORE_FAILED', revision: revisionOf(ready), error: {code: 'network', sdkCode: '10'}});
    assert.equal(failed.state.message, 'restore_failed');
    assert.deepEqual(failed.state.flow, {kind: 'idle'});
    assert.deepEqual(tracked(failed.effects), [{name: 'restore_result', params: {result: 'failed', reason: 'user'}}]);
  });
});

describe('website checkout from the apps', () => {
  it('opening the website checkout waits for the account and tracks web_checkout_open with the placement', () => {
    const ready = identifiedState('web_link');
    const opened = reducePlus(ready, {type: 'CHECKOUT_OPENED', placement: 'list_limit'});
    assert.deepEqual(opened.state.flow, {kind: 'awaiting_checkout'});
    assert.equal(opened.state.message, null);
    assert.deepEqual(opened.effects, [{type: 'track', event: {name: 'web_checkout_open', params: {placement: 'list_limit'}}}]);
    const again = reducePlus(opened.state, {type: 'CHECKOUT_OPENED', placement: 'you_card'});
    assert.deepEqual(again.state.flow, {kind: 'awaiting_checkout'});
    assert.deepEqual(tracked(again.effects), [{name: 'web_checkout_open', params: {placement: 'you_card'}}]);
    const signedOut = reducePlus(booted('web_link'), {type: 'CHECKOUT_OPENED', placement: 'plus_route'});
    assert.deepEqual(signedOut.state.flow, {kind: 'awaiting_checkout'});
  });

  it('the website itself never opens the checkout link', () => {
    const ready = checkoutReady();
    const opened = reducePlus(ready, {type: 'CHECKOUT_OPENED', placement: 'plus_route'});
    assert.equal(opened.state, ready);
    assert.deepEqual(opened.effects, []);
  });

  it('an account entitlement unlocks Plus in the app with thanks and no purchase effect', () => {
    const waiting = reducePlus(identifiedState('web_link'), {type: 'CHECKOUT_OPENED', placement: 'plus_route'}).state;
    const stillFree = reducePlus(waiting, {type: 'CUSTOMER_UPDATED', revision: revisionOf(waiting), customer: customer('uid-a', false), now: NOW});
    assert.deepEqual(stillFree.state.flow, {kind: 'awaiting_checkout'});
    assert.equal(stillFree.state.message, null);
    const unlocked = reducePlus(waiting, {type: 'CUSTOMER_UPDATED', revision: revisionOf(waiting), customer: customer('uid-a', true), now: NOW});
    assert.deepEqual(unlocked.state.flow, {kind: 'idle'});
    assert.equal(unlocked.state.message, 'thanks');
    assert.equal(plusStatusAt(unlocked.state, NOW), 'plus');
    assert.equal(adsEntitlement(unlocked.state, NOW), 'plus');
    assert.deepEqual(types(unlocked.effects), ['persist']);

    const reidentified = play(waiting, [{type: 'AUTH_CHANGED', uid: 'uid-b'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'account'}]).state;
    const synced = reducePlus(reidentified, {type: 'IDENTITY_SYNCED', revision: revisionOf(reidentified), customer: customer('uid-b', true), now: NOW});
    assert.equal(plusStatusAt(synced.state, NOW), 'plus');
    assert.equal(synced.effects.some((effect) => effect.type === 'purchase'), false);

    const booting = play(booted('web_link'), [{type: 'AUTH_CHANGED', uid: 'uid-c'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'account'}]);
    assert.deepEqual(booting.effects, [{type: 'identify', uid: 'uid-c', revision: revisionOf(booting.state)}]);
    const member = reducePlus(booting.state, {type: 'IDENTITY_SYNCED', revision: revisionOf(booting.state), customer: customer('uid-c', true), now: NOW});
    assert.equal(plusStatusAt(member.state, NOW), 'plus');
    assert.equal(member.state.message, null);
    assert.deepEqual(types(member.effects), ['persist']);
  });
});

describe('retries and messages (T30-T31)', () => {
  it('T30: a due retry identifies the account that is still wanted', () => {
    for (const mode of MODES) {
      const configuring = play(booted(mode), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'}]).state;
      const failed = reducePlus(configuring, {type: 'IDENTITY_FAILED', revision: revisionOf(configuring), error: {code: 'network', sdkCode: '10'}}).state;
      assert.deepEqual(reducePlus(failed, {type: 'RETRY_DUE'}).effects, [{type: 'identify', uid: 'uid-a', revision: revisionOf(configuring)}]);
      assert.deepEqual(reducePlus(identifiedState(mode), {type: 'RETRY_DUE'}).effects, []);
      const signedOut: PlusState = {...failed, identity: {desired: null, active: null, revision: revisionOf(failed) + 1}};
      const dropped = reducePlus(signedOut, {type: 'RETRY_DUE'});
      assert.equal(dropped.state.sdk, 'unconfigured');
      assert.deepEqual(dropped.effects, []);
    }
  });

  it('T31: dismissing clears the message', () => {
    const shown = reducePlus(checkoutReady(true), {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state;
    assert.equal(shown.message, 'offer_unavailable');
    const {state, effects} = reducePlus(shown, {type: 'MESSAGE_DISMISSED'});
    assert.equal(state.message, null);
    assert.deepEqual(effects, []);
    assert.equal(reducePlus(state, {type: 'MESSAGE_DISMISSED'}).state, state);
  });
});

describe('identify requests (T32-T35)', () => {
  it('T32: a signed-in, unconfigured SDK starts identifying for every reason', () => {
    for (const mode of MODES) {
      for (const reason of ['paywall', 'gate', 'stale_cache', 'account'] satisfies IdentifyReason[]) {
        const signedIn = play(booted(mode), [{type: 'AUTH_CHANGED', uid: 'uid-a'}]).state;
        const {state, effects} = reducePlus(signedIn, {type: 'WEB_IDENTIFY_REQUESTED', reason});
        assert.equal(state.sdk, 'configuring');
        assert.deepEqual(effects, [{type: 'identify', uid: 'uid-a', revision: revisionOf(signedIn)}]);
      }
    }
  });

  it('T33: another account on a ready SDK identifies again', () => {
    for (const mode of MODES) {
      const switched = reducePlus(identifiedState(mode, 'uid-a'), {type: 'AUTH_CHANGED', uid: 'uid-b'}).state;
      const {state, effects} = reducePlus(switched, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'});
      assert.equal(state.sdk, 'configuring');
      assert.deepEqual(effects, [{type: 'identify', uid: 'uid-b', revision: revisionOf(switched)}]);
    }
  });

  it('T34: a stale cache on a ready, current SDK reads the account again', () => {
    for (const mode of MODES) {
      const ready = identifiedState(mode);
      assert.deepEqual(reducePlus(ready, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'stale_cache'}).effects, [{type: 'fetch_customer', revision: revisionOf(ready)}]);
    }
  });

  it('T35: everything else is a no-op', () => {
    for (const mode of MODES) {
      const configuring = play(booted(mode), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'}]).state;
      const signedOut = play(booted(mode), [{type: 'AUTH_CHANGED', uid: null}]).state;
      const unavailable = play(initialPlusState(mode), [{type: 'AUTH_CHANGED', uid: 'uid-a'}, {type: 'BOOT', now: NOW, cache: null, support: 'no_key'}]).state;
      const ready = identifiedState(mode);
      const cases: [PlusState, IdentifyReason][] = [
        [signedOut, 'paywall'],
        [configuring, 'paywall'],
        [unavailable, 'account'],
        [ready, 'paywall'],
        [ready, 'gate'],
        [ready, 'account'],
      ];
      for (const [state, reason] of cases) {
        const next = reducePlus(state, {type: 'WEB_IDENTIFY_REQUESTED', reason});
        assert.equal(next.state, state, `${mode} ${reason}`);
        assert.deepEqual(next.effects, [], `${mode} ${reason}`);
      }
    }
  });

  it('the account is identified once, waits while configuring and identifies again after a switch', () => {
    const signedIn = reducePlus(booted('web_link'), {type: 'AUTH_CHANGED', uid: 'uid-a'});
    assert.deepEqual(signedIn.effects, []);
    const first = reducePlus(signedIn.state, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'account'});
    assert.deepEqual(types(first.effects), ['identify']);
    assert.deepEqual(reducePlus(first.state, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'gate'}).effects, []);
    const ready = reducePlus(first.state, {type: 'IDENTITY_SYNCED', revision: revisionOf(first.state), customer: customer('uid-a', false), now: NOW}).state;
    const switched = reducePlus(ready, {type: 'AUTH_CHANGED', uid: 'uid-b'});
    assert.deepEqual(switched.effects, []);
    assert.deepEqual(types(reducePlus(switched.state, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'}).effects), ['identify']);
    assert.deepEqual(types(reducePlus(ready, {type: 'WEB_IDENTIFY_REQUESTED', reason: 'stale_cache'}).effects), ['fetch_customer']);
  });
});

describe('selectors', () => {
  it('isIdentified needs a ready SDK for the signed-in account', () => {
    assert.equal(isIdentified(identifiedState('web_link')), true);
    assert.equal(isIdentified(booted('web_link')), false);
    assert.equal(isIdentified(reducePlus(identifiedState('web_link'), {type: 'AUTH_CHANGED', uid: null}).state), false);
    assert.equal(isIdentified(reducePlus(identifiedState('web_link'), {type: 'AUTH_CHANGED', uid: 'uid-b'}).state), false);
  });

  it('canPurchase needs the website, the identified account, an idle flow, ready offers and no Plus', () => {
    assert.equal(canPurchase(checkoutReady(), NOW), true);
    assert.equal(canPurchase(checkoutReady(true), NOW), false);
    assert.equal(canPurchase(booted('web_checkout'), NOW), false);
    assert.equal(canPurchase(checkoutReady(false, []), NOW), false);
    assert.equal(canPurchase(reducePlus(checkoutReady(), {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}).state, NOW), false);
    const loaded = checkoutReady();
    assert.equal(canPurchase({...loaded, identity: {...loaded.identity, active: null}}, NOW), false);
    assert.equal(canPurchase({...loaded, identity: {...loaded.identity, desired: 'uid-b'}}, NOW), false);
    assert.equal(canPurchase({...loaded, mode: 'web_link'}, NOW), false);
  });

  it('plusStatusAt flips to free at expiresAt', () => {
    const state = identifiedState('web_link', 'uid-a', true, {expiresAt: FUTURE});
    const expiry = Date.parse(FUTURE);
    assert.equal(plusStatusAt(state, expiry - 1), 'plus');
    assert.equal(plusStatusAt(state, expiry), 'free');
    const lifetime = identifiedState('web_link', 'uid-a', true, {expiresAt: null});
    assert.equal(plusStatusAt(lifetime, expiry * 2), 'plus');
    assert.equal(plusStatusAt(booted('web_link'), NOW), 'unknown');
  });

  it('adsEntitlement is unknown until the first answer when there is no cache', () => {
    assert.equal(adsEntitlement(initialPlusState('web_link'), NOW), 'unknown');
    assert.equal(adsEntitlement(booted('web_link'), NOW), 'unknown');
    assert.equal(adsEntitlement(booted('web_link', cache(true, FUTURE)), NOW), 'plus');
    assert.equal(adsEntitlement(booted('web_link', cache(true, PAST)), NOW), 'free');
    assert.equal(adsEntitlement(initialPlusState('web_link', cache(true, FUTURE), NOW), NOW), 'plus');
    assert.equal(adsEntitlement(identifiedState('web_link'), NOW), 'free');
    assert.equal(adsEntitlement(identifiedState('web_link', 'uid-a', true), NOW), 'plus');
  });
});
