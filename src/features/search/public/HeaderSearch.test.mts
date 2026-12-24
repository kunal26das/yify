import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import TestRenderer from 'react-test-renderer';
import type {ReactTestRenderer} from 'react-test-renderer';
import type {UrlParams} from '@/core/navigation/urlState';
import type {SearchCommit} from '@/features/search/headerQuery';
import {React, act, createKit, findByProp, spy} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';

interface KeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  target: {tagName?: string; isContentEditable?: boolean};
  preventDefault: Spy<undefined>;
}

type KeyListener = (event: KeyEvent) => void;

interface FakeDocument {
  dialog: object | null;
  regions: FakeRegion[];
  addEventListener: (type: string, listener: KeyListener) => void;
  removeEventListener: (type: string, listener: KeyListener) => void;
  querySelector: (selector: string) => object | null;
  querySelectorAll: (selector: string) => FakeRegion[];
  listenerCount: () => number;
  keydown: (init: Partial<KeyEvent>) => KeyEvent;
}

interface FakeNode {
  type: unknown;
  props: unknown;
  focused: boolean;
  focus: Spy<void>;
  select: Spy<undefined>;
  blur: Spy<undefined>;
  isFocused?: () => boolean;
}

interface SetupOptions {
  width?: number;
  pathname?: string;
  params?: UrlParams;
}

type FakeElement = ReturnType<typeof element>;
type FakeRegion = ReturnType<typeof region>;

const scope = globalThis as {document?: unknown};
const RECENT_KEY = 'v2.search.recent';

function createDocument() {
  const listeners = new Set<KeyListener>();
  const document: FakeDocument = {
    dialog: null,
    regions: [],
    addEventListener: (type, listener) => {
      if (type === 'keydown') listeners.add(listener);
    },
    removeEventListener: (type, listener) => {
      if (type === 'keydown') listeners.delete(listener);
    },
    querySelector: (selector) => (selector === '[aria-modal="true"]' ? document.dialog : null),
    querySelectorAll: (selector) => (selector === '[data-search-results]' ? document.regions : []),
    listenerCount: () => listeners.size,
    keydown(init) {
      const event = {key: '/', ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target: {tagName: 'BODY'}, preventDefault: spy(), ...init};
      for (const listener of [...listeners]) listener(event);
      return event;
    },
  };
  return document;
}

function element({focusable = true, filters = false, disabled = false, visible = true}: {focusable?: boolean; filters?: boolean; disabled?: boolean; visible?: boolean} = {}) {
  return {
    focus: spy(),
    getClientRects: () => (visible ? [{}] : []),
    getAttribute: (name: string) => (name === 'aria-disabled' && disabled ? 'true' : null),
    closest: (selector: string) => (selector === '[data-search-filters]' && filters ? {} : null),
    focusable,
  };
}

function region(children: FakeElement[]) {
  return {
    getClientRects: () => [{}],
    querySelectorAll: () => children,
  };
}

function createLocation(pathname: string, params: UrlParams) {
  let current = {pathname, params};
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    pathname: () => current.pathname,
    params: () => current.params,
    go(nextPathname: string, nextParams: UrlParams = {}) {
      current = {pathname: nextPathname, params: nextParams};
      for (const listener of [...listeners]) listener();
    },
  };
}

const prepared = new WeakSet<TestContext>();

function prepare(t: TestContext) {
  if (prepared.has(t)) return;
  prepared.add(t);
  t.mock.timers.enable({apis: ['setTimeout']});
  const previous = scope.document;
  t.after(() => {
    if (previous === undefined) delete scope.document;
    else scope.document = previous;
  });
}

function setup(t: TestContext, options: SetupOptions = {}) {
  prepare(t);
  const document = createDocument();
  scope.document = document;
  const kit = createKit({web: true});
  kit.rn.setWindowDimensions({width: options.width ?? 1280});
  const headerQuery = kit.load<typeof import('@/features/search/headerQuery')>('src/features/search/headerQuery.ts');
  const keyboard = kit.load<typeof import('@/features/search/platform/keyboard.web')>('src/features/search/platform/keyboard.web.ts');
  const location = createLocation(options.pathname ?? '/', options.params ?? {});
  const {HeaderSearch} = kit.load<typeof import('@/features/search/public/HeaderSearch')>('src/features/search/public/HeaderSearch.tsx', {
    'expo-router': {
      useRouter: () => kit.router,
      usePathname: () => React.useSyncExternalStore(location.subscribe, location.pathname),
      useGlobalSearchParams: () => React.useSyncExternalStore(location.subscribe, location.params),
    },
    '../headerQuery': headerQuery,
    '../platform/keyboard': keyboard,
  });
  const nodes: FakeNode[] = [];
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = TestRenderer.create(React.createElement(HeaderSearch), {
      createNodeMock: (host) => {
        const node: FakeNode = {type: host.type, props: host.props, focused: false, focus: spy(), select: spy(), blur: spy()};
        node.focus = spy(() => {
          node.focused = true;
        });
        node.isFocused = () => node.focused;
        nodes.push(node);
        return node;
      },
    });
  });
  const root: TestInstance = renderer!.root;
  const s = {
    kit,
    document,
    headerQuery,
    root,
    input: () => findByProp(root, 'role', 'searchbox')[0],
    inputNode: () => nodes.find((node) => node.type === 'TextInput'),
    value: (): unknown => s.input().props.value,
    type: (text: string): unknown => act(() => s.input().props.onChangeText(text)),
    submit: (text: string): unknown => act(() => s.input().props.onSubmitEditing({nativeEvent: {text}})),
    escape: (): unknown => act(() => s.input().props.onKeyPress({nativeEvent: {key: 'Escape'}})),
    tick: (ms: number) => act(() => t.mock.timers.tick(ms)),
    register: (commit: SearchCommit, details: {query?: string; focus?: () => void}) => {
      let unregister: () => void;
      act(() => {
        unregister = headerQuery.registerSearchCommit(commit, details);
      });
      return () => act(() => unregister());
    },
    go: (pathname: string, params?: UrlParams) => act(() => location.go(pathname, params)),
    navigations: () => kit.router.navigate.calls.map(([href]) => href),
    recent: (): string[] => {
      const stored = kit.kv.data.get(RECENT_KEY);
      return stored === undefined ? [] : JSON.parse(stored).d.terms;
    },
    unmount: () => act(() => renderer!.unmount()),
  };
  return s;
}

test('with no Search screen mounted, the 300 ms timer navigates to /search?q=…', (t) => {
  const s = setup(t);
  s.type('du');
  s.tick(200);
  s.type('dune');
  s.tick(299);
  assert.deepEqual(s.navigations(), []);
  s.tick(1);
  assert.deepEqual(s.navigations(), ['/search?q=dune']);
  s.type('dune part two');
  s.tick(300);
  assert.deepEqual(s.navigations(), ['/search?q=dune', '/search?q=dune%20part%20two']);
  assert.equal(s.kit.router.push.calls.length + s.kit.router.replace.calls.length, 0);
});

test('focusing the field does nothing, and clearing it away from Search never navigates', (t) => {
  const s = setup(t);
  act(() => s.input().props.onFocus());
  s.tick(1000);
  s.type('   ');
  s.tick(300);
  s.type('');
  s.tick(300);
  assert.deepEqual(s.navigations(), []);
});

test('with a Search screen registered, typing updates q through the registered commit', (t) => {
  const s = setup(t);
  const commit = spy();
  s.register(commit, {query: 'dune'});
  assert.equal(s.value(), 'dune');
  s.type('dune part');
  s.tick(299);
  assert.deepEqual(commit.calls, []);
  s.tick(1);
  assert.deepEqual(commit.calls, [['dune part']]);
  s.type('dune part t');
  s.register(commit, {query: 'dune part'});
  assert.equal(s.value(), 'dune part t');
  s.tick(300);
  assert.deepEqual(commit.calls, [['dune part'], ['dune part t']]);
  s.register(commit, {query: 'arrival'});
  assert.equal(s.value(), 'arrival');
  assert.deepEqual(s.navigations(), []);
});

test('Enter submits at once and records a recent search, on and off the Search screen', (t) => {
  const s = setup(t);
  s.type('heat');
  s.submit('heat');
  assert.deepEqual(s.navigations(), ['/search?q=heat']);
  s.tick(1000);
  assert.deepEqual(s.navigations(), ['/search?q=heat']);
  const commit = spy();
  s.register(commit, {query: 'heat'});
  s.type('Alien');
  s.submit('Alien');
  assert.deepEqual(commit.calls, [['Alien']]);
  assert.deepEqual(s.recent(), ['Alien', 'heat']);
});

test('Escape clears the field, and the cleared query reaches a registered Search screen', (t) => {
  const s = setup(t);
  const commit = spy();
  const unregister = s.register(commit, {query: 'dune'});
  s.escape();
  assert.equal(s.value(), '');
  s.tick(300);
  assert.deepEqual(commit.calls, [['']]);
  unregister();
  s.type('heat');
  s.escape();
  assert.equal(s.value(), '');
  s.tick(1000);
  assert.deepEqual(s.navigations(), []);
});

test('leaving Search keeps the text, and later typing navigates again', (t) => {
  const s = setup(t);
  const unregister = s.register(spy(), {query: 'dune'});
  unregister();
  assert.equal(s.value(), 'dune');
  s.type('dunes');
  s.tick(300);
  assert.deepEqual(s.navigations(), ['/search?q=dunes']);
});

test('on /search the field shows the URL query before the screen registers, and the registered query wins after that', (t) => {
  const s = setup(t, {pathname: '/search', params: {q: 'dune', type: 'movie', genres: '878', rating_min: '7'}});
  assert.equal(s.value(), 'dune');
  const commit = spy();
  s.register(commit, {query: 'dune'});
  assert.equal(s.value(), 'dune');
  s.type('dune part');
  s.tick(300);
  assert.deepEqual(commit.calls, [['dune part']]);
  s.register(commit, {query: 'dune part'});
  assert.equal(s.value(), 'dune part');
  s.go('/search', {q: 'dune part'});
  assert.equal(s.value(), 'dune part');
  s.register(commit, {query: 'arrival'});
  assert.equal(s.value(), 'arrival');
  assert.deepEqual(s.navigations(), []);

  const away = setup(t, {pathname: '/library', params: {q: 'dune'}});
  assert.equal(away.value(), '');
  away.go('/search', {q: 'heat'});
  assert.equal(away.value(), 'heat');
  away.go('/title/movie/603-the-matrix', {id: '603-the-matrix'});
  assert.equal(away.value(), 'heat');
  assert.deepEqual(away.navigations(), []);
});

test('focus returns to the header field when the Search screen it opened takes focus for main', (t) => {
  const s = setup(t);
  const input = s.inputNode();
  act(() => input!.focus());
  s.type('du');
  s.tick(300);
  assert.deepEqual(s.navigations(), ['/search?q=du']);
  input!.focused = false;
  assert.equal(input!.focus.calls.length, 1);
  s.register(spy(), {query: 'du'});
  assert.equal(input!.focus.calls.length, 2);
  assert.equal(input!.select.calls.length, 0);
  assert.equal(s.value(), 'du');

  const other = setup(t);
  other.type('heat');
  other.tick(300);
  other.register(spy(), {query: 'heat'});
  assert.equal(other.inputNode()!.focus.calls.length, 0);
});

test('slash focuses and selects the header field on expanded windows, unless typing, modified or in a dialog', (t) => {
  const s = setup(t, {width: 1280});
  assert.equal(s.document.listenerCount(), 1);
  const event = s.document.keydown({});
  assert.equal(event.preventDefault.calls.length, 1);
  assert.equal(s.inputNode()!.focus.calls.length, 1);
  assert.equal(s.inputNode()!.select.calls.length, 1);
  for (const init of [{target: {tagName: 'INPUT'}}, {target: {tagName: 'textarea'}}, {target: {isContentEditable: true}}, {ctrlKey: true}, {metaKey: true}, {altKey: true}, {defaultPrevented: true}, {key: '?'}]) {
    const ignored = s.document.keydown(init);
    assert.equal(ignored.preventDefault.calls.length, 0, JSON.stringify(init));
  }
  s.document.dialog = {};
  assert.equal(s.document.keydown({}).preventDefault.calls.length, 0);
  assert.equal(s.inputNode()!.focus.calls.length, 1);
  assert.deepEqual(s.navigations(), []);
  s.unmount();
  assert.equal(s.document.listenerCount(), 0);
});

test('slash on compact and medium windows opens Search and focuses its field', (t) => {
  const s = setup(t, {width: 390});
  s.document.keydown({});
  assert.deepEqual(s.navigations(), ['/search']);
  assert.equal(s.headerQuery.takeSearchFocusRequest(), true);
  const focus = spy();
  const medium = setup(t, {width: 700});
  medium.register(spy(), {query: '', focus});
  medium.document.keydown({});
  assert.equal(focus.calls.length, 1);
  assert.deepEqual(medium.navigations(), []);
});

test('ArrowDown from the field moves focus to the first visible result outside the filters, in the capture phase', (t) => {
  const s = setup(t);
  const wrappers = s.root.findAll((node) => node.type === 'View' && typeof node.props.onKeyDownCapture === 'function');
  assert.equal(wrappers.length, 1);
  const [wrapper] = wrappers;
  assert.equal(findByProp(wrapper, 'role', 'searchbox').length, 1);
  assert.equal(wrapper.props.onKeyDown, undefined);
  const chip = element({filters: true});
  const hidden = element({visible: false});
  const disabled = element({disabled: true});
  const first = element();
  s.document.regions = [region([chip, hidden, disabled, first])];
  for (const modified of [{shiftKey: true}, {altKey: true}, {ctrlKey: true}, {metaKey: true}, {nativeEvent: {key: 'ArrowDown', isComposing: true}}]) {
    const ignored = {key: 'ArrowDown', preventDefault: spy(), ...modified};
    wrapper.props.onKeyDownCapture(ignored);
    assert.equal(ignored.preventDefault.calls.length, 0, JSON.stringify(modified));
  }
  assert.equal(first.focus.calls.length, 0);
  const arrow = {key: 'ArrowDown', preventDefault: spy()};
  wrapper.props.onKeyDownCapture(arrow);
  assert.equal(first.focus.calls.length, 1);
  assert.equal(arrow.preventDefault.calls.length, 1);
  assert.equal(chip.focus.calls.length + hidden.focus.calls.length + disabled.focus.calls.length, 0);
  const other = {key: 'ArrowUp', preventDefault: spy()};
  wrapper.props.onKeyDownCapture(other);
  assert.equal(other.preventDefault.calls.length, 0);
  s.document.regions = [];
  const none = {nativeEvent: {key: 'ArrowDown'}, preventDefault: spy()};
  wrapper.props.onKeyDownCapture(none);
  assert.equal(none.preventDefault.calls.length, 0);
});
