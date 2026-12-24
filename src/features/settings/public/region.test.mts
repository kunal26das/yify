import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Preferences} from '@/core/domain/preferences';
import type {RegionCode} from '@/core/domain/providers';
import type {DetectedRegion} from '@/core/storage/keys';
import {React, act, createKit, render} from '../../../core/ui/testing/kit.mts';

type RegionPreferences = Pick<Preferences, 'region'>;

function setup({manual = null, stored = null}: {manual?: RegionCode | null; stored?: DetectedRegion | null} = {}) {
  const kit = createKit();
  if (stored !== null) kit.kv.data.set('v2.region.detected', JSON.stringify({v: 1, d: stored}));
  let preferences: RegionPreferences = {region: manual};
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  let answer: ((country: RegionCode | null) => void) | null = null;
  const geo = () => new Promise<RegionCode | null>((resolve) => {
    answer = resolve;
  });
  const region = kit.load<typeof import('@/features/settings/public/region')>('src/features/settings/public/region.ts', {
    './preferences': {
      usePreferences: <Selected,>(select: (state: RegionPreferences) => Selected) => React.useSyncExternalStore(subscribe, () => select(preferences)),
      getPreferences: () => preferences,
    },
    '../platform/regionProbe': {regionProbe: {geo, device: () => 'GB'}, initialDetection: () => null},
  });
  function Probe() {
    return React.createElement('Text', null, `${region.useResolvedRegion() ?? 'unresolved'} / ${region.useEffectiveRegion()}`);
  }
  const view = render(React.createElement(Probe));
  return {
    region,
    text: () => view.root.findByType('Text').props.children,
    setManual(code: RegionCode) {
      preferences = {region: code};
      act(() => {
        for (const listener of [...listeners]) listener();
      });
    },
    answerGeo: async (country: RegionCode) => {
      await act(async () => {
        answer!(country);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    },
    hasAsked: () => answer !== null,
  };
}

test('the resolved region stays empty until detection answers, while the effective region falls back to US', async () => {
  const s = setup();
  assert.equal(s.text(), 'unresolved / US');
  s.region.startRegionDetection();
  assert.equal(s.hasAsked(), true);
  assert.equal(s.text(), 'unresolved / US');
  await s.answerGeo('IN');
  assert.equal(s.text(), 'IN / IN');
});

test('a manual choice or a stored detection resolves the region at once', () => {
  assert.equal(setup({manual: 'DE'}).text(), 'DE / DE');
  assert.equal(setup({stored: {code: 'JP', source: 'geo', at: Date.now()}}).text(), 'JP / JP');
  const s = setup({stored: {code: 'JP', source: 'geo', at: Date.now()}});
  s.setManual('FR');
  assert.equal(s.text(), 'FR / FR');
});
