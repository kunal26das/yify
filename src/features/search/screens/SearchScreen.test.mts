import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {ReactElement} from 'react';
import TestRenderer from 'react-test-renderer';
import type {ReactTestRenderer} from 'react-test-renderer';
import type {FetchStatus, InfiniteData, QueryKey} from '@tanstack/react-query';
import type {CatalogFilters, CatalogPage} from '@/core/domain/catalog';
import type {DiaryEntry} from '@/core/domain/library';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import type {UrlParams} from '@/core/navigation/urlState';
import {React, act, createKit, findByProp, hosts, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import SEARCH from '../../../server/fixtures/v2/search.json' with {type: 'json'};
import LISTS from '../../../server/fixtures/v2/lists.json' with {type: 'json'};

type ResultsData = InfiniteData<CatalogPage<unknown> & {v: 2}, number>;

interface QueryView {
  data: ResultsData | undefined;
  isError: boolean;
  isPlaceholderData: boolean;
  fetchStatus: FetchStatus;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  isRefetchError: boolean;
  fetchNextPage: Spy<undefined>;
  refetch: Spy<undefined>;
}

type KeyFilters = Record<string, string | number>;
type FocusEffect = () => (() => void) | undefined;

interface TabsState {
  index: number;
  routes: {state?: object}[];
}

interface FakeTabs {
  focused: boolean;
  state: TabsState;
  isFocused: () => boolean;
  getState: () => TabsState;
  addListener: (event: string, listener: () => void) => () => void;
  press: () => void;
}

interface TreeElement {
  getClientRects: () => unknown[];
  getAttribute: (name: string) => string | null;
  closest: (selector: string) => TreeElement | null;
  querySelectorAll: (selector: string) => TreeElement[];
  focus: () => void;
}

interface FakeNode {
  type: unknown;
  props: Record<string, unknown>;
  focus: Spy<undefined>;
  blur: Spy<undefined>;
  select: Spy<undefined>;
  isFocused: () => boolean;
}

type Hydration = ReturnType<typeof createHydration>;

interface SetupOptions {
  web?: boolean;
  width?: number;
  recent?: string[];
  params?: UrlParams;
  focused?: boolean;
  queries?: [QueryKey, QueryView][];
  browseDefaults?: CatalogFilters;
  hydration?: Hydration;
}

type Screen = ReturnType<typeof setup>;

const scope = globalThis as {document?: unknown};
const RECENT_KEY = 'v2.search.recent';
const MATRIX = SEARCH['page=1&limit=50&query_term=matrix&sort_by=date_added&order_by=desc'].results;
const BY_CODE = SEARCH['page=1&limit=50&query_term=tt10838180&sort_by=date_added&order_by=desc'].results;
const LATEST = LISTS['page=1&limit=50&sort_by=date_added&order_by=desc'].results;
const DEFAULT_FILTERS: CatalogFilters = {genre: null, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc'};
const FILTER_PARAMS = {genre: 'action', quality: '2160p', rating: '7', sort: 'like_count', order: 'asc'};
const FILTER_KEY = {genre: 'action', quality: '2160p', rating: 7, sort: 'like_count', order: 'asc'};

function view(data: ResultsData | undefined, extra: Partial<QueryView> = {}): QueryView {
  return {
    data,
    isError: false,
    isPlaceholderData: false,
    fetchStatus: 'idle',
    hasNextPage: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    isRefetchError: false,
    fetchNextPage: spy(),
    refetch: spy(),
    ...extra,
  };
}

const LOADING = view(undefined, {fetchStatus: 'fetching'});

function pages(results: unknown[], total = results.length): ResultsData {
  return {pages: [{v: 2, page: 1, totalPages: 1, totalResults: total, hasMore: false, results}], pageParams: [1]};
}

function searchKey(q: string, filters: KeyFilters = {}) {
  return ['v2', 'search', q, filters];
}

function discoverKey(filters: KeyFilters = {}) {
  return ['v2', 'discover', filters];
}

function createQueries() {
  let version = 0;
  const listeners = new Set<() => void>();
  const responses = new Map<string, QueryView>();
  const keys: QueryKey[] = [];
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const snapshot = () => version;
  function useFake(options: {queryKey: QueryKey}) {
    React.useSyncExternalStore(subscribe, snapshot);
    keys.push(options.queryKey);
    return responses.get(JSON.stringify(options.queryKey)) ?? LOADING;
  }
  return {
    keys,
    listKeys: () => keys.filter((key) => key[1] === 'search' || key[1] === 'discover').map((key) => JSON.stringify(key)),
    set(queryKey: QueryKey, response: QueryView) {
      responses.set(JSON.stringify(queryKey), response);
      version += 1;
      for (const listener of [...listeners]) listener();
    },
    module: {
      useInfiniteQuery: useFake,
      useQuery: useFake,
      infiniteQueryOptions: <Options,>(options: Options) => options,
      queryOptions: <Options,>(options: Options) => options,
      keepPreviousData: <Previous,>(previous: Previous) => previous,
    },
  };
}

function createRoute(initial: UrlParams) {
  let params = {...initial};
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => params,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    replace(next: UrlParams) {
      params = {...next};
      notify();
    },
    merge(update: UrlParams) {
      const next = {...params};
      for (const [key, value] of Object.entries(update)) {
        if (value === undefined) delete next[key];
        else next[key] = value;
      }
      params = next;
      notify();
    },
  };
}

function createFocus(focused: boolean) {
  const listeners = new Set<(next: boolean) => void>();
  const focus = {
    focused,
    set(next: boolean) {
      focus.focused = next;
      for (const listener of [...listeners]) listener(next);
    },
    useFocusEffect(effect: FocusEffect) {
      React.useEffect(() => {
        let cleanup = focus.focused ? effect() : undefined;
        const listener = (next: boolean) => {
          if (next) cleanup = effect();
          else {
            cleanup?.();
            cleanup = undefined;
          }
        };
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
          cleanup?.();
        };
      }, [effect]);
    },
  };
  return focus;
}

function createTabs() {
  const listeners = new Set<() => void>();
  const tabs: FakeTabs = {
    focused: true,
    state: {index: 1, routes: [{}, {state: {}}, {}, {}]},
    isFocused: () => tabs.focused,
    getState: () => tabs.state,
    addListener: (event, listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    press() {
      for (const listener of [...listeners]) listener();
    },
  };
  return tabs;
}

function createHydration() {
  let hydrated = false;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const useHydrated = () => React.useSyncExternalStore(subscribe, () => hydrated, () => false);
  return {
    module: {useHydrated, useWindowClass: () => (useHydrated() ? 'compact' : null)},
    finish() {
      hydrated = true;
      for (const listener of [...listeners]) listener();
    },
  };
}

const DATA_SELECTORS: Record<string, string | undefined> = {'[data-search-results]': 'searchResults', '[data-search-filters]': 'searchFilters', '[data-focusable]': 'focusable'};

function matchesData(node: TestInstance, selector: string): boolean {
  const name = DATA_SELECTORS[selector];
  return typeof node.type === 'string' && name !== undefined && node.props.dataSet !== undefined && name in node.props.dataSet;
}

function treeDocument(root: TestInstance, focused: TestInstance[]) {
  const element = (node: TestInstance): TreeElement => ({
    getClientRects: () => [{}],
    getAttribute: (name) => (node.props[name] === undefined || node.props[name] === false ? null : String(node.props[name])),
    closest: (selector) => {
      for (let current: TestInstance | null = node; current !== null; current = current.parent) {
        if (matchesData(current, selector)) return element(current);
      }
      return null;
    },
    querySelectorAll: (selector) => node.findAll((child) => child !== node && matchesData(child, selector)).map(element),
    focus: () => focused.push(node),
  });
  return {querySelectorAll: (selector: string) => root.findAll((node) => matchesData(node, selector)).map(element)};
}

function useDocument(t: TestContext, document: unknown) {
  const previous = scope.document;
  scope.document = document;
  t.after(() => {
    if (previous === undefined) delete scope.document;
    else scope.document = previous;
  });
}

function renderWithNodes(element: ReactElement): {root: TestInstance; nodes: FakeNode[]; unmount: () => void} {
  const nodes: FakeNode[] = [];
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = TestRenderer.create(element, {
      createNodeMock: (host: ReactElement<Record<string, unknown>>) => {
        const node: FakeNode = {type: host.type, props: host.props, focus: spy(), blur: spy(), select: spy(), isFocused: () => false};
        nodes.push(node);
        return node;
      },
    });
  });
  return {root: renderer!.root, nodes, unmount: () => act(() => renderer!.unmount())};
}

const timed = new WeakSet<TestContext>();

function setup(t: TestContext, options: SetupOptions = {}) {
  if (!timed.has(t)) {
    timed.add(t);
    t.mock.timers.enable({apis: ['setTimeout']});
  }
  const kit = createKit({web: options.web});
  if (options.width !== undefined) kit.rn.setWindowDimensions({width: options.width});
  if (options.recent) kit.kv.data.set(RECENT_KEY, JSON.stringify({v: 1, d: {terms: options.recent}}));
  const route = createRoute(options.params ?? {});
  const focus = createFocus(options.focused ?? true);
  const tabs = createTabs();
  const navigation = {setParams: spy((update: UrlParams) => route.merge(update)), getParent: () => tabs};
  const queries = createQueries();
  for (const [key, response] of options.queries ?? []) queries.set(key, response);
  const browseDefaults = options.browseDefaults ?? DEFAULT_FILTERS;
  const track = spy();
  const openMedia = spy();
  const showSnackbar = spy();
  const showUndo = spy();
  const headerQuery = kit.load<typeof import('@/features/search/headerQuery')>('src/features/search/headerQuery.ts');
  const extra = {
    'expo-router': {
      useRouter: () => kit.router,
      useCanGoBack: () => false,
      useSegments: () => ['(tabs)', '(search)', 'search'],
      useFocusEffect: focus.useFocusEffect,
      useIsFocused: () => focus.focused,
      useNavigation: () => navigation,
      useLocalSearchParams: () => React.useSyncExternalStore(route.subscribe, route.get),
      useScrollToTop: () => undefined,
      usePathname: () => '/search',
    },
    '@tanstack/react-query': queries.module,
    '@/core/platform/telemetry/events': {track, contentId: (type: string, id: number) => `${type}:${id}`},
    '@/core/ui/components/SnackbarHost': {showSnackbar, useUndoSnackbar: () => showUndo},
    '@/features/title/public/useOpenMedia': {useOpenMedia: () => openMedia},
    '@/features/settings/public/preferences': {getPreferences: () => ({browseDefaults})},
    '@/features/library/public/diary': {useDiary: <Selected,>(select: (entries: readonly DiaryEntry[]) => Selected) => select([])},
    '../headerQuery': headerQuery,
    ...(options.web ? {
      '../platform/ResultCountRegion': kit.load<typeof import('@/features/search/platform/ResultCountRegion.web')>('src/features/search/platform/ResultCountRegion.web.tsx'),
      '../platform/keyboard': kit.load<typeof import('@/features/search/platform/keyboard.web')>('src/features/search/platform/keyboard.web.ts'),
    } : {}),
    ...(options.hydration ? {'@/core/ui/layout/useWindowClass': options.hydration.module} : {}),
  };
  const {SearchScreen} = kit.load<typeof import('@/features/search/screens/SearchScreen')>('src/features/search/screens/SearchScreen.tsx', extra);
  const screen = renderWithNodes(React.createElement(SearchScreen));
  const s = {
    kit,
    route,
    focus,
    tabs,
    navigation,
    queries,
    track,
    openMedia,
    showSnackbar,
    showUndo,
    headerQuery,
    screen,
    get root() {
      return screen.root;
    },
    run: (fn: () => void) => act(fn),
    tick: (ms: number) => act(() => t.mock.timers.tick(ms)),
    writes: (): UrlParams[] => navigation.setParams.calls.map(([update]) => update),
    lastWrite: (): UrlParams | null => {
      const calls = navigation.setParams.calls;
      return calls.length === 0 ? null : calls[calls.length - 1][0];
    },
    field: () => findByProp(screen.root, 'role', 'searchbox')[0],
    fieldNode: () => screen.nodes.find((node) => node.type === 'TextInput' && node.props.role === 'searchbox'),
    type: (text: string): unknown => act(() => s.field().props.onChangeText(text)),
    submit: (text: string): unknown => act(() => s.field().props.onSubmitEditing({nativeEvent: {text}})),
    recent: (): string[] => {
      const stored = kit.kv.data.get(RECENT_KEY);
      return stored === undefined ? [] : JSON.parse(stored).d.terms;
    },
  };
  return s;
}

function filterBar(root: TestInstance): TestInstance | null {
  return root.findAll((node) => node.type === 'View' && node.props.dataSet !== undefined && 'searchFilters' in node.props.dataSet)[0] ?? null;
}

function chipNames(root: TestInstance): string[] {
  const bar = filterBar(root);
  if (bar === null) return [];
  return hosts(bar, 'Pressable').map((node) => node.props['aria-label'] ?? texts(node).join(''));
}

function pressable(root: TestInstance, name: string): TestInstance {
  const match = hosts(root, 'Pressable').filter((node) => node.props['aria-label'] === name || (node.props['aria-label'] === undefined && texts(node).join('') === name));
  assert.equal(match.length > 0, true, `no pressable named ${name}`);
  return match[0];
}

function tap(root: TestInstance, name: string): void {
  const node = pressable(root, name);
  act(() => node.props.onPress({}));
}

function openSheets(root: TestInstance): string[] {
  return hosts(root, 'Modal').filter((node) => node.props.visible).map((node) => texts(node)[0]);
}

function sheetOptions(root: TestInstance) {
  const [sheet] = hosts(root, 'Modal').filter((node) => node.props.visible);
  return findByProp(sheet, 'role', 'checkbox').map((node) => ({label: texts(node)[0], checked: node.props['aria-checked']}));
}

function rowNames(root: TestInstance): string[] {
  const [list] = hosts(root, 'FlatList');
  return list.props.data.map((item: Extract<MediaCardItem, {kind: 'title'}>) => item.title.title);
}

function choose(root: TestInstance, chip: string, option: string): void {
  tap(root, chip);
  const [sheet] = hosts(root, 'Modal').filter((node) => node.props.visible);
  const match = findByProp(sheet, 'role', 'checkbox').find((node) => texts(node)[0] === option);
  assert.ok(match, `no option ${option}`);
  act(() => match.props.onPress({}));
}

test('a plain visit browses the catalog with v1 defaults under five filter chips and recent searches', (t) => {
  const s = setup(t, {recent: ['Dune', 'heat'], queries: [[discoverKey(), view(pages(LATEST))]]});
  const shown = texts(s.root);
  assert.ok(shown.includes('Recent searches'));
  assert.ok(shown.includes('Clear all'));
  assert.ok(shown.includes('Dune') && shown.includes('heat'));
  assert.deepEqual(chipNames(s.root), ['Genre: any', 'Quality: any', 'Rating: any', 'Sort: default', 'Order: any']);
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(discoverKey())]);
  assert.deepEqual(rowNames(s.root), LATEST.map((title) => title.title));
  assert.equal(s.writes().length, 0);
});

test('below the expanded breakpoint Search shows a level-1 Search heading above the chips, browsing or searching', (t) => {
  for (const web of [false, true]) {
    for (const params of [{}, {q: 'matrix'}]) {
      const s = setup(t, {web, params, queries: [[discoverKey(), view(pages(LATEST))], [searchKey('matrix'), view(pages(MATRIX))]]});
      const narrow = hosts(s.root, 'View').filter((node) => node.props.dataSet?.narrowTitle === '');
      assert.equal(narrow.length, 1);
      const [heading] = hosts(narrow[0], 'Text');
      assert.equal(heading.props.role, 'heading');
      assert.equal(heading.props.children, 'Search');
      if (web) assert.equal(heading.props['aria-level'], 1);
      const [list] = hosts(s.root, 'FlatList');
      assert.ok(list.findAll((node) => node === narrow[0]).length === 1);
      assert.equal(texts(list)[0], 'Search');
      const wide = hosts(s.root, 'View').filter((node) => node.props.dataSet?.pageTitle === '');
      assert.equal(wide.length, web ? 1 : 0);
      s.screen.unmount();
    }
  }
});

test('/search?q=matrix searches movies with the same chips and tracks one movie search', (t) => {
  const s = setup(t, {params: {q: 'matrix'}, recent: ['heat'], queries: [[searchKey('matrix'), view(pages(MATRIX))]]});
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(searchKey('matrix'))]);
  assert.deepEqual(rowNames(s.root), ['Matrix: Generation', 'The Matrix Resurrections', 'The Living Matrix', 'A Glitch in the Matrix']);
  assert.deepEqual(chipNames(s.root), ['Genre: any', 'Quality: any', 'Rating: any', 'Sort: default', 'Order: any']);
  assert.equal(texts(s.root).includes('Recent searches'), false);
  assert.equal(s.field().props.value, 'matrix');
  assert.deepEqual(s.track.calls.map(([event]) => event), [{name: 'search', params: {query_length: 6, result_count: 4, scope: 'movie', has_filters: 0}}]);
});

test('an IMDb code searches the catalog by code', (t) => {
  const s = setup(t, {params: {q: 'tt10838180'}, queries: [[searchKey('tt10838180'), view(pages(BY_CODE))]]});
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(searchKey('tt10838180'))]);
  assert.deepEqual(rowNames(s.root), ['The Matrix Resurrections']);
});

test('a one-character query keeps browsing and searches nothing', (t) => {
  const s = setup(t, {params: {q: 'm'}, recent: ['Dune']});
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(discoverKey())]);
  assert.equal(texts(s.root).includes('Recent searches'), false);
});

test('URL filters become one catalog query, show on their chips, and two or more add Clear filters', (t) => {
  const s = setup(t, {params: FILTER_PARAMS});
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(discoverKey(FILTER_KEY))]);
  assert.deepEqual(chipNames(s.root), ['Genre: Action', 'Quality: 2160p', 'Rating: 7+', 'Sort: Likes', 'Order: Ascending', 'Clear filters']);
  tap(s.root, 'Clear filters');
  assert.deepEqual(s.lastWrite(), {q: undefined, genre: undefined, quality: undefined, rating: undefined, sort: undefined, order: undefined});
  const searching = setup(t, {params: {q: 'matrix', ...FILTER_PARAMS}});
  assert.deepEqual([...new Set(searching.queries.listKeys())], [JSON.stringify(searchKey('matrix', FILTER_KEY))]);
  const single = setup(t, {params: {genre: 'western'}});
  assert.deepEqual(chipNames(single.root), ['Genre: Western', 'Quality: any', 'Rating: any', 'Sort: default', 'Order: any']);
});

test('each filter sheet offers the v1 choices, writes its parameter and closes', (t) => {
  const s = setup(t);
  tap(s.root, 'Genre: any');
  assert.deepEqual(openSheets(s.root), ['Genre']);
  assert.deepEqual(sheetOptions(s.root).map((option) => option.label), ['All', 'Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Fantasy', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller', 'War', 'Western']);
  const [sheet] = hosts(s.root, 'Modal').filter((node) => node.props.visible);
  act(() => findByProp(sheet, 'role', 'checkbox').find((node) => texts(node)[0] === 'Action')!.props.onPress({}));
  assert.equal(s.lastWrite()!.genre, 'action');
  s.tick(1000);
  assert.deepEqual(openSheets(s.root), []);
  choose(s.root, 'Quality: any', '2160p');
  assert.equal(s.lastWrite()!.quality, '2160p');
  s.tick(1000);
  choose(s.root, 'Rating: any', '7+');
  assert.equal(s.lastWrite()!.rating, '7');
  s.tick(1000);
  tap(s.root, 'Sort: default');
  assert.deepEqual(openSheets(s.root), ['Sort by']);
  assert.deepEqual(sheetOptions(s.root).map((option) => option.label), ['Date added', 'Title', 'Year', 'Rating', 'Downloads', 'Likes', 'Seeds', 'Peers']);
  assert.equal(sheetOptions(s.root)[0].checked, true);
  act(() => findByProp(hosts(s.root, 'Modal').filter((node) => node.props.visible)[0], 'role', 'checkbox').find((node) => texts(node)[0] === 'Likes')!.props.onPress({}));
  assert.equal(s.lastWrite()!.sort, 'like_count');
  s.tick(1000);
  choose(s.root, 'Order: any', 'Ascending');
  assert.deepEqual(s.lastWrite(), {q: undefined, genre: 'action', quality: '2160p', rating: '7', sort: 'like_count', order: 'asc'});
  s.tick(1000);
  assert.deepEqual(openSheets(s.root), []);
  assert.deepEqual(chipNames(s.root), ['Genre: Action', 'Quality: 2160p', 'Rating: 7+', 'Sort: Likes', 'Order: Ascending', 'Clear filters']);
});

test('saved browse defaults apply to an unfiltered visit without writing the URL, never override filters in the URL, and stay cleared once cleared', (t) => {
  const defaults: CatalogFilters = {genre: null, quality: '1080p', minimumRating: 0, sort: 'seeds', order: 'desc'};
  const s = setup(t, {browseDefaults: defaults});
  assert.deepEqual(s.writes(), []);
  assert.deepEqual([...new Set(s.queries.listKeys())].at(-1), JSON.stringify(discoverKey({quality: '1080p', sort: 'seeds'})));
  assert.deepEqual(chipNames(s.root), ['Genre: any', 'Quality: 1080p', 'Rating: any', 'Sort: Seeds', 'Order: any', 'Clear filters']);
  s.run(() => s.route.replace({}));
  assert.deepEqual(s.writes(), []);
  assert.deepEqual([...new Set(s.queries.listKeys())].at(-1), JSON.stringify(discoverKey({quality: '1080p', sort: 'seeds'})));
  tap(s.root, 'Clear filters');
  assert.deepEqual(s.writes(), [{q: undefined, genre: undefined, quality: undefined, rating: undefined, sort: undefined, order: undefined}]);
  assert.deepEqual([...new Set(s.queries.listKeys())].at(-1), JSON.stringify(discoverKey()));
  assert.deepEqual(chipNames(s.root), ['Genre: any', 'Quality: any', 'Rating: any', 'Sort: default', 'Order: any']);
  const filtered = setup(t, {browseDefaults: defaults, params: {genre: 'comedy'}});
  assert.deepEqual(filtered.writes(), []);
  assert.deepEqual([...new Set(filtered.queries.listKeys())].at(-1), JSON.stringify(discoverKey({genre: 'comedy'})));
  const searching = setup(t, {browseDefaults: defaults, params: {q: 'heat'}});
  assert.deepEqual(searching.writes(), []);
  assert.deepEqual([...new Set(searching.queries.listKeys())].at(-1), JSON.stringify(searchKey('heat', {quality: '1080p', sort: 'seeds'})));
  choose(searching.root, 'Quality: 1080p', 'All');
  assert.deepEqual(searching.lastWrite(), {q: 'heat', genre: undefined, quality: undefined, rating: undefined, sort: 'seeds', order: undefined});
});

test('live search commits 300 ms after the last keystroke from the onChangeText timer, Enter commits at once', (t) => {
  const s = setup(t);
  s.type('d');
  s.tick(100);
  s.type('du');
  s.tick(100);
  s.type('dun');
  assert.equal(s.field().props.value, 'dun');
  s.tick(299);
  assert.equal(s.writes().length, 0);
  s.tick(1);
  assert.equal(s.writes().length, 1);
  assert.equal(s.lastWrite()!.q, 'dun');
  assert.equal(s.field().props.value, 'dun');
  s.type('dune');
  s.submit('dune');
  assert.equal(s.writes().length, 2);
  assert.equal(s.lastWrite()!.q, 'dune');
  s.tick(1000);
  assert.equal(s.writes().length, 2);
  assert.deepEqual(s.recent(), ['dune']);
});

test('keystrokes typed while a commit is in flight are kept when the URL echoes the older value', (t) => {
  const s = setup(t);
  const setParams = s.navigation.setParams;
  const held: UrlParams[] = [];
  s.navigation.setParams = spy((update: UrlParams) => held.push(update));
  s.type('dun');
  s.tick(300);
  s.type('dune');
  s.navigation.setParams = setParams;
  s.run(() => s.route.merge(held[0]));
  assert.equal(s.field().props.value, 'dune');
  s.tick(300);
  assert.equal(s.lastWrite()!.q, 'dune');
  s.run(() => s.route.replace({q: 'heat'}));
  assert.equal(s.field().props.value, 'heat');
});

test('result counts are announced once per settled query, never for placeholders or re-renders', (t) => {
  const announce = (s: Screen) => s.kit.rn.AccessibilityInfo.announceForAccessibility.calls.map(([text]) => text);
  const s = setup(t, {params: {q: 'matrix'}});
  assert.deepEqual(announce(s), []);
  const ready = view(pages(MATRIX));
  s.run(() => s.queries.set(searchKey('matrix'), ready));
  assert.deepEqual(announce(s), ['4 results']);
  s.run(() => s.queries.set(searchKey('matrix'), ready));
  s.run(() => s.route.replace({q: 'matrix'}));
  s.tick(5000);
  assert.deepEqual(announce(s), ['4 results']);
  s.run(() => s.queries.set(searchKey('tt10838180'), view(ready.data, {isPlaceholderData: true, fetchStatus: 'fetching'})));
  s.run(() => s.route.replace({q: 'tt10838180'}));
  assert.deepEqual(announce(s), ['4 results']);
  s.run(() => s.queries.set(searchKey('tt10838180'), view(pages(BY_CODE))));
  assert.deepEqual(announce(s), ['4 results', '1 result']);
  s.run(() => s.queries.set(searchKey('the'), view(pages(MATRIX, 1234))));
  s.run(() => s.route.replace({q: 'the'}));
  assert.deepEqual(announce(s), ['4 results', '1 result', '1,234 results']);
  s.run(() => s.route.replace({q: 'the', genre: 'action'}));
  s.run(() => s.queries.set(searchKey('the', {genre: 'action'}), view(pages(BY_CODE))));
  assert.deepEqual(announce(s), ['4 results', '1 result', '1,234 results', '1 result']);
  assert.deepEqual(s.track.calls.map(([event]) => event), [
    {name: 'search', params: {query_length: 6, result_count: 4, scope: 'movie', has_filters: 0}},
    {name: 'search', params: {query_length: 10, result_count: 1, scope: 'movie', has_filters: 0}},
    {name: 'search', params: {query_length: 3, result_count: 1234, scope: 'movie', has_filters: 0}},
    {name: 'search', params: {query_length: 3, result_count: 1, scope: 'movie', has_filters: 1}},
  ]);
});

test('on web the count goes to a polite live region that is empty while a query is pending', (t) => {
  const s = setup(t, {web: true, params: {q: 'matrix'}});
  const region = () => s.root.findAll((node) => node.type === 'View' && node.props['aria-live'] === 'polite' && node.props.dataSet !== undefined && 'srOnly' in node.props.dataSet).map((node) => texts(node).join(''));
  assert.deepEqual(region(), ['']);
  s.run(() => s.queries.set(searchKey('matrix'), view(pages(MATRIX))));
  assert.deepEqual(region(), ['4 results']);
  s.run(() => s.route.replace({q: 'matri'}));
  assert.deepEqual(region(), ['']);
  s.run(() => s.queries.set(searchKey('matri'), view(pages(BY_CODE))));
  assert.deepEqual(region(), ['1 result']);
  assert.equal(s.kit.rn.AccessibilityInfo.announceForAccessibility.calls.length, 0);
});

test('on web, ArrowDown from the screen field moves focus past the chips to the first result, in the capture phase', (t) => {
  const s = setup(t, {web: true, params: {q: 'matrix'}, queries: [[searchKey('matrix'), view(pages(MATRIX))]]});
  const wrappers = s.root.findAll((node) => node.type === 'View' && typeof node.props.onKeyDownCapture === 'function');
  assert.equal(wrappers.length, 1);
  const [wrapper] = wrappers;
  assert.equal(findByProp(wrapper, 'role', 'searchbox').length, 1);
  assert.equal(wrapper.props.onKeyDown, undefined);
  const focused: TestInstance[] = [];
  useDocument(t, treeDocument(s.root, focused));
  const arrow = {key: 'ArrowDown', preventDefault: spy()};
  act(() => wrapper.props.onKeyDownCapture(arrow));
  assert.equal(focused.length, 1);
  assert.match(focused[0].props['aria-label'], /^Matrix: Generation, 2024, Movie/);
  assert.equal(arrow.preventDefault.calls.length, 1);

  const android = setup(t, {params: {q: 'matrix'}});
  assert.equal(android.root.findAll((node) => typeof node.props.onKeyDownCapture === 'function' || (node.type === 'View' && typeof node.props.onKeyDown === 'function')).length, 0);
});

test('before hydration recent searches stay hidden and nothing is seeded; hydration shows them and applies the saved defaults', (t) => {
  const browsing = createHydration();
  const s = setup(t, {hydration: browsing, recent: ['Dune'], browseDefaults: {...DEFAULT_FILTERS, sort: 'year'}});
  assert.equal(texts(s.root).includes('Recent searches'), false);
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(discoverKey())]);
  s.run(() => browsing.finish());
  assert.ok(texts(s.root).includes('Recent searches'));
  assert.deepEqual([...new Set(s.queries.listKeys())].at(-1), JSON.stringify(discoverKey({sort: 'year'})));
  assert.deepEqual(s.writes(), []);
});

test('empty, error and offline states use the catalog copy', (t) => {
  const s = setup(t, {params: {q: 'zxqvbnmlkjhg'}, queries: [[searchKey('zxqvbnmlkjhg'), view(pages([]))]]});
  assert.ok(texts(s.root).includes('No results for “zxqvbnmlkjhg”'));
  assert.ok(texts(s.root).includes('Check the spelling or try fewer words.'));
  const failed = view(undefined, {isError: true});
  s.run(() => s.queries.set(searchKey('boom'), failed));
  s.run(() => s.route.replace({q: 'boom'}));
  assert.ok(texts(s.root).includes("Couldn't load results"));
  tap(s.root, 'Try again');
  assert.equal(failed.refetch.calls.length, 1);
  s.run(() => s.queries.set(searchKey('away'), view(undefined, {fetchStatus: 'paused'})));
  s.run(() => s.route.replace({q: 'away'}));
  assert.ok(texts(s.root).includes("You're offline"));
  assert.ok(texts(s.root).includes('Open Library'));
  s.run(() => s.queries.set(discoverKey({genre: 'western', rating: 9}), view(pages([]))));
  s.run(() => s.route.replace({genre: 'western', rating: '9'}));
  assert.ok(texts(s.root).includes('No movies match these filters'));
  const clear = hosts(s.root, 'Pressable').filter((node) => texts(node).join('') === 'Clear filters' && node.props['aria-label'] === undefined);
  act(() => clear.at(-1)!.props.onPress({}));
  assert.equal(s.lastWrite()!.genre, undefined);
  assert.equal(s.lastWrite()!.rating, undefined);
});

test('a failed refresh over saved results shows the short snackbar once', (t) => {
  const s = setup(t, {params: {q: 'matrix'}, queries: [[searchKey('matrix'), view(pages(MATRIX))]]});
  s.run(() => s.queries.set(searchKey('matrix'), view(pages(MATRIX), {isRefetchError: true})));
  assert.deepEqual(s.showSnackbar.calls, [[{message: "Couldn't refresh. Showing saved results.", duration: 'short', key: 'search-refresh'}]]);
  assert.equal(rowNames(s.root).length, 4);
});

test('recent searches: Enter and opening a result remember the term, Clear all can be undone', (t) => {
  const s = setup(t, {params: {q: 'matrix'}, recent: ['heat'], queries: [[searchKey('matrix'), view(pages(MATRIX))]]});
  tap(s.root, hosts(s.root, 'Pressable').find((node) => /^The Matrix Resurrections, 2021/.test(node.props['aria-label'] ?? ''))!.props['aria-label']);
  assert.equal(s.openMedia.calls.length, 1);
  assert.equal(s.openMedia.calls[0][0].title.key, 'movie:38698');
  assert.deepEqual(s.recent(), ['matrix', 'heat']);
  s.run(() => s.route.replace({}));
  tap(s.root, 'heat');
  assert.equal(s.lastWrite()!.q, 'heat');
  assert.deepEqual(s.recent(), ['heat', 'matrix']);
  s.run(() => s.route.replace({}));
  tap(s.root, 'Remove matrix');
  assert.deepEqual(s.recent(), ['heat']);
  tap(s.root, 'Clear all');
  assert.deepEqual(s.recent(), []);
  assert.equal(texts(s.root).includes('Recent searches'), false);
  assert.equal(s.showUndo.calls.length, 1);
  assert.equal(s.showUndo.calls[0][0], 'Search history cleared');
  act(() => s.showUndo.calls[0][1]());
  assert.deepEqual(s.recent(), ['heat']);
  assert.ok(texts(s.root).includes('Recent searches'));
});

test('choosing a recent search cancels the pending live commit, so the URL and the field keep the chosen term', (t) => {
  const s = setup(t, {recent: ['heat']});
  s.type('h');
  s.tick(100);
  tap(s.root, 'heat');
  assert.deepEqual(s.writes().map((update) => update.q), ['heat']);
  assert.equal(s.field().props.value, 'heat');
  s.tick(300);
  assert.deepEqual(s.writes().map((update) => update.q), ['heat']);
  assert.equal(s.route.get().q, 'heat');
  assert.equal(s.field().props.value, 'heat');
  assert.deepEqual(s.recent(), ['heat']);
});

test('the screen registers its commit for the header while focused and unregisters on blur', (t) => {
  const s = setup(t, {params: {q: 'dune'}});
  assert.equal(s.headerQuery.isSearchScreenActive(), true);
  act(() => assert.equal(s.headerQuery.commitHeaderQuery('arrival'), true));
  assert.equal(s.lastWrite()!.q, 'arrival');
  assert.equal(s.field().props.value, 'arrival');
  s.run(() => s.focus.set(false));
  assert.equal(s.headerQuery.isSearchScreenActive(), false);
  assert.equal(s.headerQuery.commitHeaderQuery('heat'), false);
  s.run(() => s.focus.set(true));
  assert.equal(s.headerQuery.isSearchScreenActive(), true);
  s.screen.unmount();
  assert.equal(s.headerQuery.isSearchScreenActive(), false);
});

test('AppState background and foreground, and outside URL changes, never navigate or write the URL', (t) => {
  const s = setup(t, {params: {q: 'matrix', genre: 'action'}, queries: [[searchKey('matrix', {genre: 'action'}), view(pages(MATRIX))]]});
  s.run(() => s.kit.rn.setAppState('background'));
  s.tick(1000);
  s.run(() => s.kit.rn.setAppState('active'));
  s.tick(1000);
  s.run(() => s.queries.set(searchKey('matrix', {genre: 'action'}), view(pages(MATRIX))));
  s.run(() => s.route.replace({genre: 'drama', sort: 'year'}));
  s.run(() => s.focus.set(false));
  s.run(() => s.kit.rn.setAppState('background'));
  s.run(() => s.kit.rn.setAppState('active'));
  s.run(() => s.focus.set(true));
  s.tick(5000);
  assert.equal(s.navigation.setParams.calls.length, 0);
  assert.equal(s.kit.router.navigate.calls.length, 0);
  assert.equal(s.kit.router.push.calls.length, 0);
  assert.equal(s.kit.router.replace.calls.length, 0);
  assert.equal(s.kit.router.back.calls.length, 0);
});

test('the field is focused on a tab press into Search on compact and medium, never on a cold load or back navigation', (t) => {
  const cold = setup(t, {});
  assert.equal(cold.fieldNode()!.focus.calls.length, 0);

  const s = setup(t, {focused: false});
  s.tabs.focused = false;
  s.tabs.state = {index: 0, routes: [{state: {}}, {}, {}, {}]};
  s.run(() => s.tabs.press());
  s.run(() => s.focus.set(true));
  assert.equal(s.fieldNode()!.focus.calls.length, 1);
  s.run(() => s.focus.set(false));
  s.run(() => s.focus.set(true));
  assert.equal(s.fieldNode()!.focus.calls.length, 1);

  const firstEntry = setup(t, {focused: false});
  firstEntry.tabs.state = {index: 1, routes: [{state: {}}, {}, {}, {}]};
  firstEntry.run(() => firstEntry.focus.set(true));
  assert.equal(firstEntry.fieldNode()!.focus.calls.length, 1);

  const expanded = setup(t, {focused: false, width: 1280});
  expanded.tabs.focused = false;
  expanded.run(() => expanded.tabs.press());
  expanded.run(() => expanded.focus.set(true));
  assert.equal(expanded.fieldNode()!.focus.calls.length, 0);

  const requested = setup(t, {focused: false, width: 700});
  requested.headerQuery.requestSearchFocus();
  requested.run(() => requested.focus.set(true));
  assert.equal(requested.fieldNode()!.focus.calls.length, 1);
});
