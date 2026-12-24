import assert from 'node:assert/strict';
import {afterEach, describe, it, mock} from 'node:test';
import type {AdLoadResult} from '@/features/monetization/ads/types';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

type AdsModule = typeof import('react-native-google-mobile-ads');
type AdListener = (payload?: unknown) => void;

const scope = globalThis as {__DEV__?: boolean};

const TEST_UNIT = 'ca-app-pub-3940256099942544/1033173712';

function flush() {
  return new Promise((done) => setImmediate(done)).then(() => new Promise((done) => setImmediate(done)));
}

function fakeAds() {
  const created: FakeAd[] = [];
  const AdEventType = {LOADED: 'loaded', ERROR: 'error', OPENED: 'opened', CLOSED: 'closed'};
  class FakeAd {
    declare unit: string;
    declare listeners: Map<string, Set<AdListener>>;
    declare loads: number;
    declare shows: number;
    declare destroyed: boolean;

    constructor(unit: string) {
      this.unit = unit;
      this.listeners = new Map();
      this.loads = 0;
      this.shows = 0;
      this.destroyed = false;
      created.push(this);
    }

    addAdEventListener(type: string, listener: AdListener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(listener);
      return () => this.listeners.get(type)!.delete(listener);
    }

    emit(type: string, payload?: unknown) {
      for (const listener of [...(this.listeners.get(type) ?? [])]) listener(payload);
    }

    load() {
      this.loads += 1;
    }

    show() {
      this.shows += 1;
      return Promise.resolve();
    }

    destroy() {
      this.destroyed = true;
    }
  }
  const calls: unknown[][] = [];
  const mobileAds = {
    setRequestConfiguration: async (config: unknown) => {
      calls.push(['config', config]);
    },
    initialize: async () => {
      calls.push(['initialize']);
      return [];
    },
  };
  return {
    created,
    calls,
    module: {
      __esModule: true,
      default: () => mobileAds,
      InterstitialAd: {createForAdRequest: (unit: string) => new FakeAd(unit)},
      AdEventType,
      TestIds: {INTERSTITIAL: TEST_UNIT},
      MaxAdContentRating: {T: 'T'},
    },
  };
}

function gateway(dev = true) {
  scope.__DEV__ = dev;
  const ads = fakeAds();
  const module = loadTs<typeof import('@/features/monetization/platform/interstitialGateway')>('src/features/monetization/platform/interstitialGateway.ts', {
    'react-native-google-mobile-ads': ads.module,
    '@/core/platform/network': {isOnline: () => true},
  });
  return {ads, module, gateway: module.interstitialGateway};
}

afterEach(() => {
  mock.timers.reset();
  delete scope.__DEV__;
});

describe('interstitial gateway', () => {
  it('development builds use Google\'s test interstitial unit; release builds the real one', () => {
    assert.equal(gateway(true).module.interstitialUnitId({INTERSTITIAL: TEST_UNIT}), TEST_UNIT);
    assert.equal(gateway(false).module.interstitialUnitId({INTERSTITIAL: TEST_UNIT}), 'ca-app-pub-2292299294214510/8726265265');
  });

  it('initialises once with the T content rating and loads one ad at a time', async () => {
    const {ads, gateway: ad} = gateway();
    ad.preload();
    await flush();
    assert.equal(ads.created.length, 0);
    assert.equal(await ad.ensureInitialized(), true);
    assert.equal(await ad.ensureInitialized(), true);
    assert.deepEqual(ads.calls, [['config', {maxAdContentRating: 'T'}], ['initialize']]);
    ad.preload();
    ad.preload();
    await flush();
    assert.equal(ads.created.length, 1);
    assert.equal(ads.created[0].unit, TEST_UNIT);
    assert.equal(ads.created[0].loads, 1);
    const results: AdLoadResult[] = [];
    ad.onLoadResult((result) => results.push(result));
    assert.equal(ad.loadedAt(), null);
    ads.created[0].emit('loaded');
    assert.equal(typeof ad.loadedAt(), 'number');
    assert.deepEqual(results, [{outcome: 'ok', code: 'ok'}]);
  });

  it('a load error reports the mapped outcome and frees the slot', async () => {
    const {ads, gateway: ad} = gateway();
    await ad.ensureInitialized();
    const results: AdLoadResult[] = [];
    ad.onLoadResult((result) => results.push(result));
    ad.preload();
    await flush();
    ads.created[0].emit('error', {code: 'googleMobileAds/error-code-no-fill'});
    assert.deepEqual(results, [{outcome: 'no_fill', code: 'no_fill'}]);
    ad.preload();
    await flush();
    assert.equal(ads.created.length, 2);
  });

  it('present resolves closed after the ad opens and closes, and reports the open', async () => {
    const {ads, gateway: ad} = gateway();
    await ad.ensureInitialized();
    ad.preload();
    await flush();
    ads.created[0].emit('loaded');
    let opened = 0;
    const result = ad.present({onOpened: () => opened++, onLateOpen: () => assert.fail('not late')});
    await flush();
    assert.equal(ads.created[0].shows, 1);
    assert.equal(ad.loadedAt(), null);
    ads.created[0].emit('opened');
    ads.created[0].emit('closed');
    assert.equal(await result, 'closed');
    assert.equal(opened, 1);
  });

  it('present times out after 2 s without an open, and a late open is still reported', async () => {
    mock.timers.enable({apis: ['setTimeout']});
    const {ads, gateway: ad} = gateway();
    await ad.ensureInitialized();
    ad.preload();
    await flush();
    ads.created[0].emit('loaded');
    let late = 0;
    const result = ad.present({onOpened: () => assert.fail('timed out first'), onLateOpen: () => late++});
    await flush();
    mock.timers.tick(1999);
    await flush();
    mock.timers.tick(1);
    assert.equal(await result, 'timeout');
    ads.created[0].emit('opened');
    assert.equal(late, 1);
  });

  it('present without a loaded ad fails at once', async () => {
    const {gateway: ad} = gateway();
    assert.equal(await ad.present({onOpened: () => undefined, onLateOpen: () => undefined}), 'failed');
  });
});

describe('UMP consent adapter', () => {
  function consent(sdk: unknown) {
    return loadTs<typeof import('@/features/monetization/platform/adConsent')>('src/features/monetization/platform/adConsent.ts', {'react-native-google-mobile-ads': sdk});
  }

  const STATUS = {REQUIRED: 'REQUIRED', NOT_REQUIRED: 'NOT_REQUIRED'};

  it('maps gatherConsent and falls back to the cached consent info', async () => {
    const granted = consent({
      AdsConsentPrivacyOptionsRequirementStatus: STATUS,
      AdsConsentDebugGeography: {EEA: 1},
      AdsConsent: {gatherConsent: async () => ({canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED'})},
    });
    assert.deepEqual(await granted.adConsent.gather(), {consent: 'can_request', privacyOptionsRequired: true, outcome: 'can_request'});
    const fallback = consent({
      AdsConsentPrivacyOptionsRequirementStatus: STATUS,
      AdsConsentDebugGeography: {EEA: 1},
      AdsConsent: {
        gatherConsent: async () => Promise.reject(new Error('form')),
        getConsentInfo: async () => ({canRequestAds: false, privacyOptionsRequirementStatus: 'NOT_REQUIRED'}),
      },
    });
    assert.deepEqual(await fallback.adConsent.gather(), {consent: 'denied', privacyOptionsRequired: false, outcome: 'denied'});
    const broken = consent({
      AdsConsentPrivacyOptionsRequirementStatus: STATUS,
      AdsConsentDebugGeography: {EEA: 1},
      AdsConsent: {gatherConsent: async () => Promise.reject(new Error('a')), getConsentInfo: async () => Promise.reject(new Error('b'))},
    });
    assert.deepEqual(await broken.adConsent.gather(), {consent: 'unknown', privacyOptionsRequired: false, outcome: 'error'});
  });

  it('test mode forces the EEA debug geography for listed test devices only', () => {
    const {consentOptions, testDeviceIds} = consent({});
    assert.equal(consentOptions({AdsConsentDebugGeography: {EEA: 1}} as Pick<AdsModule, 'AdsConsentDebugGeography'>, false, ['A']), undefined);
    assert.deepEqual(consentOptions({AdsConsentDebugGeography: {EEA: 1}} as Pick<AdsModule, 'AdsConsentDebugGeography'>, true, ['A']), {debugGeography: 1, testDeviceIdentifiers: ['A']});
    assert.deepEqual(testDeviceIds(' A, ,B '), ['A', 'B']);
    assert.deepEqual(testDeviceIds(undefined), []);
  });
});
