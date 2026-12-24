import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ReactElement, ReactNode} from 'react';
import type {PosterGridProps} from '@/core/ui/components/PosterGrid.web';
import {React, act, createKit, findByProp, hosts, press, render, spy, texts} from '../testing/kit.mts';
import type {Kit} from '../testing/kit.mts';
import {title} from '../testing/fixtures.mts';
import type {TitleFixture} from '../testing/fixtures.mts';
import type {LoadedModule} from '../../../../tests/helpers/loadTs.mts';
import type {RenderResult} from '../../../../tests/helpers/render.mts';

type GridProps = Partial<Omit<PosterGridProps, 'items' | 'subtitleFor'>> & {items?: TitleFixture[]; subtitleFor?: (item: TitleFixture) => string};

interface ObservedTarget {
  dataset: {itemKey?: string};
}

interface ObservedEntry {
  isIntersecting: boolean;
  target: ObservedTarget;
}

const scope = globalThis as {IntersectionObserver?: unknown};

const loaded = new WeakMap<Kit, LoadedModule['PosterGrid']>();

function grid(kit: Kit, props: GridProps) {
  if (!loaded.has(kit)) loaded.set(kit, kit.load('src/core/ui/components/PosterGrid.web.tsx').PosterGrid);
  const PosterGrid = loaded.get(kit);
  return React.createElement(PosterGrid, {items: [title(1, 'One', 2001), title(2, 'Two', 2002)], surface: 'search', status: 'ready', hasMore: true, loadingMore: false, onLoadMore: spy(), onRetry: spy(), onOpen: spy(), empty: React.createElement('Text', null, 'Nothing'), ...props});
}

test('the web grid is a CSS grid list of links followed by a Load more button', () => {
  const kit = createKit({web: true});
  const onLoadMore = spy();
  const view = render(grid(kit, {onLoadMore}));
  const [list] = findByProp(view.root, 'role', 'list');
  const style = Object.assign({}, ...[list.props.style].flat(Infinity).filter(Boolean));
  assert.equal(style.display, 'grid');
  assert.equal(style.gridTemplateColumns, 'repeat(auto-fill, minmax(clamp(100px, 13vw, 168px), 1fr))');
  assert.equal(findByProp(view.root, 'role', 'listitem').length, 2);
  assert.deepEqual(hosts(view.root, 'Pressable').filter((node) => node.props.role === 'link').map((node) => node.props.href), ['/title/movie/1-one', '/title/movie/2-two']);
  const loadMore = hosts(view.root, 'Pressable').find((node) => hosts(node, 'Text').some((text) => text.props.children === 'Load more'));
  press(loadMore!);
  assert.equal(onLoadMore.calls.length, 1);
});

test('after 400 titles the button asks to refine the search instead of loading more', () => {
  const kit = createKit({web: true});
  const items = Array.from({length: 401}, (_, index) => title(index + 1, `Title ${index + 1}`, 2000));
  const view = render(grid(kit, {items}));
  assert.equal(findByProp(view.root, 'role', 'listitem').length, 400);
  const refine = hosts(view.root, 'Pressable').find((node) => hosts(node, 'Text').some((text) => text.props.children === 'Refine your search to see more'));
  assert.equal(refine!.props['aria-disabled'], true);
});

test('initial loading is busy with skeletons, and errors without results show the page error', () => {
  const kit = createKit({web: true});
  const loading = render(grid(kit, {items: [], status: 'loading'}));
  assert.equal(findByProp(loading.root, 'aria-busy', true).length, 1);
  assert.ok(texts(loading.root).includes('Loading titles'));
  const failed = render(grid(kit, {items: [], status: 'error'}));
  assert.equal(findByProp(failed.root, 'role', 'alert').length, 1);
});

function fakeObservers() {
  const observers: FakeIntersectionObserver[] = [];
  class FakeIntersectionObserver {
    declare callback: (entries: ObservedEntry[]) => void;
    declare options: IntersectionObserverInit | undefined;
    declare targets: ObservedTarget[];
    declare disconnected: boolean;
    constructor(callback: (entries: ObservedEntry[]) => void, options?: IntersectionObserverInit) {
      this.callback = callback;
      this.options = options;
      this.targets = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(target: ObservedTarget) {
      this.targets.push(target);
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  return {observers, FakeIntersectionObserver};
}

function domList() {
  const state: {view: RenderResult | null} = {view: null};
  const createNodeMock = (element: ReactElement<{role?: string; children?: ReactNode}>) => {
    if (element.props.role !== 'list') return null;
    const initial = (React.Children.toArray(element.props.children) as ReactElement<{dataSet?: {itemKey?: string}}>[]).filter((child) => child?.props?.dataSet?.itemKey).map((child) => child.props.dataSet!.itemKey);
    return {
      get children() {
        const keys = state.view === null ? initial : findByProp(state.view.root, 'role', 'listitem').map((node) => node.props.dataSet.itemKey);
        return keys.map((itemKey) => ({dataset: {itemKey}}));
      },
    };
  };
  return {state, createNodeMock};
}

test('subtitles reach each card, and only cards that intersect the viewport are reported as seen', () => {
  const kit = createKit({web: true});
  const {observers, FakeIntersectionObserver} = fakeObservers();
  const original = scope.IntersectionObserver;
  scope.IntersectionObserver = FakeIntersectionObserver;
  try {
    const onItemsSeen = spy();
    const dom = domList();
    const view = render(grid(kit, {hasMore: false, subtitleFor: (item) => `Sub ${item.title.id}`, onItemsSeen}), {createNodeMock: dom.createNodeMock});
    dom.state.view = view;
    assert.deepEqual(findByProp(view.root, 'role', 'listitem').map((node) => node.props.dataSet), [{itemKey: 'movie:1'}, {itemKey: 'movie:2'}]);
    assert.deepEqual(hosts(view.root, 'Pressable').filter((node) => node.props.role === 'link').map((node) => node.props['aria-label']), [
      'One, 2001, Movie, Sub 1, rated 7.8 out of 10', 'Two, 2002, Movie, Sub 2, rated 7.8 out of 10',
    ]);
    const live = observers.filter((observer) => !observer.disconnected);
    assert.equal(live.length, 1);
    const [observer] = live;
    assert.equal(observer.options?.root ?? null, null, 'cards are seen against the viewport itself');
    assert.equal(observer.options?.rootMargin, undefined, 'no margin counts an off-screen card as seen');
    assert.deepEqual(observer.targets.map((target) => target.dataset.itemKey), ['movie:1', 'movie:2']);
    act(() => observer.callback([{isIntersecting: true, target: observer.targets[1]}, {isIntersecting: false, target: observer.targets[0]}]));
    act(() => observer.callback([{isIntersecting: false, target: observer.targets[1]}]));
    assert.deepEqual(onItemsSeen.calls, [[['movie:2']]]);
    view.update(grid(kit, {hasMore: false, items: [title(1, 'One', 2001), title(2, 'Two', 2002), title(3, 'Three', 2003)], onItemsSeen}));
    assert.equal(observer.disconnected, true);
    assert.deepEqual(observers.at(-1)!.targets.map((target) => target.dataset.itemKey), ['movie:1', 'movie:2', 'movie:3']);
    view.unmount();
    assert.equal(observers.every((item) => item.disconnected), true);
    const plain = render(grid(kit, {hasMore: false}), {createNodeMock: domList().createNodeMock});
    assert.equal(observers.filter((item) => !item.disconnected).length, 0);
    plain.unmount();
  } finally {
    scope.IntersectionObserver = original;
  }
});
