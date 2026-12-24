import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {PlusState} from '@/features/monetization/plus/plusMachine';
import type {PlusEntitlement, PlusStatus} from '@/features/monetization/public/types';
import {React, act, createKit, render, spy} from '../../../core/ui/testing/kit.mts';
import type {Kit} from '../../../core/ui/testing/kit.mts';

const NOW = Date.parse('2026-05-01T00:00:00.000Z');

function fakePlus(kit: Kit) {
  const {createStore} = kit.load<typeof import('@/core/store/createStore')>('src/core/store/createStore.ts');
  const machine = kit.load<typeof import('@/features/monetization/plus/plusMachine')>('src/features/monetization/plus/plusMachine.ts');
  const store = createStore({load: () => machine.initialPlusState('web_link'), serverState: machine.initialPlusState('web_link')});
  return {
    mode: 'web_link',
    store,
    dispatch: spy(),
    boot: spy(),
    start: spy(),
    status: () => 'free',
    statusOf: (state: PlusState) => machine.plusStatusAt(state, NOW),
    ensureKnown: spy(() => Promise.resolve('free')),
    machine,
  };
}

describe('public/plus', () => {
  it('openPaywall boots, asks the web SDK for the paywall and opens the sheet', () => {
    const kit = createKit();
    const controller = fakePlus(kit);
    const sheet = kit.load<typeof import('@/features/monetization/plus/paywallSheet')>('src/features/monetization/plus/paywallSheet.ts');
    const plus = kit.load<typeof import('@/features/monetization/public/plus')>('src/features/monetization/public/plus.ts', {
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
    const sheet = kit.load<typeof import('@/features/monetization/plus/paywallSheet')>('src/features/monetization/plus/paywallSheet.ts');
    const plus = kit.load<typeof import('@/features/monetization/public/plus')>('src/features/monetization/public/plus.ts', {
      '../plus/plusRuntime': {plusController: () => controller},
      '../plus/paywallSheet': sheet,
    });
    const seen: [PlusStatus, boolean][] = [];
    function Probe() {
      const value = plus.usePlus();
      seen.push([value.status, plus.usePlusSheetOpen()]);
      return null;
    }
    render(React.createElement(Probe));
    assert.deepEqual(seen.at(-1), ['unknown', false]);
    act(() => controller.store.set((state) => controller.machine.reducePlus(state, {type: 'BOOT', now: NOW, cache: null, support: 'no_key'}).state));
    assert.deepEqual(seen.at(-1), ['free', false]);
    act(() => sheet.showPaywallSheet('you_card'));
    assert.deepEqual(seen.at(-1), ['free', true]);
  });

  it('usePlus reads a cached entitlement on the controller clock, whatever the wall clock says', (t) => {
    const kit = createKit();
    const controller = fakePlus(kit);
    const plus = kit.load<typeof import('@/features/monetization/public/plus')>('src/features/monetization/public/plus.ts', {'../plus/plusRuntime': {plusController: () => controller}});
    const cache: PlusEntitlement = {...plus.FREE_ENTITLEMENT, active: true, status: 'plus', source: 'cache', appUserId: 'uid-member', checkedAt: NOW, expiresAt: '2026-05-02T00:00:00.000Z'};
    controller.store.set((state) => controller.machine.reducePlus(state, {type: 'BOOT', now: NOW, cache, support: 'supported'}).state);
    const seen: PlusStatus[] = [];
    function Probe() {
      seen.push(plus.usePlus().status);
      return null;
    }
    for (const wallClock of [Date.parse('2026-04-30T00:00:00.000Z'), Date.parse('2026-05-03T00:00:00.000Z'), Date.parse('2031-01-01T00:00:00.000Z')]) {
      t.mock.timers.enable({apis: ['Date'], now: wallClock});
      render(React.createElement(Probe));
      t.mock.timers.reset();
      assert.equal(seen.at(-1), 'plus');
    }
  });
});

describe('public/ads', () => {
  it('forwards start, trailer state and the privacy options form to the controller', async () => {
    const kit = createKit();
    const privacy = kit.load<typeof import('@/features/monetization/ads/adPrivacy')>('src/features/monetization/ads/adPrivacy.ts');
    const controller = {start: spy(), reportTrailerState: spy(), showPrivacyOptions: spy(() => Promise.resolve())};
    const ads = kit.load<typeof import('@/features/monetization/public/ads')>('src/features/monetization/public/ads.ts', {
      '../ads/adsRuntime': {adsController: () => controller},
      '../ads/adPrivacy': privacy,
    });
    ads.startAds();
    ads.reportTrailerState('requested');
    assert.equal(controller.start.calls.length, 1);
    assert.deepEqual(controller.reportTrailerState.calls, [['requested']]);
    const seen: ReturnType<typeof ads.useAdPrivacyOptions>[] = [];
    function Probe() {
      seen.push(ads.useAdPrivacyOptions());
      return null;
    }
    render(React.createElement(Probe));
    assert.equal(seen.at(-1)!.required, false);
    act(() => privacy.setAdPrivacyRequired(true));
    assert.equal(seen.at(-1)!.required, true);
    await seen.at(-1)!.show();
    assert.equal(controller.showPrivacyOptions.calls.length, 1);
  });
});
