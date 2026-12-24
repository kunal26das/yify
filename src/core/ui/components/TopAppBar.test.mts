import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {SharedValue} from 'react-native-reanimated';
import {React, act, createKit, findByProp, hosts, press, render, spy, texts} from '../testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';

test('the small bar title is the page H1 and the bar clears the status bar inset', () => {
  const kit = createKit();
  const {TopAppBar} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  const view = render(React.createElement(TopAppBar, {variant: 'small', title: 'Library', actions: [{icon: 'search', label: 'Search your library', onPress: spy(), selected: false}]}));
  const heading = hosts(view.root, 'Text').find((node) => node.props.role === 'heading');
  assert.equal(heading!.props.children, 'Library');
  assert.equal(heading!.props['aria-label'], 'Library');
  assert.equal(heading!.props.numberOfLines, 2);
  assert.equal(findByProp(view.root, 'aria-label', 'Search your library')[0].props['aria-checked'], false);
  const bar = hosts(view.root, 'View')[0];
  assert.equal(Object.assign({}, ...[bar.props.style].flat(Infinity).filter(Boolean)).paddingTop, 24);
});

test('Navigate up goes back when it can and otherwise to the current tab root', () => {
  const kit = createKit({router: {canGoBack: true, segments: ['(tabs)', '(library)', 'list', '[id]']}});
  const {TopAppBar, BACK_LABEL} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  const view = render(React.createElement(TopAppBar, {variant: 'small', title: 'Favourites', back: true}));
  press(findByProp(view.root, 'aria-label', BACK_LABEL).find((node) => node.type === 'Pressable')!);
  assert.equal(kit.router.back.calls.length, 1);
  kit.routerState.canGoBack = false;
  view.update(React.createElement(TopAppBar, {variant: 'small', title: 'Favourites', back: true}));
  press(findByProp(view.root, 'aria-label', BACK_LABEL).find((node) => node.type === 'Pressable')!);
  assert.deepEqual(kit.router.replace.calls, [['/library']]);
});

test('Navigate up on a page with a named parent dismisses to that parent, with or without history', () => {
  const kit = createKit({router: {canGoBack: true, segments: ['(tabs)', '(home)', 'title', 'tv', '[id]', 'season', '[season]']}});
  const {TopAppBar, BACK_LABEL} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  const element = () => React.createElement(TopAppBar, {variant: 'small', title: 'Season 2', back: true, parentHref: '/title/tv/910001'});
  const view = render(element());
  press(findByProp(view.root, 'aria-label', BACK_LABEL).find((node) => node.type === 'Pressable')!);
  kit.routerState.canGoBack = false;
  view.update(element());
  press(findByProp(view.root, 'aria-label', BACK_LABEL).find((node) => node.type === 'Pressable')!);
  assert.deepEqual(kit.router.dismissTo.calls, [['/title/tv/910001'], ['/title/tv/910001']]);
  assert.equal(kit.router.back.calls.length, 0);
  assert.equal(kit.router.replace.calls.length, 0);
});

test('the overflow menu opens an action sheet', () => {
  const kit = createKit();
  const {TopAppBar} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  const openOnTmdb = spy();
  const view = render(React.createElement(TopAppBar, {variant: 'small', title: 'The Matrix', overflow: [{icon: 'open_in_new', label: 'Open on TMDB', onPress: openOnTmdb}]}));
  assert.equal(hosts(view.root, 'Modal')[0].props.visible, false);
  press(findByProp(view.root, 'aria-label', 'More options').find((node) => node.type === 'Pressable')!);
  assert.equal(hosts(view.root, 'Modal')[0].props.visible, true);
  assert.ok(texts(view.root).includes('Open on TMDB'));
});

test('the overlay bar uses media buttons over the backdrop and never draws the title on the image', () => {
  const kit = createKit();
  const {TopAppBar} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  let offset = 0;
  const scrollY = {get: () => offset} as SharedValue<number>;
  const view = render(React.createElement(TopAppBar, {variant: 'overlay', title: 'The Matrix', back: true, actions: [{icon: 'share', label: 'Share', onPress: spy()}], scrollY, revealAfter: 200}));
  const back = findByProp(view.root, 'aria-label', 'Navigate up').find((node) => node.type === 'Pressable');
  assert.equal(Object.assign({}, ...[back!.props.style].flat(Infinity).filter(Boolean)).backgroundColor, 'rgba(0, 0, 0, 0.6)');
  assert.equal(texts(view.root).includes('The Matrix'), false);
  offset = 400;
  act(() => view.update(React.createElement(TopAppBar, {variant: 'overlay', title: 'The Matrix', back: true, scrollY, revealAfter: 200})));
  assert.ok(texts(view.root).includes('The Matrix'));
  assert.equal(hosts(view.root, 'Text').find((node) => node.props.children === 'The Matrix')!.props.role, undefined);
});

test('the Home bar shows the wordmark as its heading', () => {
  const kit = createKit();
  const {TopAppBar} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  const {APP_NAME} = kit.load<typeof import('@/core/config/app')>('src/core/config/app.ts');
  const view = render(React.createElement(TopAppBar, {variant: 'small', wordmark: true}));
  const heading = hosts(view.root, 'Text').find((node) => node.props.role === 'heading');
  assert.equal(heading!.props.children, APP_NAME);
});

test('an action can be a link, which the bar renders as an icon button with that destination', () => {
  const kit = createKit({web: true});
  const {TopAppBar} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  const view = render(React.createElement(TopAppBar, {variant: 'small', wordmark: true, actions: [{icon: 'tv', label: 'Anime', href: '/anime'}]}));
  const [link] = findByProp(view.root, 'aria-label', 'Anime').filter((node) => node.type === 'Pressable');
  assert.equal(link.props.href, '/anime');
  assert.equal(link.props.role, 'link');
  assert.deepEqual(hosts(link, 'Glyph').map((node) => node.props.name), ['tv']);
  press(link);
  assert.deepEqual(kit.router.push.calls, [['/anime']]);
});

test('a small bar with no title still pushes its actions to the end', () => {
  const kit = createKit();
  const {TopAppBar} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  const view = render(React.createElement(TopAppBar, {variant: 'small', back: true, actions: [{icon: 'share', label: 'Share', onPress: spy()}]}));
  assert.equal(hosts(view.root, 'Text').filter((node) => node.props.role === 'heading').length, 0);
  const flat = (node: TestInstance): Record<string, unknown> => Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));
  const row = hosts(view.root, 'View').find((node) => flat(node).flexDirection === 'row' && flat(node).minHeight !== undefined);
  const items = row!.children.filter((child): child is TestInstance => typeof child !== 'string');
  const spacer = items.findIndex((child) => child.type === 'View' && flat(child).flex === 1);
  const share = items.findIndex((child) => findByProp(child, 'aria-label', 'Share').length > 0);
  assert.ok(spacer > 0);
  assert.ok(share > spacer);
});

test('a bar whose screen owns the heading keeps the wordmark as plain text', () => {
  const kit = createKit({web: true});
  const {TopAppBar} = kit.load<typeof import('@/core/ui/components/TopAppBar')>('src/core/ui/components/TopAppBar.tsx');
  const {APP_NAME} = kit.load<typeof import('@/core/config/app')>('src/core/config/app.ts');
  const view = render(React.createElement(TopAppBar, {variant: 'small', wordmark: true, heading: false}));
  assert.equal(hosts(view.root, 'Text').filter((node) => node.props.role === 'heading').length, 0);
  const wordmark = hosts(view.root, 'Text').find((node) => node.props.children === APP_NAME);
  assert.equal(wordmark!.props.numberOfLines, 2);
  const withHeading = render(React.createElement(TopAppBar, {variant: 'small', wordmark: true}));
  const heading = hosts(withHeading.root, 'Text').find((node) => node.props.role === 'heading');
  assert.equal(heading!.props['aria-level'], 1);
  assert.deepEqual(Object.assign({}, ...[wordmark!.props.style].flat(Infinity).filter(Boolean)), Object.assign({}, ...[heading!.props.style].flat(Infinity).filter(Boolean)));
});
