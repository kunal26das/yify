const assert = require('node:assert/strict');
const {describe, it} = require('node:test');
const {React, act, createKit, render, spy} = require('../../../core/ui/testing/kit.cjs');

function fakePlus(kit) {
  const {createStore} = kit.load('src/core/store/createStore.ts');
  const machine = kit.load('src/features/monetization/plus/plusMachine.ts');
  const store = createStore({load: () => machine.initialPlusState('store'), serverState: machine.initialPlusState('store')});
  return {
    mode: 'store',
    store,
    dispatch: spy(),
    boot: spy(),
    start: spy(),
    status: () => 'free',
    ensureKnown: spy(() => Promise.resolve('free')),
    machine,
  };
}

describe('public/plus', () => {
  it('openPaywall boots, asks the web SDK for the paywall and opens the sheet', () => {
    const kit = createKit();
    const controller = fakePlus(kit);
    const sheet = kit.load('src/features/monetization/plus/paywallSheet.ts');
    const plus = kit.load('src/features/monetization/public/plus.ts', {
      '../plus/plusRuntime': {plusController: () => controller},
      '../plus/paywallSheet': sheet,
    });
    assert.equal(plus.isPlusSheetOpen(), false);
    plus.openPaywall('insights');
    assert.equal(controller.boot.calls.length, 1);
    assert.deepEqual(controller.dispatch.calls, [[{type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'}]]);
    assert.equal(plus.isPlusSheetOpen(), true);
    assert.deepEqual(sheet.paywallSheet.get(), {open: true, placement: 'insights', serial: 1});
    assert.equal(plus.getPlusStatus(), 'free');
    assert.deepEqual(plus.FREE_ENTITLEMENT, {
      active: false,
      productId: null,
      store: null,
      expiresAt: null,
      willRenew: false,
      billingIssue: false,
      managementUrl: null,
      status: 'free',
      source: 'none',
      appUserId: null,
      checkedAt: null,
    });
    plus.startPlus();
    assert.equal(controller.start.calls.length, 1);
  });

  it('usePlus follows the store and usePlusSheetOpen follows the sheet', () => {
    const kit = createKit();
    const controller = fakePlus(kit);
    const sheet = kit.load('src/features/monetization/plus/paywallSheet.ts');
    const plus = kit.load('src/features/monetization/public/plus.ts', {
      '../plus/plusRuntime': {plusController: () => controller},
      '../plus/paywallSheet': sheet,
    });
    const seen = [];
    function Probe() {
      const value = plus.usePlus();
      seen.push([value.status, plus.usePlusSheetOpen()]);
      return null;
    }
    render(React.createElement(Probe));
    assert.deepEqual(seen.at(-1), ['unknown', false]);
    act(() => controller.store.set((state) => controller.machine.reducePlus(state, {type: 'BOOT', now: Date.now(), cache: null, support: 'no_key'}).state));
    assert.deepEqual(seen.at(-1), ['free', false]);
    act(() => sheet.showPaywallSheet('you_card'));
    assert.deepEqual(seen.at(-1), ['free', true]);
  });
});

describe('public/ads', () => {
  it('forwards start, trailer state and the privacy options form to the controller', async () => {
    const kit = createKit();
    const privacy = kit.load('src/features/monetization/ads/adPrivacy.ts');
    const controller = {start: spy(), reportTrailerState: spy(), showPrivacyOptions: spy(() => Promise.resolve())};
    const ads = kit.load('src/features/monetization/public/ads.ts', {
      '../ads/adsRuntime': {adsController: () => controller},
      '../ads/adPrivacy': privacy,
    });
    ads.startAds();
    ads.reportTrailerState('requested');
    assert.equal(controller.start.calls.length, 1);
    assert.deepEqual(controller.reportTrailerState.calls, [['requested']]);
    const seen = [];
    function Probe() {
      seen.push(ads.useAdPrivacyOptions());
      return null;
    }
    render(React.createElement(Probe));
    assert.equal(seen.at(-1).required, false);
    act(() => privacy.setAdPrivacyRequired(true));
    assert.equal(seen.at(-1).required, true);
    await seen.at(-1).show();
    assert.equal(controller.showPrivacyOptions.calls.length, 1);
  });
});
