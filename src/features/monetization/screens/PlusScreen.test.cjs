const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, createKit, hosts, render, texts} = require('../../../core/ui/testing/kit.cjs');

const {PLUS_NAME} = createKit().load('src/core/config/app.ts');

function screen(source) {
  const kit = createKit();
  const {PlusScreen} = kit.load('src/features/monetization/screens/PlusScreen.tsx', {
    'expo-router': {...kit.mocks['expo-router'], useLocalSearchParams: () => (source === undefined ? {} : {source})},
    '../components/PlusOffer': {PlusOffer: (props) => React.createElement('PlusOfferStub', props)},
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
