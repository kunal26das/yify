import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PosterGridProps} from '@/core/ui/components/PosterGrid';
import {React, act, createKit, findByProp, hosts, render, spy, texts} from '../testing/kit.mts';
import type {Kit} from '../testing/kit.mts';
import {title} from '../testing/fixtures.mts';
import type {TitleFixture} from '../testing/fixtures.mts';
import type {LoadedModule} from '../../../../tests/helpers/loadTs.mts';

type GridProps = Partial<Omit<PosterGridProps, 'items' | 'subtitleFor'>> & {items?: TitleFixture[]; subtitleFor?: (item: TitleFixture) => string};

const ITEMS = [title(1, 'One', 2001), title(2, 'Two', 2002), title(3, 'Three', 2003), title(4, 'Four', 2004)];

const loaded = new WeakMap<Kit, LoadedModule['PosterGrid']>();

function grid(kit: Kit, props: GridProps) {
  if (!loaded.has(kit)) loaded.set(kit, kit.load('src/core/ui/components/PosterGrid.tsx').PosterGrid);
  const PosterGrid = loaded.get(kit);
  return React.createElement(PosterGrid, {items: ITEMS, surface: 'search', status: 'ready', hasMore: true, loadingMore: false, onLoadMore: spy(), onRetry: spy(), onOpen: spy(), empty: React.createElement('Text', null, 'Nothing'), ...props});
}

test('phones get at least three columns sized from the content width', () => {
  const kit = createKit();
  const layout = kit.load<typeof import('@/core/ui/components/posterGridLayout')>('src/core/ui/components/posterGridLayout.ts');
  assert.equal(layout.gridColumns(layout.gridContentWidth(360, 'compact'), 'compact'), 3);
  assert.equal(layout.gridItemWidth(layout.gridContentWidth(360, 'compact'), 3, 'compact'), 101);
  assert.equal(layout.gridItemWidth(layout.gridContentWidth(412, 'compact'), 3, 'compact'), 118);
  assert.equal(layout.gridColumns(layout.gridContentWidth(1280, 'expanded'), 'expanded'), 7);
  assert.equal(layout.gridContentWidth(2560, 'expanded'), 1280);
  const view = render(grid(kit, {}));
  const list = hosts(view.root, 'FlatList')[0];
  assert.equal(list.props.numColumns, 3);
  assert.equal(list.props.role, 'list');
  assert.equal(list.props.initialNumToRender, 12);
  assert.equal(list.props.onEndReachedThreshold, 0.6);
  assert.equal(findByProp(view.root, 'role', 'listitem').length, 4);
});

test('a tap on a header chip reaches it while the keyboard is open, and a drag dismisses the keyboard', () => {
  const kit = createKit();
  const list = hosts(render(grid(kit, {header: React.createElement('Text', null, 'Chips')})).root, 'FlatList')[0];
  assert.equal(list.props.keyboardShouldPersistTaps, 'handled');
  assert.equal(list.props.keyboardDismissMode, 'on-drag');
});

test('reaching the end loads more only when more exists and nothing is loading', () => {
  const kit = createKit();
  const onLoadMore = spy();
  const view = render(grid(kit, {onLoadMore}));
  act(() => hosts(view.root, 'FlatList')[0].props.onEndReached());
  view.update(grid(kit, {onLoadMore, loadingMore: true}));
  act(() => hosts(view.root, 'FlatList')[0].props.onEndReached());
  view.update(grid(kit, {onLoadMore, hasMore: false}));
  act(() => hosts(view.root, 'FlatList')[0].props.onEndReached());
  assert.equal(onLoadMore.calls.length, 1);
});

test('loading, empty, page error and load-more error states', () => {
  const kit = createKit();
  const loading = render(grid(kit, {items: [], status: 'loading'}));
  assert.equal(findByProp(loading.root, 'aria-busy', true).length, 1);
  assert.ok(texts(loading.root).includes('Loading titles'));
  const empty = render(grid(kit, {items: [], header: React.createElement('Text', null, 'Chips')}));
  assert.deepEqual(texts(empty.root), ['Chips', 'Nothing']);
  const failed = render(grid(kit, {items: [], status: 'error'}));
  assert.equal(findByProp(failed.root, 'role', 'alert').length, 1);
  const moreFailed = render(grid(kit, {status: 'error'}));
  assert.equal(findByProp(moreFailed.root, 'role', 'listitem').length, 4);
  assert.ok(texts(moreFailed.root).includes("Couldn't load more titles."));
});

test('subtitles reach each card, and viewable cards are reported by key only when a consumer asks', () => {
  const kit = createKit();
  const onItemsSeen = spy();
  const view = render(grid(kit, {subtitleFor: (item) => `Sub ${item.title.id}`, onItemsSeen}));
  const list = hosts(view.root, 'FlatList')[0];
  assert.deepEqual(hosts(view.root, 'Pressable').map((node) => node.props['aria-label']), [
    'One, 2001, Movie, Sub 1, rated 7.8 out of 10', 'Two, 2002, Movie, Sub 2, rated 7.8 out of 10',
    'Three, 2003, Movie, Sub 3, rated 7.8 out of 10', 'Four, 2004, Movie, Sub 4, rated 7.8 out of 10',
  ]);
  assert.deepEqual(list.props.viewabilityConfig, {itemVisiblePercentThreshold: 10, minimumViewTime: 50});
  const handler = list.props.onViewableItemsChanged;
  act(() => handler({viewableItems: [{item: ITEMS[0], key: 'movie:1', index: 0, isViewable: true}, {item: ITEMS[1], key: 'movie:2', index: 1, isViewable: false}], changed: []}));
  act(() => handler({viewableItems: [], changed: []}));
  assert.deepEqual(onItemsSeen.calls, [[['movie:1']]]);
  view.update(grid(kit, {onItemsSeen}));
  assert.equal(hosts(view.root, 'FlatList')[0].props.onViewableItemsChanged, handler);
  const plain = render(grid(kit, {}));
  assert.equal(hosts(plain.root, 'FlatList')[0].props.onViewableItemsChanged, undefined);
  assert.equal(hosts(plain.root, 'FlatList')[0].props.viewabilityConfig, undefined);
});
