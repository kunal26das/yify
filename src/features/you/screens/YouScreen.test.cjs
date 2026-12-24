const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, createKit, hosts, render, texts} = require('../../../core/ui/testing/kit.cjs');

test('the You tab shows the account card, the Plus card, the Anime entry and the settings list in order', () => {
  const kit = createKit();
  const {YouScreen} = kit.load('src/features/you/screens/YouScreen.tsx', {
    '@/features/account/public/AccountCard': {AccountCard: () => React.createElement('AccountCard')},
    '@/features/anime/public/AnimeEntry': {AnimeEntry: () => React.createElement('AnimeEntry')},
    '../components/PlusCard': {PlusCard: () => React.createElement('PlusCard')},
    '@/features/settings/public/SettingsList': {SettingsList: () => React.createElement('SettingsList')},
  });
  const view = render(React.createElement(YouScreen));
  const order = view.root.findAll((node) => ['AccountCard', 'PlusCard', 'AnimeEntry', 'SettingsList'].includes(node.type)).map((node) => node.type);
  assert.deepEqual(order, ['AccountCard', 'PlusCard', 'AnimeEntry', 'SettingsList']);
  assert.ok(texts(view.root).includes('You'));
  assert.equal(hosts(view.root, 'Glyph').some((node) => node.props.name === 'arrow_back'), false);
  assert.equal(texts(view.root).some((line) => /being rebuilt/.test(line)), false);
  view.unmount();
});
