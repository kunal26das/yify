import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {PlusOfferProps} from '@/features/monetization/components/PlusOffer';
import type {Mocks} from '../../../../tests/helpers/loadTs.mts';
import {React, act, createKit, findByProp, hosts, render, texts} from '../../../core/ui/testing/kit.mts';

function surfaceHost(options: {reducedMotion?: boolean} = {}) {
  const kit = createKit();
  const surface = kit.load<typeof import('@/features/monetization/ads/transitionSurface')>('src/features/monetization/ads/transitionSurface.ts');
  const extra: Mocks = {'../ads/transitionSurface': surface};
  if (options.reducedMotion) extra['react-native-reanimated'] = {...kit.mocks['react-native-reanimated'], useReducedMotion: () => true};
  const {AdTransitionHost} = kit.load<typeof import('@/features/monetization/public/AdTransitionHost')>('src/features/monetization/public/AdTransitionHost.tsx', extra);
  const view = render(React.createElement(AdTransitionHost));
  return {kit, surface, view};
}

describe('AdTransitionHost (B5.4)', () => {
  it('stays hidden until a show flow starts, then announces the title with no ad wording', () => {
    const {kit, surface, view} = surfaceHost();
    const modal = () => hosts(view.root, 'Modal')[0];
    assert.equal(modal().props.visible, false);
    act(() => surface.showTransitionSurface({title: 'The Matrix', posterPath: '/matrix.jpg'}));
    assert.equal(modal().props.visible, true);
    assert.equal(modal().props.animationType, 'fade');
    assert.equal(modal().props.statusBarTranslucent, true);
    assert.equal(modal().props.navigationBarTranslucent, true);
    const status = findByProp(view.root, 'role', 'status');
    assert.equal(status.length, 1);
    assert.equal(status[0].props['aria-label'], 'Opening The Matrix');
    assert.deepEqual(texts(view.root), ['Opening The Matrix…']);
    assert.equal(texts(view.root).some((text) => /\bad\b/i.test(text)), false);
    assert.deepEqual(kit.rn.AccessibilityInfo.announceForAccessibility.calls, [['Opening The Matrix']]);
    assert.equal(hosts(view.root, 'ActivityIndicator').length, 0);
    act(() => surface.hideTransitionSurface());
    assert.equal(modal().props.visible, false);
  });

  it('does not fade under reduced motion', () => {
    const {surface, view} = surfaceHost({reducedMotion: true});
    act(() => surface.showTransitionSurface({title: 'Heat', posterPath: null}));
    assert.equal(hosts(view.root, 'Modal')[0].props.animationType, 'none');
  });
});

describe('PlusSheetHost', () => {
  it('opens the paywall for its placement, steps aside for a trailer and closes', () => {
    const kit = createKit();
    const sheet = kit.load<typeof import('@/features/monetization/plus/paywallSheet')>('src/features/monetization/plus/paywallSheet.ts');
    const overlays = kit.load<typeof import('@/core/ui/overlays')>('src/core/ui/overlays.ts');
    const {PlusSheetHost} = kit.load<typeof import('@/features/monetization/public/PlusSheetHost')>('src/features/monetization/public/PlusSheetHost.tsx', {
      '../plus/paywallSheet': sheet,
      '@/core/ui/overlays': overlays,
      '../components/PlusOffer': {PlusOffer: (props: PlusOfferProps) => React.createElement('PlusOfferStub', props)},
    });
    const view = render(React.createElement(PlusSheetHost));
    assert.equal(hosts(view.root, 'Modal').length, 0);
    act(() => sheet.showPaywallSheet('list_limit'));
    const offer = () => hosts(view.root, 'PlusOfferStub')[0];
    const open = () => view.root.find((node) => typeof node.type === 'function' && node.props.testID === 'plus-sheet').props.open;
    assert.equal(offer().props.placement, 'list_limit');
    assert.equal(offer().props.container, 'sheet');
    assert.equal(open(), true);
    assert.equal(hosts(view.root, 'Modal')[0].props.visible, true);
    assert.equal(sheet.isPaywallSheetOpen(), true);
    act(() => overlays.setPlayerOpen(true));
    assert.equal(open(), false);
    assert.equal(sheet.isPaywallSheetOpen(), true);
    act(() => overlays.setPlayerOpen(false));
    assert.equal(open(), true);
    act(() => sheet.closePaywallSheet());
    assert.equal(open(), false);
    assert.equal(sheet.isPaywallSheetOpen(), false);
    act(() => sheet.showPaywallSheet('insights'));
    assert.equal(offer().props.placement, 'insights');
    assert.equal(open(), true);
  });
});
