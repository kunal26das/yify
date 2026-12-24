import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Provider} from '@/core/domain/providers';
import type {ProviderOffer} from '@/features/title/components/ProviderRow';
import type {Mocks} from '../../../../tests/helpers/loadTs.mts';
import {React, createKit, findByProp, hosts, press, render, spy, texts, touchableStyle} from '../../../core/ui/testing/kit.mts';

const LINK = 'https://www.themoviedb.org/movie/603-the-matrix/watch?locale=IN';
const NETFLIX: Provider = {id: 8, name: 'Netflix', logoPath: '/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg', priority: 1};
const PRIME: Provider = {id: 119, name: 'Amazon Prime Video', logoPath: null, priority: 2};

function setup(options: {web?: boolean} = {}) {
  const kit = createKit({web: options.web === true});
  const openUrl = spy(() => Promise.resolve(true));
  const extra: Mocks = {'@/core/platform/openUrl': {openUrl}};
  if (options.web) extra['../platform/titlePlatform'] = kit.load<typeof import('@/features/title/platform/titlePlatform.web')>('src/features/title/platform/titlePlatform.web.ts');
  const mod = kit.load<typeof import('@/features/title/components/ProviderRow')>('src/features/title/components/ProviderRow.tsx', extra);
  return {kit, mod, openUrl};
}

test('a provider row is a titleMedium label over 72 dp tiles with a 48 dp logo and a two-line name', () => {
  const {mod} = setup();
  const offers: ProviderOffer[] = [{provider: NETFLIX, type: 'stream'}, {provider: PRIME, type: 'stream'}];
  const view = render(React.createElement(mod.ProviderRow, {label: 'Stream', offers, watchLink: LINK, onOpen: spy()}));
  const heading = hosts(view.root, 'Text').find((node) => node.props.role === 'heading');
  assert.equal(texts(heading!)[0] ?? heading!.props.children, 'Stream');
  assert.equal(findByProp(view.root, 'role', 'list').length, 1);
  assert.equal(findByProp(view.root, 'role', 'listitem').length, 2);
  const tiles = findByProp(view.root, 'role', 'link');
  assert.equal(tiles.length, 2);
  for (const tile of tiles) assert.equal(touchableStyle(tile).width, mod.TILE_WIDTH);
  assert.equal(mod.TILE_WIDTH, 72);
  assert.equal(mod.TILE_LOGO, 48);
  const names = hosts(view.root, 'Text').filter((node) => node.props.numberOfLines === 2);
  assert.deepEqual(names.map((node) => node.props.children), ['Netflix', 'Amazon Prime Video']);
  assert.ok(texts(view.root).includes('A'));
});

test('tiles carry the B3.14 accessible name and open the watch link through openUrl after tracking', () => {
  const {mod, openUrl} = setup();
  const onOpen = spy();
  const offer: ProviderOffer = {provider: NETFLIX, type: 'rent'};
  const view = render(React.createElement(mod.ProviderRow, {label: 'Rent', offers: [offer], watchLink: LINK, onOpen}));
  const [tile] = findByProp(view.root, 'aria-label', 'Netflix, Rent. Opens viewing options in your browser.');
  assert.ok(tile);
  press(tile);
  assert.deepEqual(onOpen.calls, [[offer]]);
  assert.deepEqual(openUrl.calls, [[LINK]]);
});

test('the Your services row names the offer type after each provider', () => {
  const {mod} = setup();
  const offers: ProviderOffer[] = [{provider: NETFLIX, type: 'stream'}, {provider: PRIME, type: 'rent'}];
  const view = render(React.createElement(mod.ProviderRow, {label: 'Your services', offers, watchLink: LINK, onOpen: spy(), showOfferType: true}));
  assert.ok(texts(view.root).includes('Netflix · Stream'));
  assert.ok(texts(view.root).includes('Amazon Prime Video · Rent'));
  assert.equal(findByProp(view.root, 'aria-label', 'Amazon Prime Video, Rent. Opens viewing options in your browser.').length, 1);
});

test('without a watch link the tiles are not interactive', () => {
  const {mod, openUrl} = setup();
  const view = render(React.createElement(mod.ProviderRow, {label: 'Buy', offers: [{provider: NETFLIX, type: 'buy'}], watchLink: null, onOpen: spy()}));
  assert.equal(hosts(view.root, 'Pressable').length, 0);
  assert.equal(findByProp(view.root, 'aria-label', 'Netflix, Buy').length, 1);
  assert.equal(openUrl.calls.length, 0);
  const empty = render(React.createElement(mod.ProviderRow, {label: 'Free', offers: [], watchLink: LINK, onOpen: spy()}));
  assert.equal(empty.root.children.length, 0);
});

test('on web each tile is a link to the watch page in a new tab and only tracks on press', () => {
  const {mod, openUrl} = setup({web: true});
  const onOpen = spy();
  const offer: ProviderOffer = {provider: NETFLIX, type: 'stream'};
  const view = render(React.createElement(mod.ProviderRow, {label: 'Stream', offers: [offer], watchLink: LINK, onOpen}));
  const [tile] = findByProp(view.root, 'role', 'link');
  assert.equal(tile.props.href, LINK);
  assert.deepEqual(tile.props.hrefAttrs, {target: '_blank', rel: 'noopener noreferrer'});
  press(tile, {button: 0});
  assert.deepEqual(onOpen.calls, [[offer]]);
  assert.equal(openUrl.calls.length, 0);
});
