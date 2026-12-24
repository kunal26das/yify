const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, render} = require('../../../core/ui/testing/kit.cjs');

function setup({manual = null, stored = null} = {}) {
  const kit = createKit();
  if (stored !== null) kit.kv.data.set('v2.region.detected', JSON.stringify({v: 1, d: stored}));
  let preferences = {region: manual};
  const listeners = new Set();
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  let answer = null;
  const geo = () => new Promise((resolve) => {
    answer = resolve;
  });
  const region = kit.load('src/features/settings/public/region.ts', {
    './preferences': {
      usePreferences: (select) => React.useSyncExternalStore(subscribe, () => select(preferences)),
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
    setManual(code) {
      preferences = {region: code};
      act(() => {
        for (const listener of [...listeners]) listener();
      });
    },
    answerGeo: async (country) => {
      await act(async () => {
        answer(country);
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
