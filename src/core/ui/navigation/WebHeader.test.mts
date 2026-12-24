import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, act, createKit, findByProp, hosts, press, render, texts} from '../testing/kit.mts';
import {tabProps} from '../testing/tabs.mts';

type ScrollListener = (event: {target: unknown}) => void;

interface FakeDocument {
  addEventListener: (type: string, listener: ScrollListener) => void;
  removeEventListener: (type: string, listener: ScrollListener) => void;
}

const scope = globalThis as {document?: FakeDocument};

test('the header is a banner with the wordmark, Main navigation, search slot and the You link', () => {
  const kit = createKit({web: true});
  const {WebHeader, YOU_LINK_LABEL, WORDMARK_LABEL} = kit.load<typeof import('@/core/ui/navigation/WebHeader')>('src/core/ui/navigation/WebHeader.tsx');
  const {APP_NAME} = kit.load<typeof import('@/core/config/app')>('src/core/config/app.ts');
  const {props} = tabProps(2, {youBadge: 'billing'});
  const view = render(React.createElement(WebHeader, {...props, headerSearch: React.createElement('Text', null, 'Search slot'), account: {name: 'Ada Lovelace', photoUrl: null}}));
  const [banner] = findByProp(view.root, 'role', 'banner');
  assert.deepEqual(banner.props.dataSet, {nav: 'header'});
  assert.equal(WORDMARK_LABEL, `${APP_NAME} home`);
  const links = hosts(view.root, 'Pressable');
  assert.deepEqual(links.map((node) => node.props['aria-label'] ?? hosts(node, 'Text').map((text) => text.props.children).join('')), [WORDMARK_LABEL, 'Home', 'Library', `${YOU_LINK_LABEL}, payment issue`]);
  assert.deepEqual(links.map((node) => node.props.href), ['/', '/', '/library', '/you']);
  assert.deepEqual(links.map((node) => node.props['aria-current']), [undefined, undefined, 'page', undefined]);
  const [nav] = findByProp(view.root, 'role', 'navigation');
  assert.equal(nav.props['aria-label'], 'Main');
  assert.equal(hosts(nav, 'Pressable').length, 2);
  assert.ok(texts(view.root).includes('Search slot'));
  press(links[1]);
  assert.deepEqual(props.navigateToTab.calls, [['(home)-key']]);
});

test('extra links follow Library inside Main navigation, and a current one takes the current state from the tab links', () => {
  const kit = createKit({web: true});
  const {WebHeader, YOU_LINK_LABEL} = kit.load<typeof import('@/core/ui/navigation/WebHeader')>('src/core/ui/navigation/WebHeader.tsx');
  const {props} = tabProps(3);
  const element = (current: boolean) => React.createElement(WebHeader, {...props, headerSearch: null, account: null, extraLinks: [{label: 'Anime', href: '/anime', current}]});
  const view = render(element(false));
  const navLinks = () => hosts(findByProp(view.root, 'role', 'navigation')[0], 'Pressable');
  const you = () => findByProp(view.root, 'aria-label', YOU_LINK_LABEL).find((node) => node.type === 'Pressable');
  assert.deepEqual(navLinks().map((node) => texts(node).join('')), ['Home', 'Library', 'Anime']);
  assert.deepEqual(navLinks().map((node) => node.props.href), ['/', '/library', '/anime']);
  assert.deepEqual(navLinks().map((node) => node.props['aria-current']), [undefined, undefined, undefined]);
  assert.equal(you()!.props['aria-current'], 'page');
  view.update(element(true));
  assert.deepEqual(navLinks().map((node) => node.props['aria-current']), [undefined, undefined, 'page']);
  assert.equal(you()!.props['aria-current'], undefined);
  press(navLinks()[2]);
  assert.deepEqual(kit.router.push.calls, [['/anime']]);
  assert.deepEqual(props.navigateToTab.calls, []);
});

test('signed out, the You link shows the person glyph', () => {
  const kit = createKit({web: true});
  const {WebHeader} = kit.load<typeof import('@/core/ui/navigation/WebHeader')>('src/core/ui/navigation/WebHeader.tsx');
  const {props} = tabProps(0);
  const view = render(React.createElement(WebHeader, {...props, headerSearch: null, account: null}));
  assert.deepEqual(hosts(view.root, 'Glyph').map((node) => node.props.name), ['person']);
  assert.equal(hosts(view.root, 'Pressable').at(-1)!.props['aria-label'], 'You: account and settings');
});

test('the header turns surfaceContainer once the page scrolls, and horizontal rails never reset it', () => {
  const kit = createKit({web: true});
  const listeners: ScrollListener[] = [];
  const previous = scope.document;
  scope.document = {
    addEventListener: (type, listener) => listeners.push(listener),
    removeEventListener: () => undefined,
  };
  try {
    const {WebHeader, verticalScrollTop} = kit.load<typeof import('@/core/ui/navigation/WebHeader')>('src/core/ui/navigation/WebHeader.tsx');
    const {props} = tabProps(0);
    const view = render(React.createElement(WebHeader, {...props, headerSearch: null, account: null}));
    const banner = () => findByProp(view.root, 'role', 'banner')[0];
    const background = () => Object.assign({}, ...banner().props.style.flat(Infinity).filter(Boolean)).backgroundColor;
    assert.equal(background(), 'var(--c-surface)');
    const page = {scrollTop: 640, scrollHeight: 4000, clientHeight: 800};
    const rail = {scrollTop: 0, scrollLeft: 900, scrollHeight: 260, clientHeight: 260};
    act(() => listeners.forEach((listener) => listener({target: page})));
    assert.equal(background(), 'var(--c-surfaceContainer)');
    act(() => listeners.forEach((listener) => listener({target: rail})));
    assert.equal(background(), 'var(--c-surfaceContainer)');
    act(() => listeners.forEach((listener) => listener({target: {scrollingElement: {scrollTop: 0, scrollHeight: 4000, clientHeight: 800}}})));
    assert.equal(background(), 'var(--c-surface)');
    assert.equal(verticalScrollTop(null), null);
    assert.equal(verticalScrollTop(rail), null);
    view.unmount();
  } finally {
    scope.document = previous;
  }
});
