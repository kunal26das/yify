import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {AdDecisionInput} from './adPolicy';
import {
  AD_MAX_AGE_MS, AD_OPEN_TIMEOUT_MS, AD_PRESHOW_DELAY_MS, AD_UNIT_INTERSTITIAL, ADS_ENABLED, decideAd, LOGGED_SKIP_REASONS,
  MIN_AD_INTERVAL_MS, nextEligibleOrdinal, OPENS_PER_AD, pacingAllows, SESSION_IDLE_RESET_MS, SESSION_WARMUP_OPENS, shouldPreload,
  TRAILER_GUARD_MS,
} from './adPolicy';

const NOW = 10_000_000_000;

function input(overrides: Partial<AdDecisionInput> = {}): AdDecisionInput {
  return {
    enabled: true,
    platform: 'android',
    entitlement: 'free',
    source: 'tap',
    openOrdinal: 4,
    lastAdOrdinal: null,
    lastAdShownAt: null,
    now: NOW,
    trailer: {playing: false, lastRequestedAt: null},
    consent: 'can_request',
    online: true,
    adLoadedAt: NOW - 10_000,
    ...overrides,
  };
}

function preload(overrides: Partial<AdDecisionInput> = {}): boolean {
  const {source, ...rest} = input({adLoadedAt: null, ...overrides});
  assert.equal(source, 'tap');
  return shouldPreload(rest);
}

const SHOW = {action: 'show'};

function skip(reason: string) {
  return {action: 'skip', reason};
}

describe('decideAd (C2.2)', () => {
  it('constants match the pacing in the spec', () => {
    assert.equal(ADS_ENABLED, true);
    assert.equal(AD_UNIT_INTERSTITIAL, 'ca-app-pub-2292299294214510/8726265265');
    assert.equal(SESSION_WARMUP_OPENS, 3);
    assert.equal(OPENS_PER_AD, 4);
    assert.equal(MIN_AD_INTERVAL_MS, 180_000);
    assert.equal(TRAILER_GUARD_MS, 30_000);
    assert.equal(SESSION_IDLE_RESET_MS, 1_800_000);
    assert.equal(AD_MAX_AGE_MS, 3_300_000);
    assert.equal(AD_PRESHOW_DELAY_MS, 400);
    assert.equal(AD_OPEN_TIMEOUT_MS, 2000);
    assert.deepEqual([...LOGGED_SKIP_REASONS].sort(), ['consent', 'entitlement_unknown', 'not_loaded', 'offline', 'stale_ad', 'trailer']);
  });

  it('1: ordinals 1, 2 and 3 are the session warm-up', () => {
    for (const openOrdinal of [1, 2, 3]) assert.deepEqual(decideAd(input({openOrdinal})), skip('session_warmup'));
  });

  it('2: ordinal 4 shows', () => {
    assert.deepEqual(decideAd(input()), SHOW);
  });

  it('3: ordinal 4 without a loaded ad is not_loaded', () => {
    assert.deepEqual(decideAd(input({adLoadedAt: null})), skip('not_loaded'));
  });

  it('4: ordinal 4 with an ad loaded 56 minutes ago is stale', () => {
    assert.deepEqual(decideAd(input({adLoadedAt: NOW - 56 * 60_000})), skip('stale_ad'));
  });

  it('5: ordinals 5, 6 and 7 after an ad at 4 are frequency-capped', () => {
    for (const openOrdinal of [5, 6, 7]) {
      assert.deepEqual(decideAd(input({openOrdinal, lastAdOrdinal: 4, lastAdShownAt: NOW - 600_000})), skip('frequency'));
    }
  });

  it('6: ordinal 8 after an ad at 4 shown 179 s ago is in the cooldown', () => {
    assert.deepEqual(decideAd(input({openOrdinal: 8, lastAdOrdinal: 4, lastAdShownAt: NOW - 179_000})), skip('cooldown'));
  });

  it('7: ordinal 8 after an ad at 4 shown 180 s ago shows', () => {
    assert.deepEqual(decideAd(input({openOrdinal: 8, lastAdOrdinal: 4, lastAdShownAt: NOW - 180_000})), SHOW);
  });

  it('8: a new session at ordinal 4 with the previous session\'s ad 100 s ago is in the cooldown', () => {
    assert.deepEqual(decideAd(input({openOrdinal: 4, lastAdOrdinal: null, lastAdShownAt: NOW - 100_000})), skip('cooldown'));
  });

  it('9: a last ad in the future (clock moved back) counts as inside the cooldown', () => {
    assert.deepEqual(decideAd(input({lastAdShownAt: NOW + 3_600_000})), skip('cooldown'));
  });

  it('10: Plus skips', () => {
    assert.deepEqual(decideAd(input({entitlement: 'plus'})), skip('plus'));
  });

  it('11: an unknown entitlement skips', () => {
    assert.deepEqual(decideAd(input({entitlement: 'unknown'})), skip('entitlement_unknown'));
  });

  it('12: a deep link at ordinal 4 is not a tap', () => {
    assert.deepEqual(decideAd(input({source: 'deep_link'})), skip('not_tap'));
  });

  it('13: a playing trailer skips', () => {
    assert.deepEqual(decideAd(input({trailer: {playing: true, lastRequestedAt: null}})), skip('trailer'));
  });

  it('14: a trailer requested 29 s ago skips, 31 s ago shows', () => {
    assert.deepEqual(decideAd(input({trailer: {playing: false, lastRequestedAt: NOW - 29_000}})), skip('trailer'));
    assert.deepEqual(decideAd(input({trailer: {playing: false, lastRequestedAt: NOW - 31_000}})), SHOW);
  });

  it('15: denied or unknown consent skips', () => {
    assert.deepEqual(decideAd(input({consent: 'denied'})), skip('consent'));
    assert.deepEqual(decideAd(input({consent: 'unknown'})), skip('consent'));
  });

  it('16: offline skips', () => {
    assert.deepEqual(decideAd(input({online: false})), skip('offline'));
  });

  it('17: the web never shows', () => {
    assert.deepEqual(decideAd(input({platform: 'web'})), skip('platform'));
  });

  it('18: disabled never shows', () => {
    assert.deepEqual(decideAd(input({enabled: false})), skip('disabled'));
  });

  it('19: preload starts after the 2nd open', () => {
    assert.deepEqual([1, 2, 3].map((openOrdinal) => preload({openOrdinal})), [false, true, true]);
  });

  it('20: after an ad at 4, preload waits until two opens before the next eligible one', () => {
    assert.equal(preload({openOrdinal: 4, lastAdOrdinal: 4}), false);
    assert.equal(preload({openOrdinal: 6, lastAdOrdinal: 4}), true);
  });

  it('21: no preload for Plus, unknown entitlement, unknown consent or a fresh loaded ad', () => {
    assert.equal(preload({openOrdinal: 3, entitlement: 'plus'}), false);
    assert.equal(preload({openOrdinal: 3, entitlement: 'unknown'}), false);
    assert.equal(preload({openOrdinal: 3, consent: 'unknown'}), false);
    assert.equal(preload({openOrdinal: 3, adLoadedAt: NOW - 10_000}), false);
    assert.equal(preload({openOrdinal: 3, adLoadedAt: NOW - AD_MAX_AGE_MS - 1}), true);
  });

  it('pacing is checked before consent, connectivity and the loaded ad', () => {
    assert.deepEqual(decideAd(input({openOrdinal: 1, consent: 'denied'})), skip('session_warmup'));
    assert.deepEqual(decideAd(input({openOrdinal: 2, online: false})), skip('session_warmup'));
    assert.deepEqual(decideAd(input({openOrdinal: 3, adLoadedAt: null})), skip('session_warmup'));
    assert.deepEqual(decideAd(input({openOrdinal: 6, lastAdOrdinal: 4, lastAdShownAt: NOW - 600_000, consent: 'unknown'})), skip('frequency'));
    assert.deepEqual(decideAd(input({openOrdinal: 8, lastAdOrdinal: 4, lastAdShownAt: NOW - 100_000, online: false})), skip('cooldown'));
  });

  it('preload needs a connection, consent, the Android app, ads on and no trailer playing', () => {
    assert.equal(preload({openOrdinal: 3}), true);
    assert.equal(preload({openOrdinal: 3, online: false}), false);
    assert.equal(preload({openOrdinal: 3, trailer: {playing: true, lastRequestedAt: null}}), false);
    assert.equal(preload({openOrdinal: 3, trailer: {playing: false, lastRequestedAt: NOW - 1000}}), true);
    assert.equal(preload({openOrdinal: 3, consent: 'denied'}), false);
    assert.equal(preload({openOrdinal: 3, platform: 'web'}), false);
    assert.equal(preload({openOrdinal: 3, enabled: false}), false);
  });
});

describe('pacing helpers', () => {
  it('nextEligibleOrdinal is the warm-up end or four opens after the last ad', () => {
    assert.equal(nextEligibleOrdinal(null), 4);
    assert.equal(nextEligibleOrdinal(4), 8);
    assert.equal(nextEligibleOrdinal(11), 15);
  });

  it('pacingAllows covers warm-up, frequency and cooldown only', () => {
    assert.equal(pacingAllows(input({openOrdinal: 3})), false);
    assert.equal(pacingAllows(input({openOrdinal: 6, lastAdOrdinal: 4})), false);
    assert.equal(pacingAllows(input({lastAdShownAt: NOW - 1000})), false);
    assert.equal(pacingAllows(input({consent: 'denied', online: false, adLoadedAt: null})), true);
  });
});
