import type {InterstitialAd} from 'react-native-google-mobile-ads';
import {isOnline} from '@/core/platform/network';
import {adLoadOutcome} from '../ads/adFailure';
import {AD_MAX_AGE_MS, AD_OPEN_TIMEOUT_MS, AD_UNIT_INTERSTITIAL} from '../ads/adPolicy';
import type {AdLoadResult, InterstitialGateway, PresentHandlers, PresentResult} from '../ads/types';

type AdsModule = typeof import('react-native-google-mobile-ads');

interface Entry {
  id: number;
  ad: InterstitialAd | null;
  loadedAt: number | null;
  release(): void;
}

export const TEST_ADS = __DEV__ || process.env.EXPO_PUBLIC_ADMOB_MODE === 'test';
export const LATE_OPEN_GRACE_MS = 60_000;

const listeners = new Set<(result: AdLoadResult) => void>();
let sdk: Promise<AdsModule> | null = null;
let initialized = false;
let initializing: Promise<boolean> | null = null;
let entry: Entry | null = null;
let generation = 0;

function loadSdk(): Promise<AdsModule> {
  sdk ??= import('react-native-google-mobile-ads').catch((error: unknown) => {
    sdk = null;
    throw error;
  });
  return sdk;
}

function emit(result: AdLoadResult): void {
  for (const listener of [...listeners]) {
    try {
      listener(result);
    } catch {
      continue;
    }
  }
}

function destroyLater(ad: InterstitialAd): void {
  setTimeout(() => {
    try {
      ad.destroy();
    } catch {
      return;
    }
  }, 0);
}

function drop(target: Entry | null): void {
  if (target === null) return;
  target.release();
  if (target.ad !== null) destroyLater(target.ad);
}

export function interstitialUnitId(testIds: {INTERSTITIAL: string}): string {
  return TEST_ADS ? testIds.INTERSTITIAL : AD_UNIT_INTERSTITIAL;
}

function startLoad(id: number, ads: AdsModule): void {
  if (entry === null || entry.id !== id) return;
  const ad = ads.InterstitialAd.createForAdRequest(interstitialUnitId(ads.TestIds));
  const offLoaded = ad.addAdEventListener(ads.AdEventType.LOADED, () => {
    if (entry === null || entry.id !== id) return;
    entry.loadedAt = Date.now();
    emit({outcome: 'ok', code: 'ok'});
  });
  const offError = ad.addAdEventListener(ads.AdEventType.ERROR, (error: unknown) => {
    if (entry === null || entry.id !== id || entry.loadedAt !== null) return;
    const failed = entry;
    entry = null;
    drop(failed);
    emit(adLoadOutcome(error, isOnline()));
  });
  entry.ad = ad;
  entry.release = () => {
    offLoaded();
    offError();
  };
  ad.load();
}

function presentLoaded(ads: AdsModule, ad: InterstitialAd, handlers: PresentHandlers): Promise<PresentResult> {
  return new Promise<PresentResult>((resolve) => {
    let settled = false;
    let opened = false;
    let openTimer: ReturnType<typeof setTimeout> | null = null;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const offs: (() => void)[] = [];
    const release = () => {
      if (graceTimer !== null) clearTimeout(graceTimer);
      graceTimer = null;
      for (const off of offs.splice(0)) off();
      destroyLater(ad);
    };
    const finish = (result: PresentResult) => {
      if (settled) return;
      settled = true;
      if (openTimer !== null) clearTimeout(openTimer);
      openTimer = null;
      resolve(result);
      if (result === 'timeout') graceTimer = setTimeout(release, LATE_OPEN_GRACE_MS);
      else release();
    };
    offs.push(ad.addAdEventListener(ads.AdEventType.OPENED, () => {
      if (settled) {
        handlers.onLateOpen();
        return;
      }
      if (opened) return;
      opened = true;
      if (openTimer !== null) clearTimeout(openTimer);
      openTimer = null;
      handlers.onOpened();
    }));
    offs.push(ad.addAdEventListener(ads.AdEventType.CLOSED, () => {
      if (settled) release();
      else finish('closed');
    }));
    offs.push(ad.addAdEventListener(ads.AdEventType.ERROR, () => finish('failed')));
    openTimer = setTimeout(() => {
      openTimer = null;
      if (!opened) finish('timeout');
    }, AD_OPEN_TIMEOUT_MS);
    try {
      ad.show().catch(() => finish('failed'));
    } catch {
      finish('failed');
    }
  });
}

export const interstitialGateway: InterstitialGateway = {
  supported: true,
  ensureInitialized() {
    if (initialized) return Promise.resolve(true);
    initializing ??= loadSdk()
      .then(async (ads) => {
        const mobileAds = ads.default();
        await mobileAds.setRequestConfiguration({maxAdContentRating: ads.MaxAdContentRating.T});
        await mobileAds.initialize();
        initialized = true;
        return true;
      })
      .catch(() => false)
      .finally(() => {
        initializing = null;
      });
    return initializing;
  },
  preload() {
    if (!initialized) return;
    if (entry !== null) {
      if (entry.loadedAt === null) return;
      if (Date.now() - entry.loadedAt <= AD_MAX_AGE_MS) return;
      const stale = entry;
      entry = null;
      drop(stale);
    }
    generation += 1;
    const id = generation;
    entry = {id, ad: null, loadedAt: null, release: () => undefined};
    loadSdk().then((ads) => startLoad(id, ads)).catch(() => {
      if (entry === null || entry.id !== id) return;
      const failed = entry;
      entry = null;
      drop(failed);
      emit({outcome: 'error', code: 'sdk'});
    });
  },
  loadedAt() {
    return entry?.loadedAt ?? null;
  },
  present(handlers) {
    const loaded = entry;
    if (loaded === null || loaded.ad === null || loaded.loadedAt === null) return Promise.resolve('failed');
    entry = null;
    generation += 1;
    loaded.release();
    const ad = loaded.ad;
    return loadSdk().then((ads) => presentLoaded(ads, ad, handlers), () => 'failed' as const);
  },
  discard() {
    generation += 1;
    const current = entry;
    entry = null;
    drop(current);
  },
  onLoadResult(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
