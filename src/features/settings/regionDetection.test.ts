import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {DetectedRegion} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {RegionProbe} from './regionDetection';
import {
  createDetectedRegionStore,
  DEFAULT_REGION,
  DETECTION_MAX_AGE_MS,
  detectRegion,
  effectiveRegion,
  needsDetection,
  regionSource,
  validRegion,
} from './regionDetection';

function memoryKv(initial: Record<string, string> = {}): KeyValueStore & {data: Map<string, string>} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getString: (key) => data.get(key),
    setString: (key, value) => {
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

function stored(region: DetectedRegion): string {
  return JSON.stringify({v: 1, d: region});
}

test('the effective region is the manual choice, then the detected one, then US', () => {
  assert.equal(effectiveRegion('GB', 'IN'), 'GB');
  assert.equal(effectiveRegion(null, 'IN'), 'IN');
  assert.equal(effectiveRegion(null, null), DEFAULT_REGION);
  assert.equal(DEFAULT_REGION, 'US');
  assert.equal(regionSource('GB', {code: 'IN', source: 'geo', at: 1}), 'manual');
  assert.equal(regionSource(null, {code: 'IN', source: 'geo', at: 1}), 'geo');
  assert.equal(regionSource(null, {code: 'IN', source: 'locale', at: 1}), 'locale');
  assert.equal(regionSource(null, null), 'default');
  assert.equal(validRegion('in'), null);
  assert.equal(validRegion('ZA'), 'ZA');
});

test('detection runs when the stored value is missing, a week old or from the future', () => {
  assert.equal(needsDetection(null, NOW), true);
  assert.equal(needsDetection({code: 'IN', source: 'geo', at: NOW - DETECTION_MAX_AGE_MS + 1}, NOW), false);
  assert.equal(needsDetection({code: 'IN', source: 'geo', at: NOW - DETECTION_MAX_AGE_MS}, NOW), true);
  assert.equal(needsDetection({code: 'IN', source: 'geo', at: NOW + 1}, NOW), true);
  assert.equal(DETECTION_MAX_AGE_MS, 7 * DAY);
});

test('native detection stores the device region without any network call', async () => {
  const kv = memoryKv();
  const probe: RegionProbe = {geo: null, device: () => 'PH'};
  const regions = createDetectedRegionStore({kv, probe, initial: (now) => ({code: probe.device(), source: 'locale', at: now}), now: () => NOW});
  assert.deepEqual(regions.get(), {code: 'PH', source: 'locale', at: NOW});
  await regions.start();
  assert.deepEqual(JSON.parse(kv.data.get('v2.region.detected') ?? 'null').d, {code: 'PH', source: 'locale', at: NOW});
});

test('web asks /geo first and stores its country', async () => {
  const kv = memoryKv();
  let calls = 0;
  const probe: RegionProbe = {geo: async () => {
    calls += 1;
    return 'IN';
  }, device: () => 'US'};
  const regions = createDetectedRegionStore({kv, probe, initial: () => null, now: () => NOW});
  assert.equal(regions.get(), null);
  await regions.start();
  assert.deepEqual(regions.get(), {code: 'IN', source: 'geo', at: NOW});
  assert.equal(calls, 1);
  await createDetectedRegionStore({kv, probe, initial: () => null, now: () => NOW + DAY}).start();
  assert.equal(calls, 1);
});

test('web falls back to the device region when /geo has no country, and retries next start when it fails', async () => {
  assert.deepEqual(await detectRegion({geo: async () => null, device: () => 'ZA'}, NOW), {detected: {code: 'ZA', source: 'locale', at: NOW}, persist: true});
  const kv = memoryKv();
  const failing: RegionProbe = {geo: async () => {
    throw new Error('offline');
  }, device: () => 'GB'};
  const regions = createDetectedRegionStore({kv, probe: failing, initial: () => null, now: () => NOW});
  await regions.start();
  assert.deepEqual(regions.get(), {code: 'GB', source: 'locale', at: NOW});
  assert.equal(kv.data.has('v2.region.detected'), false);
});

test('a fresh stored detection is used as is and an expired one is refreshed', async () => {
  const fresh = memoryKv({'v2.region.detected': stored({code: 'IN', source: 'geo', at: NOW - DAY})});
  let calls = 0;
  const probe: RegionProbe = {geo: async () => {
    calls += 1;
    return 'GB';
  }, device: () => 'US'};
  const kept = createDetectedRegionStore({kv: fresh, probe, initial: () => null, now: () => NOW});
  await kept.start();
  assert.deepEqual(kept.get(), {code: 'IN', source: 'geo', at: NOW - DAY});
  assert.equal(calls, 0);
  const expired = memoryKv({'v2.region.detected': stored({code: 'IN', source: 'geo', at: NOW - 8 * DAY})});
  const refreshed = createDetectedRegionStore({kv: expired, probe, initial: () => null, now: () => NOW});
  assert.equal(refreshed.get()?.code, 'IN');
  await refreshed.start();
  assert.deepEqual(refreshed.get(), {code: 'GB', source: 'geo', at: NOW});
  assert.equal(calls, 1);
});

test('an invalid device region falls back to US', async () => {
  assert.deepEqual(await detectRegion({geo: null, device: () => 'zz-top'}, NOW), {detected: {code: 'US', source: 'locale', at: NOW}, persist: true});
});

test('a store built without a clock judges a stored detection by Date.now at each start, not when it is created', async (t) => {
  const kv = memoryKv({'v2.region.detected': stored({code: 'IN', source: 'geo', at: NOW})});
  let calls = 0;
  const probe: RegionProbe = {geo: async () => {
    calls += 1;
    return 'GB';
  }, device: () => 'US'};
  const regions = createDetectedRegionStore({kv, probe, initial: () => null});
  t.mock.timers.enable({apis: ['Date'], now: NOW + DAY});
  await regions.start();
  assert.deepEqual([regions.get(), calls], [{code: 'IN', source: 'geo', at: NOW}, 0]);
  t.mock.timers.setTime(NOW + 8 * DAY);
  await regions.start();
  assert.deepEqual([regions.get(), calls], [{code: 'GB', source: 'geo', at: NOW + 8 * DAY}, 1]);
});
