import type {RegionCode} from '@/core/domain/providers';
import {readValue, writeValue} from '@/core/storage/json';
import type {DetectedRegion} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export const DEFAULT_REGION: RegionCode = 'US';
export const DETECTION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type RegionSource = 'manual' | 'locale' | 'geo' | 'default';

export interface RegionProbe {
  geo: (() => Promise<RegionCode | null>) | null;
  device(): RegionCode;
}

export interface Detection {
  detected: DetectedRegion;
  persist: boolean;
}

const REGION = /^[A-Z]{2}$/;

export function validRegion(value: unknown): RegionCode | null {
  return typeof value === 'string' && REGION.test(value) ? value : null;
}

export function needsDetection(stored: DetectedRegion | null, now: number): boolean {
  return stored === null || now - stored.at >= DETECTION_MAX_AGE_MS || stored.at > now;
}

export function effectiveRegion(manual: RegionCode | null, detected: RegionCode | null): RegionCode {
  return manual ?? detected ?? DEFAULT_REGION;
}

export function regionSource(manual: RegionCode | null, detected: DetectedRegion | null): RegionSource {
  if (manual !== null) return 'manual';
  return detected?.source ?? 'default';
}

function fromDevice(probe: RegionProbe, now: number): DetectedRegion {
  return {code: validRegion(probe.device()) ?? DEFAULT_REGION, source: 'locale', at: now};
}

export async function detectRegion(probe: RegionProbe, now: number): Promise<Detection> {
  if (probe.geo === null) return {detected: fromDevice(probe, now), persist: true};
  try {
    const country = validRegion(await probe.geo());
    if (country !== null) return {detected: {code: country, source: 'geo', at: now}, persist: true};
    return {detected: fromDevice(probe, now), persist: true};
  } catch {
    return {detected: fromDevice(probe, now), persist: false};
  }
}

export interface DetectedRegionStoreOptions {
  kv: KeyValueStore;
  probe: RegionProbe;
  initial(now: number): DetectedRegion | null;
  now?: () => number;
}

export interface DetectedRegionStore {
  store: Store<DetectedRegion | null>;
  get(): DetectedRegion | null;
  start(): Promise<void>;
}

export function createDetectedRegionStore(options: DetectedRegionStoreOptions): DetectedRegionStore {
  const now = options.now ?? (() => Date.now());
  let stored: DetectedRegion | null = null;
  let running: Promise<void> | null = null;
  const store = createStore<DetectedRegion | null>({
    load: () => {
      stored = readValue(options.kv, KEYS.detectedRegion, CODECS.detectedRegion);
      return stored ?? options.initial(now());
    },
    serverState: null,
  });

  return {
    store,
    get: () => store.get(),
    start() {
      store.get();
      if (!needsDetection(stored, now())) return Promise.resolve();
      running ??= detectRegion(options.probe, now()).then(({detected, persist}) => {
        if (persist && writeValue(options.kv, KEYS.detectedRegion, CODECS.detectedRegion, detected)) stored = detected;
        store.set(() => detected);
      });
      return running;
    },
  };
}
