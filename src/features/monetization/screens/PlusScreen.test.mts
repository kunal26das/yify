import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PlusOfferProps} from '@/features/monetization/components/PlusOffer';
import {React, createKit, hosts, render, texts} from '../../../core/ui/testing/kit.mts';

const {PLUS_NAME} = createKit().load<typeof import('@/core/config/app')>('src/core/config/app.ts');

function screen(source: string | undefined) {
  const kit = createKit();
  const {PlusScreen} = kit.load<typeof import('@/features/monetization/screens/PlusScreen')>('src/features/monetization/screens/PlusScreen.tsx', {
    'expo-router': {...kit.mocks['expo-router'], useLocalSearchParams: () => (source === undefined ? {} : {source})},
    '../components/PlusOffer': {PlusOffer: (props: PlusOfferProps) => React.createElement('PlusOfferStub', props)},
  });
  return render(React.createElement(PlusScreen));
}

test('/plus renders the Plus page for a valid source and falls back to plus_route', () => {
  const view = screen('list_limit');
  const offer = hosts(view.root, 'PlusOfferStub');
  assert.equal(offer.length, 1);
  assert.deepEqual(offer[0].props, {placement: 'list_limit', container: 'page'});
  assert.ok(texts(view.root).includes(PLUS_NAME));
  assert.equal(texts(view.root).some((text) => /being rebuilt/.test(text)), false);
  for (const source of [undefined, 'promo', 'LIST_LIMIT']) {
    assert.equal(hosts(screen(source).root, 'PlusOfferStub')[0].props.placement, 'plus_route');
  }
});
