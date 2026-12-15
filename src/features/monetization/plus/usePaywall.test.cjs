const assert = require('node:assert/strict');
const {describe, it} = require('node:test');
const {React, act, createKit, render, spy} = require('../../../core/ui/testing/kit.cjs');

const ANON = '$RCAnonymousID:device';
const FUTURE = '2099-01-15T00:00:00.000Z';
const MONTHLY = {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'};
const ANNUAL = {...MONTHLY, id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', pricePerMonthLabel: '$0.83', priceMicros: 10_000_000};
const PLAY_MANAGE = 'https://play.google.com/store/account/subscriptions?sku=remove_ads_monthly&package=io.github.kunal26das.yify';

function entitlement(active) {
  return active
    ? {active: true, productId: 'remove_ads_monthly:p1m', store: 'play_store', expiresAt: FUTURE, willRenew: true, billingIssue: false, managementUrl: null}
    : {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null};
}

function customer(appUserId, active) {
  return {appUserId, anonymous: appUserId.startsWith('$RCAnonymousID'), entitlement: entitlement(active)};
}

function setup({mode = 'store', active = false, uid = null} = {}) {
  const kit = createKit();
  const machine = kit.load('src/features/monetization/plus/plusMachine.ts');
  const {createStore} = kit.load('src/core/store/createStore.ts');
  const play = (state, events) => events.reduce((current, event) => machine.reducePlus(current, event).state, state);
  const booted = play(machine.initialPlusState(mode), [{type: 'BOOT', now: Date.now(), cache: null, support: 'supported'}, {type: 'AUTH_CHANGED', uid}]);
  const state = mode === 'store'
    ? play(booted, [
      {type: 'CONFIGURED', customer: customer(uid ?? ANON, active), now: Date.now()},
      {type: 'OFFERS_REQUESTED'},
      {type: 'OFFERS_LOADED', revision: booted.identity.revision, offers: [MONTHLY, ANNUAL]},
    ])
    : booted;
  const store = createStore({load: () => state, serverState: state});
  const detach = spy();
  const controller = {mode, store, dispatch: spy(), attachPaywall: spy(() => detach)};
  const tracked = [];
  const signIn = spy(async () => true);
  const openUrl = spy(async () => true);
  const {usePaywall} = kit.load('src/features/monetization/plus/usePaywall.ts', {
    './plusRuntime': {plusController: () => controller},
    '@/core/platform/telemetry/events': {track: (event) => tracked.push(event)},
    '@/features/account/public/session': {signIn},
    '@/core/platform/openUrl': {openUrl},
  });
  const seen = {current: null};
  function Probe({placement}) {
    seen.current = usePaywall(placement);
    return null;
  }
  return {controller, detach, tracked, signIn, openUrl, seen, store, machine, mount: (placement) => render(React.createElement(Probe, {placement})), Probe};
}

describe('usePaywall (C1.9, C5.5)', () => {
  it('attaches the paywall once per mount and detaches it on unmount', () => {
    const h = setup();
    const view = h.mount('plus_route');
    assert.equal(h.controller.attachPaywall.calls.length, 1);
    assert.equal(h.detach.calls.length, 0);
    act(() => h.store.set((state) => ({...state, message: 'restore_none'})));
    view.update(React.createElement(h.Probe, {placement: 'list_limit'}));
    assert.equal(h.controller.attachPaywall.calls.length, 1);
    assert.equal(h.detach.calls.length, 0);
    view.unmount();
    assert.equal(h.detach.calls.length, 1);
  });

  it('sends one paywall_view per placement with the mode and the Plus flag', () => {
    const h = setup();
    const view = h.mount('plus_route');
    assert.deepEqual(h.tracked, [{name: 'paywall_view', params: {placement: 'plus_route', mode: 'store', plus: 0}}]);
    act(() => h.store.set((state) => ({...state, message: 'restore_none'})));
    assert.equal(h.tracked.length, 1);
    view.update(React.createElement(h.Probe, {placement: 'list_limit'}));
    assert.deepEqual(h.tracked.at(-1), {name: 'paywall_view', params: {placement: 'list_limit', mode: 'store', plus: 0}});
    assert.equal(h.tracked.length, 2);
    view.unmount();

    const member = setup({active: true});
    member.mount('you_card');
    assert.deepEqual(member.tracked, [{name: 'paywall_view', params: {placement: 'you_card', mode: 'store', plus: 1}}]);

    const web = setup({mode: 'play_link'});
    web.mount('insights');
    assert.deepEqual(web.tracked, [{name: 'paywall_view', params: {placement: 'insights', mode: 'play_link', plus: 0}}]);
  });

  it('dispatches the purchase, restore, refresh and offer retry for the current placement and plan', () => {
    const h = setup();
    h.mount('list_limit');
    assert.equal(h.seen.current.selectedOfferId, MONTHLY.id);
    assert.equal(h.seen.current.canPurchase, true);
    h.seen.current.purchase();
    act(() => h.seen.current.select(ANNUAL.id));
    assert.equal(h.seen.current.selectedOfferId, ANNUAL.id);
    h.seen.current.purchase();
    h.seen.current.restore();
    h.seen.current.refresh();
    h.seen.current.retryOffers();
    assert.deepEqual(h.controller.dispatch.calls.map(([event]) => event), [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'list_limit'},
      {type: 'PURCHASE_REQUESTED', offerId: ANNUAL.id, placement: 'list_limit'},
      {type: 'RESTORE_REQUESTED', reason: 'user'},
      {type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'},
      {type: 'REFRESH_REQUESTED'},
      {type: 'OFFERS_REQUESTED'},
    ]);
  });

  it('sends play_store_open for the placement and starts sign-in on the web', () => {
    const h = setup({mode: 'play_link'});
    h.mount('accent_theme');
    h.seen.current.openPlay();
    assert.deepEqual(h.tracked.at(-1), {name: 'play_store_open', params: {placement: 'accent_theme'}});
    h.seen.current.signIn();
    assert.equal(h.signIn.calls.length, 1);
    h.seen.current.purchase();
    assert.deepEqual(h.controller.dispatch.calls, []);
  });

  it('opens Manage externally for a member and does nothing for a free user', () => {
    const member = setup({active: true});
    member.mount('you_card');
    assert.equal(member.seen.current.links.manage, PLAY_MANAGE);
    member.seen.current.openManage();
    assert.deepEqual(member.openUrl.calls, [[PLAY_MANAGE, {external: true}]]);

    const free = setup();
    free.mount('you_card');
    assert.equal(free.seen.current.links.manage, null);
    free.seen.current.openManage();
    assert.deepEqual(free.openUrl.calls, []);
  });
});
