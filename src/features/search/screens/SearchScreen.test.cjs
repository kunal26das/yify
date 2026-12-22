const assert = require('node:assert/strict');
const {test} = require('node:test');
const TestRenderer = require('react-test-renderer');
const {React, act, createKit, findByProp, hosts, spy, texts} = require('../../../core/ui/testing/kit.cjs');
const SEARCH = require('../../../server/fixtures/v2/search.json');
const DISCOVER = require('../../../server/fixtures/v2/discover.movie.json');
const GENRES = require('../../../server/fixtures/v2/genres.json');
const HOME = require('../../../server/fixtures/v2/home.US.json');

const RECENT_KEY = 'v2.search.recent';
const HOME_KEY = ['v2', 'home', 'US'];
const GENRES_KEY = ['v2', 'genres'];

function view(data, extra = {}) {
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

function pages(results, total = results.length) {
  return {pages: [{v: 2, page: 1, totalPages: 1, totalResults: total, results}], pageParams: [1]};
}

function matching(q, type = 'all') {
  const needle = q.toLowerCase();
  return SEARCH.results.filter((result) => {
    const kind = type === 'all' || (result.kind === 'person' ? type === 'person' : result.title.type === type);
    const name = result.kind === 'person' ? result.person.name : result.title.title;
    return kind && name.toLowerCase().includes(needle);
  });
}

function searchKey(q, type = 'all') {
  return ['v2', 'search', type, q];
}

function countText(count) {
  return count === 1 ? '1 result' : `${count} results`;
}

const ListFlat = React.forwardRef(function FlatList(props, ref) {
  const {data = [], renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent} = props;
  const part = (component) => (component == null ? null : React.isValidElement(component) ? component : React.createElement(component));
  const items = data.map((item, index) => React.createElement(React.Fragment, {key: keyExtractor ? keyExtractor(item, index) : String(index)}, renderItem({item, index, separators: {}})));
  return React.createElement('FlatList', {...props, ref}, part(ListHeaderComponent), data.length === 0 ? part(ListEmptyComponent) : items, part(ListFooterComponent));
});

function createServices(initial) {
  let current = initial;
  const listeners = new Set();
  return {
    get: () => current,
    set(next) {
      current = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function createQueries() {
  let version = 0;
  const listeners = new Set();
  const responses = new Map();
  const keys = [];
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const snapshot = () => version;
  function useFake(options) {
    React.useSyncExternalStore(subscribe, snapshot);
    keys.push(options.queryKey);
    return responses.get(JSON.stringify(options.queryKey)) ?? LOADING;
  }
  return {
    keys,
    listKeys: () => keys.filter((key) => key[1] === 'search' || key[1] === 'discover').map((key) => JSON.stringify(key)),
    set(queryKey, response) {
      responses.set(JSON.stringify(queryKey), response);
      version += 1;
      for (const listener of [...listeners]) listener();
    },
    module: {
      useInfiniteQuery: useFake,
      useQuery: useFake,
      infiniteQueryOptions: (options) => options,
      queryOptions: (options) => options,
      keepPreviousData: (previous) => previous,
    },
  };
}

function createRoute(initial) {
  let params = {...initial};
  const listeners = new Set();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => params,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    replace(next) {
      params = {...next};
      notify();
    },
    merge(update) {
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

function createFocus(focused) {
  const listeners = new Set();
  const focus = {
    focused,
    set(next) {
      focus.focused = next;
      for (const listener of [...listeners]) listener(next);
    },
    useFocusEffect(effect) {
      React.useEffect(() => {
        let cleanup = focus.focused ? effect() : undefined;
        const listener = (next) => {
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
  const listeners = new Set();
  const tabs = {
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
  const listeners = new Set();
  const subscribe = (listener) => {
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

const DATA_SELECTORS = {'[data-search-results]': 'searchResults', '[data-search-filters]': 'searchFilters', '[data-focusable]': 'focusable'};

function matchesData(node, selector) {
  const name = DATA_SELECTORS[selector];
  return typeof node.type === 'string' && name !== undefined && node.props.dataSet !== undefined && name in node.props.dataSet;
}

function treeDocument(root, focused) {
  const element = (node) => ({
    getClientRects: () => [{}],
    getAttribute: (name) => (node.props[name] === undefined || node.props[name] === false ? null : String(node.props[name])),
    closest: (selector) => {
      for (let current = node; current !== null; current = current.parent) {
        if (matchesData(current, selector)) return element(current);
      }
      return null;
    },
    querySelectorAll: (selector) => node.findAll((child) => child !== node && matchesData(child, selector)).map(element),
    focus: () => focused.push(node),
  });
  return {querySelectorAll: (selector) => root.findAll((node) => matchesData(node, selector)).map(element)};
}

function useDocument(t, document) {
  const previous = globalThis.document;
  globalThis.document = document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
}

function renderWithNodes(element) {
  const nodes = [];
  let renderer;
  act(() => {
    renderer = TestRenderer.create(element, {
      createNodeMock: (host) => {
        const node = {type: host.type, props: host.props, focus: spy(), blur: spy(), select: spy(), isFocused: () => false};
        nodes.push(node);
        return node;
      },
    });
  });
  return {root: renderer.root, nodes, unmount: () => act(() => renderer.unmount())};
}

const timed = new WeakSet();

function setup(t, options = {}) {
  if (!timed.has(t)) {
    timed.add(t);
    t.mock.timers.enable({apis: ['setTimeout']});
  }
  const kit = createKit({web: options.web});
  kit.rn.FlatList = ListFlat;
  if (options.width !== undefined) kit.rn.setWindowDimensions({width: options.width});
  if (options.recent) kit.kv.data.set(RECENT_KEY, JSON.stringify({v: 1, d: {terms: options.recent}}));
  const route = createRoute(options.params ?? {});
  const focus = createFocus(options.focused ?? true);
  const tabs = createTabs();
  const navigation = {setParams: spy((update) => route.merge(update)), getParent: () => tabs};
  const queries = createQueries();
  queries.set(HOME_KEY, view(HOME));
  queries.set(GENRES_KEY, view(GENRES.genres));
  for (const [key, response] of options.queries ?? []) queries.set(key, response);
  const services = createServices(options.services ?? []);
  const track = spy();
  const openMedia = spy();
  const showSnackbar = spy();
  const showUndo = spy();
  const headerQuery = kit.load('src/features/search/headerQuery.ts');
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
    '@/core/platform/telemetry/events': {track, contentId: (type, id) => `${type}:${id}`},
    '@/core/ui/components/SnackbarHost': {showSnackbar, useUndoSnackbar: () => showUndo},
    '@/features/title/public/useOpenMedia': {useOpenMedia: () => openMedia},
    '@/features/settings/public/region': {useEffectiveRegion: () => 'US'},
    '@/features/settings/public/streaming': {useMyServices: () => React.useSyncExternalStore(services.subscribe, services.get)},
    '@/features/settings/public/ServicesPickerSheet': {ServicesPickerSheet: (props) => React.createElement('ServicesPickerSheet', props)},
    '@/features/library/public/diary': {useDiary: (select) => select([])},
    '../headerQuery': headerQuery,
    ...(options.web ? {
      '../platform/ResultCountRegion': kit.load('src/features/search/platform/ResultCountRegion.web.tsx'),
      '../platform/keyboard': kit.load('src/features/search/platform/keyboard.web.ts'),
    } : {}),
    ...(options.hydration ? {'@/core/ui/layout/useWindowClass': options.hydration.module} : {}),
  };
  const {SearchScreen} = kit.load('src/features/search/screens/SearchScreen.tsx', extra);
  const screen = renderWithNodes(React.createElement(SearchScreen));
  const s = {
    kit,
    route,
    focus,
    tabs,
    navigation,
    queries,
    services,
    track,
    openMedia,
    showSnackbar,
    showUndo,
    headerQuery,
    screen,
    get root() {
      return screen.root;
    },
    run: (fn) => act(fn),
    tick: (ms) => act(() => t.mock.timers.tick(ms)),
    writes: () => navigation.setParams.calls.map(([update]) => update),
    lastWrite: () => {
      const calls = navigation.setParams.calls;
      return calls.length === 0 ? null : calls[calls.length - 1][0];
    },
    field: () => findByProp(screen.root, 'role', 'searchbox')[0],
    fieldNode: () => screen.nodes.find((node) => node.type === 'TextInput' && node.props.role === 'searchbox'),
    type: (text) => act(() => s.field().props.onChangeText(text)),
    submit: (text) => act(() => s.field().props.onSubmitEditing({nativeEvent: {text}})),
    recent: () => {
      const stored = kit.kv.data.get(RECENT_KEY);
      return stored === undefined ? [] : JSON.parse(stored).d.terms;
    },
  };
  return s;
}

function filterBar(root) {
  return root.findAll((node) => node.type === 'View' && node.props.dataSet !== undefined && 'searchFilters' in node.props.dataSet)[0] ?? null;
}

function chipNames(root) {
  const bar = filterBar(root);
  if (bar === null) return [];
  return hosts(bar, 'Pressable').map((node) => node.props['aria-label'] ?? texts(node).join(''));
}

function pressable(root, name) {
  const match = hosts(root, 'Pressable').filter((node) => node.props['aria-label'] === name || (node.props['aria-label'] === undefined && texts(node).join('') === name));
  assert.equal(match.length > 0, true, `no pressable named ${name}`);
  return match[0];
}

function tap(root, name) {
  const node = pressable(root, name);
  act(() => node.props.onPress({}));
}

function openSheets(root) {
  return hosts(root, 'Modal').filter((node) => node.props.visible).map((node) => texts(node)[0]);
}

function sheetOptions(root) {
  const [sheet] = hosts(root, 'Modal').filter((node) => node.props.visible);
  return findByProp(sheet, 'role', 'checkbox').map((node) => ({label: texts(node)[0], checked: node.props['aria-checked']}));
}

function appBarActions(root) {
  const [bar] = root.findAll((node) => node.type === 'View' && node.props.dataSet !== undefined && 'topAppBar' in node.props.dataSet);
  return hosts(bar, 'Pressable').map((node) => node.props['aria-label']).filter((label) => label !== undefined && label !== 'Clear search');
}

function rowNames(root) {
  const [list] = hosts(root, 'FlatList');
  return list.props.data.map((result) => (result.kind === 'title' ? result.title.title : result.person.name));
}

test('start mode shows recent searches and trending this week, with no chips and no list query', (t) => {
  const s = setup(t, {recent: ['Dune', 'heat']});
  const shown = texts(s.root);
  assert.ok(shown.includes('Recent searches'));
  assert.ok(shown.includes('Clear all'));
  assert.ok(shown.includes('Dune') && shown.includes('heat'));
  assert.ok(shown.includes('Trending this week'));
  const trending = HOME.rails.find((rail) => rail.id === 'trending').items.slice(0, 10);
  for (const title of trending) assert.ok(shown.includes(title.title), title.title);
  assert.equal(filterBar(s.root), null);
  assert.deepEqual(appBarActions(s.root), []);
  assert.deepEqual(s.queries.listKeys(), []);
  assert.equal(s.writes().length, 0);
});

test('/search?q=dune shows the unfiltered search results and offers only Type', (t) => {
  const dune = matching('dune');
  const s = setup(t, {params: {q: 'dune'}, queries: [[searchKey('dune'), view(pages(dune))]]});
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(searchKey('dune'))]);
  assert.deepEqual(rowNames(s.root), ['Dune', 'Dune: Part Two']);
  assert.deepEqual(chipNames(s.root), ['Type: any']);
  assert.deepEqual(appBarActions(s.root), []);
  assert.equal(s.field().props.value, 'dune');
});

test('with a query, dormant filters in the URL are ignored and only Type is offered', (t) => {
  const s = setup(t, {
    params: {q: 'dune', type: 'movie', genres: '878', rating_min: '7', sort: 'rating'},
    queries: [[searchKey('dune', 'movie'), view(pages(matching('dune', 'movie')))]],
  });
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(searchKey('dune', 'movie'))]);
  assert.deepEqual(chipNames(s.root), ['Type: Movies']);
  assert.deepEqual(appBarActions(s.root), []);
  assert.equal(hosts(s.root, 'FlatList').length, 1);
});

test('a one-character query keeps the start content under the Type chip and requests nothing', (t) => {
  const s = setup(t, {params: {q: 'd'}, recent: ['Dune']});
  assert.deepEqual(chipNames(s.root), ['Type: any']);
  assert.ok(texts(s.root).includes('Trending this week'));
  assert.ok(texts(s.root).includes('Recent searches'));
  assert.deepEqual(s.queries.listKeys(), []);
});

test('browse mode offers Type, Genre, Year, Rating and On my services, with Sort in the app bar on compact', (t) => {
  const s = setup(t, {params: {type: 'movie'}, queries: [[['v2', 'discover', {type: 'movie'}], view(pages(DISCOVER.results))]]});
  assert.deepEqual(chipNames(s.root), ['Type: Movies', 'Genre: any', 'Year: any', 'Rating: any', 'On my services']);
  assert.deepEqual(appBarActions(s.root), ['Sort results, currently Most popular']);
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(['v2', 'discover', {type: 'movie'}])]);
});

test('on expanded windows Sort is a chip after the filters and the app bar has no sort action', (t) => {
  const s = setup(t, {width: 1280, params: {type: 'tv', sort: 'rating', genres: '18'}});
  assert.deepEqual(chipNames(s.root), ['Type: TV shows', 'Genre: Drama', 'Year: any', 'Rating: any', 'On my services', 'Sort results, currently Highest rated']);
  assert.deepEqual(appBarActions(s.root), []);
  assert.deepEqual([...new Set(s.queries.listKeys())], [JSON.stringify(['v2', 'discover', {type: 'tv', genres: [18], sort: 'rating'}])]);
});

test('active filters show as selected chips and two or more add Clear filters', (t) => {
  const s = setup(t, {params: {type: 'movie', genres: '878'}});
  assert.deepEqual(chipNames(s.root), ['Type: Movies', 'Genre: Science Fiction', 'Year: any', 'Rating: any', 'On my services']);
  s.run(() => s.route.replace({type: 'movie', genres: '878', rating_min: '7'}));
  assert.deepEqual(chipNames(s.root), ['Type: Movies', 'Genre: Science Fiction', 'Year: any', 'Rating: 7+', 'On my services', 'Clear filters']);
  tap(s.root, 'Clear filters');
  assert.deepEqual(s.lastWrite(), {
    q: undefined, type: 'movie', genres: undefined, providers: undefined, monetization: undefined, sort: undefined,
    year_from: undefined, year_to: undefined, rating_min: undefined, lang: undefined,
  });
  assert.deepEqual(chipNames(s.root), ['Type: Movies', 'Genre: any', 'Year: any', 'Rating: any', 'On my services']);
});

test('switching Type to People clears the other filters with a short snackbar', (t) => {
  const s = setup(t, {params: {type: 'movie', genres: '878', year_from: '1990', year_to: '1999', sort: 'rating'}});
  tap(s.root, 'Type: Movies');
  assert.deepEqual(openSheets(s.root), ['Type']);
  assert.deepEqual(sheetOptions(s.root), [
    {label: 'All', checked: false}, {label: 'Movies', checked: true}, {label: 'TV shows', checked: false}, {label: 'People', checked: false},
  ]);
  tap(s.root, 'People');
  assert.deepEqual(s.lastWrite(), {
    q: undefined, type: 'person', genres: undefined, providers: undefined, monetization: undefined, sort: undefined,
    year_from: undefined, year_to: undefined, rating_min: undefined, lang: undefined,
  });
  assert.deepEqual(s.showSnackbar.calls, [[{message: 'Filters cleared for people search', duration: 'short'}]]);
  s.tick(1000);
  assert.deepEqual(openSheets(s.root), []);
  assert.deepEqual(chipNames(s.root), ['Type: People']);
  s.run(() => s.route.replace({type: 'movie'}));
  tap(s.root, 'Type: Movies');
  tap(s.root, 'People');
  assert.equal(s.showSnackbar.calls.length, 1);
});

test('the Type sheet writes only the type: it keeps the query and supported genres, and All keeps browsing with the filters', (t) => {
  const s = setup(t, {params: {q: 'dune'}});
  tap(s.root, 'Type: any');
  tap(s.root, 'TV shows');
  assert.equal(s.lastWrite().q, 'dune');
  assert.equal(s.lastWrite().type, 'tv');
  s.run(() => s.route.replace({type: 'movie', genres: '878'}));
  tap(s.root, 'Type: Movies');
  tap(s.root, 'TV shows');
  assert.equal(s.lastWrite().type, 'tv');
  assert.equal(s.lastWrite().genres, undefined);
  s.run(() => s.route.replace({type: 'movie', genres: '16'}));
  tap(s.root, 'Type: Movies');
  tap(s.root, 'TV shows');
  assert.equal(s.lastWrite().genres, '16');
  tap(s.root, 'Type: TV shows');
  tap(s.root, 'All');
  assert.deepEqual(s.route.get(), {genres: '16'});
  assert.deepEqual(chipNames(s.root), ['Type: Movies', 'Genre: Animation', 'Year: any', 'Rating: any', 'On my services']);
  s.run(() => s.route.replace({type: 'tv', sort: 'rating'}));
  tap(s.root, 'Type: TV shows');
  tap(s.root, 'All');
  assert.deepEqual(s.route.get(), {sort: 'rating'});
  assert.equal(filterBar(s.root), null);
  assert.ok(texts(s.root).includes('Trending this week'));
  assert.equal(s.showSnackbar.calls.length, 0);
});

test('the Genre, Year, Rating and Sort sheets write their params and close', (t) => {
  const s = setup(t, {params: {type: 'movie'}});
  tap(s.root, 'Genre: any');
  assert.deepEqual(openSheets(s.root), ['Genre']);
  const genres = sheetOptions(s.root).map((option) => option.label);
  assert.equal(genres[0], 'Any genre');
  assert.ok(genres.includes('Science Fiction'));
  assert.equal(genres.includes('Action & Adventure'), false);
  tap(s.root, 'Science Fiction');
  assert.equal(s.lastWrite().genres, '878');
  s.tick(1000);
  assert.deepEqual(openSheets(s.root), []);

  tap(s.root, 'Year: any');
  assert.deepEqual(sheetOptions(s.root).map((option) => option.label), ['Any year', '2020s', '2010s', '2000s', '1990s', '1980s', 'Before 1980', 'Custom range…']);
  tap(s.root, '1990s');
  assert.deepEqual([s.lastWrite().year_from, s.lastWrite().year_to], ['1990', '1999']);
  tap(s.root, 'Year: 1990s');
  tap(s.root, 'Before 1980');
  assert.deepEqual([s.lastWrite().year_from, s.lastWrite().year_to], [undefined, '1979']);
  tap(s.root, 'Year: Before 1980');
  tap(s.root, 'Custom range…');
  const [from, to] = hosts(s.root, 'TextInput').filter((node) => node.props.role !== 'searchbox');
  act(() => from.props.onChangeText('2015'));
  act(() => to.props.onChangeText('20x10'));
  tap(s.root, 'Apply');
  assert.deepEqual([s.lastWrite().year_from, s.lastWrite().year_to], ['2010', '2015']);
  assert.equal(chipNames(s.root)[2], 'Year: 2010–2015');
  s.tick(1000);

  tap(s.root, 'Rating: any');
  assert.deepEqual(sheetOptions(s.root).map((option) => option.label), ['Any rating', '5+', '6+', '7+', '8+']);
  tap(s.root, '7+');
  assert.equal(s.lastWrite().rating_min, '7');

  s.tick(1000);
  tap(s.root, 'Sort results, currently Most popular');
  assert.deepEqual(openSheets(s.root), ['Sort by']);
  assert.deepEqual(sheetOptions(s.root).map((option) => option.label), ['Most popular', 'Highest rated', 'Newest first', 'Title A–Z']);
  tap(s.root, 'Highest rated');
  assert.equal(s.lastWrite().sort, 'rating');
  assert.deepEqual(appBarActions(s.root), ['Sort results, currently Highest rated']);
  assert.deepEqual(s.route.get(), {type: 'movie', genres: '878', year_from: '2010', year_to: '2015', rating_min: '7', sort: 'rating'});
});

test('On my services applies the services for the region, or opens the picker when none are chosen', (t) => {
  const s = setup(t, {params: {type: 'movie'}});
  tap(s.root, 'On my services');
  assert.equal(s.writes().length, 0);
  const [picker] = hosts(s.root, 'ServicesPickerSheet');
  assert.equal(picker.props.open, true);
  assert.equal(picker.props.region, 'US');
  s.run(() => s.services.set([8, 337]));
  act(() => hosts(s.root, 'ServicesPickerSheet')[0].props.onClose());
  assert.deepEqual([s.lastWrite().providers, s.lastWrite().monetization], ['8,337', 'stream,free,ads']);
  assert.equal(hosts(s.root, 'ServicesPickerSheet')[0].props.open, false);
  const [chip] = findByProp(filterBar(s.root), 'aria-label', 'On my services');
  assert.equal(chip.props['aria-checked'], true);
  assert.ok(s.queries.listKeys().includes(JSON.stringify(['v2', 'discover', {type: 'movie', providers: [8, 337], monetization: ['ads', 'free', 'stream'], region: 'US'}])));
  tap(s.root, 'On my services');
  assert.deepEqual([s.lastWrite().providers, s.lastWrite().monetization], [undefined, undefined]);
  tap(s.root, 'On my services');
  assert.deepEqual([s.lastWrite().providers, s.lastWrite().monetization], ['8,337', 'stream,free,ads']);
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
  assert.equal(s.lastWrite().q, 'dun');
  assert.equal(s.field().props.value, 'dun');
  s.type('dune');
  s.submit('dune');
  assert.equal(s.writes().length, 2);
  assert.equal(s.lastWrite().q, 'dune');
  s.tick(1000);
  assert.equal(s.writes().length, 2);
  assert.deepEqual(s.recent(), ['dune']);
});

test('keystrokes typed while a commit is in flight are kept when the URL echoes the older value', (t) => {
  const s = setup(t);
  const setParams = s.navigation.setParams;
  const held = [];
  s.navigation.setParams = spy((update) => held.push(update));
  s.type('dun');
  s.tick(300);
  s.type('dune');
  s.navigation.setParams = setParams;
  s.run(() => s.route.merge(held[0]));
  assert.equal(s.field().props.value, 'dune');
  s.tick(300);
  assert.equal(s.lastWrite().q, 'dune');
  s.run(() => s.route.replace({q: 'heat'}));
  assert.equal(s.field().props.value, 'heat');
});

test('result counts are announced once per settled query, never for placeholders or re-renders', (t) => {
  const announce = (s) => s.kit.rn.AccessibilityInfo.announceForAccessibility.calls.map(([text]) => text);
  const s = setup(t, {params: {q: 'dune'}});
  assert.deepEqual(announce(s), []);
  const ready = view(pages(matching('dune')));
  s.run(() => s.queries.set(searchKey('dune'), ready));
  assert.deepEqual(announce(s), ['2 results']);
  s.run(() => s.queries.set(searchKey('dune'), ready));
  s.run(() => s.route.replace({q: 'dune'}));
  s.tick(5000);
  assert.deepEqual(announce(s), ['2 results']);
  s.run(() => s.queries.set(searchKey('dune'), view(pages(matching('dune')), {isRefetchError: false})));
  assert.deepEqual(announce(s), ['2 results']);
  s.run(() => s.queries.set(searchKey('keanu'), view(ready.data, {isPlaceholderData: true, fetchStatus: 'fetching'})));
  s.run(() => s.route.replace({q: 'keanu'}));
  assert.deepEqual(announce(s), ['2 results']);
  s.run(() => s.queries.set(searchKey('keanu'), view(pages(matching('keanu')))));
  assert.deepEqual(announce(s), ['2 results', '1 result']);
  s.run(() => s.queries.set(searchKey('the'), view(pages(matching('the'), 1234))));
  s.run(() => s.route.replace({q: 'the'}));
  assert.deepEqual(announce(s), ['2 results', '1 result', '1,234 results']);
  s.run(() => s.route.replace({q: 'the', type: 'movie'}));
  s.run(() => s.queries.set(searchKey('the', 'movie'), view(pages(matching('the', 'movie')))));
  const movies = matching('the', 'movie').length;
  assert.deepEqual(announce(s), ['2 results', '1 result', '1,234 results', countText(movies)]);
  assert.deepEqual(s.track.calls.map(([event]) => event), [
    {name: 'search', params: {query_length: 4, result_count: 2, scope: 'all', has_filters: 0}},
    {name: 'search', params: {query_length: 5, result_count: 1, scope: 'all', has_filters: 0}},
    {name: 'search', params: {query_length: 3, result_count: 1234, scope: 'all', has_filters: 0}},
    {name: 'search', params: {query_length: 3, result_count: movies, scope: 'movie', has_filters: 1}},
  ]);
});

test('on web the count goes to a polite live region that is empty while a query is pending', (t) => {
  const s = setup(t, {web: true, params: {q: 'dune'}});
  const region = () => s.root.findAll((node) => node.type === 'View' && node.props['aria-live'] === 'polite' && node.props.dataSet !== undefined && 'srOnly' in node.props.dataSet).map((node) => texts(node).join(''));
  assert.deepEqual(region(), ['']);
  s.run(() => s.queries.set(searchKey('dune'), view(pages(matching('dune')))));
  assert.deepEqual(region(), ['2 results']);
  s.run(() => s.route.replace({q: 'dun'}));
  assert.deepEqual(region(), ['']);
  s.run(() => s.queries.set(searchKey('dun'), view(pages(matching('dun')))));
  assert.deepEqual(region(), ['2 results']);
  assert.equal(s.kit.rn.AccessibilityInfo.announceForAccessibility.calls.length, 0);
});

test('on web, ArrowDown from the screen field moves focus past the chips to the first result, in the capture phase', (t) => {
  const s = setup(t, {web: true, params: {q: 'dune'}, queries: [[searchKey('dune'), view(pages(matching('dune')))]]});
  const wrappers = s.root.findAll((node) => node.type === 'View' && typeof node.props.onKeyDownCapture === 'function');
  assert.equal(wrappers.length, 1);
  const [wrapper] = wrappers;
  assert.equal(findByProp(wrapper, 'role', 'searchbox').length, 1);
  assert.equal(wrapper.props.onKeyDown, undefined);
  const focused = [];
  useDocument(t, treeDocument(s.root, focused));
  const arrow = {key: 'ArrowDown', preventDefault: spy()};
  act(() => wrapper.props.onKeyDownCapture(arrow));
  assert.equal(focused.length, 1);
  assert.match(focused[0].props['aria-label'], /^Dune, 2021/);
  assert.equal(arrow.preventDefault.calls.length, 1);

  const android = setup(t, {params: {q: 'dune'}});
  assert.equal(android.root.findAll((node) => typeof node.props.onKeyDownCapture === 'function' || (node.type === 'View' && typeof node.props.onKeyDown === 'function')).length, 0);
});

test('before hydration the Genre chip shows a count and trending shows skeletons; hydration brings the stored names and rows', (t) => {
  const browsing = createHydration();
  const s = setup(t, {hydration: browsing, params: {type: 'movie', genres: '878'}});
  assert.deepEqual(chipNames(s.root).slice(0, 2), ['Type: Movies', 'Genre: 1 genre']);
  assert.equal(texts(filterBar(s.root)).includes('Science Fiction'), false);
  s.run(() => browsing.finish());
  assert.deepEqual(chipNames(s.root).slice(0, 2), ['Type: Movies', 'Genre: Science Fiction']);
  assert.equal(texts(filterBar(s.root)).includes('Science Fiction'), true);

  const trending = HOME.rails.find((rail) => rail.id === 'trending').items.slice(0, 10).map((title) => title.title);
  assert.equal(trending.length, 10);
  const starting = createHydration();
  const start = setup(t, {hydration: starting});
  const shownTrending = () => trending.filter((title) => texts(start.root).includes(title));
  const busy = () => findByProp(start.root, 'aria-busy', true).length;
  assert.ok(texts(start.root).includes('Trending this week'));
  assert.equal(busy(), 2);
  assert.deepEqual(shownTrending(), []);
  start.run(() => starting.finish());
  assert.equal(busy(), 0);
  assert.deepEqual(shownTrending(), trending);
});

test('empty, error and offline states use the B4.3 and B4.0.3 copy', (t) => {
  const s = setup(t, {params: {q: 'zzz'}, queries: [[searchKey('zzz'), view(pages([]))]]});
  assert.ok(texts(s.root).includes('No results for “zzz”'));
  assert.ok(texts(s.root).includes('Check the spelling or try fewer words.'));
  s.run(() => s.queries.set(searchKey('zzz', 'person'), view(pages([]))));
  s.run(() => s.route.replace({q: 'zzz', type: 'person'}));
  assert.ok(texts(s.root).includes('No people found for “zzz”'));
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
  s.run(() => s.queries.set(['v2', 'discover', {type: 'movie', genres: [878], ratingMin: 9}], view(pages([]))));
  s.run(() => s.route.replace({type: 'movie', genres: '878', rating_min: '9'}));
  assert.ok(texts(s.root).includes('No titles match these filters'));
  tap(s.root, 'Clear filters');
  assert.equal(s.lastWrite().genres, undefined);
  assert.equal(s.lastWrite().rating_min, undefined);
});

test('a failed refresh over saved results shows the short snackbar once', (t) => {
  const s = setup(t, {params: {q: 'dune'}, queries: [[searchKey('dune'), view(pages(matching('dune')))]]});
  s.run(() => s.queries.set(searchKey('dune'), view(pages(matching('dune')), {isRefetchError: true})));
  assert.deepEqual(s.showSnackbar.calls, [[{message: "Couldn't refresh. Showing saved results.", duration: 'short', key: 'search-refresh'}]]);
  assert.deepEqual(rowNames(s.root), ['Dune', 'Dune: Part Two']);
});

test('recent searches: Enter and opening a result remember the term, Clear all can be undone', (t) => {
  const s = setup(t, {params: {q: 'dune'}, recent: ['heat'], queries: [[searchKey('dune'), view(pages(matching('dune')))]]});
  tap(s.root, hosts(s.root, 'Pressable').find((node) => /^Dune, 2021/.test(node.props['aria-label'] ?? '')).props['aria-label']);
  assert.equal(s.openMedia.calls.length, 1);
  assert.equal(s.openMedia.calls[0][0].title.key, 'movie:438631');
  assert.deepEqual(s.recent(), ['dune', 'heat']);
  s.run(() => s.route.replace({}));
  tap(s.root, 'heat');
  assert.equal(s.lastWrite().q, 'heat');
  assert.deepEqual(s.recent(), ['heat', 'dune']);
  s.run(() => s.route.replace({}));
  tap(s.root, 'Remove dune');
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

test('opening a person row records the search, tracks select_content and pushes the person page', (t) => {
  const people = matching('keanu', 'person');
  const s = setup(t, {params: {q: 'keanu', type: 'person'}, queries: [[searchKey('keanu', 'person'), view(pages(people))]]});
  const row = hosts(s.root, 'Pressable').find((node) => texts(node).includes('Keanu Reeves'));
  act(() => row.props.onPress({}));
  assert.deepEqual(s.kit.router.push.calls, [['/person/6384-keanu-reeves']]);
  assert.deepEqual(s.track.calls.map(([event]) => event).filter((event) => event.name === 'select_content'), [
    {name: 'select_content', params: {content_type: 'person', content_id: 'person:6384', surface: 'search'}},
  ]);
  assert.deepEqual(s.recent(), ['keanu']);
});

test('the screen registers its commit for the header while focused and unregisters on blur', (t) => {
  const s = setup(t, {params: {q: 'dune'}});
  assert.equal(s.headerQuery.isSearchScreenActive(), true);
  act(() => assert.equal(s.headerQuery.commitHeaderQuery('arrival'), true));
  assert.equal(s.lastWrite().q, 'arrival');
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
  const s = setup(t, {params: {q: 'dune', type: 'movie'}, queries: [[searchKey('dune', 'movie'), view(pages(matching('dune', 'movie')))]]});
  s.run(() => s.kit.rn.setAppState('background'));
  s.tick(1000);
  s.run(() => s.kit.rn.setAppState('active'));
  s.tick(1000);
  s.run(() => s.queries.set(searchKey('dune', 'movie'), view(pages(matching('dune', 'movie')))));
  s.run(() => s.route.replace({type: 'tv', genres: '18'}));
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
  assert.equal(cold.fieldNode().focus.calls.length, 0);

  const s = setup(t, {focused: false});
  s.tabs.focused = false;
  s.tabs.state = {index: 0, routes: [{state: {}}, {}, {}, {}]};
  s.run(() => s.tabs.press());
  s.run(() => s.focus.set(true));
  assert.equal(s.fieldNode().focus.calls.length, 1);
  s.run(() => s.focus.set(false));
  s.run(() => s.focus.set(true));
  assert.equal(s.fieldNode().focus.calls.length, 1);

  const firstEntry = setup(t, {focused: false});
  firstEntry.tabs.state = {index: 1, routes: [{state: {}}, {}, {}, {}]};
  firstEntry.run(() => firstEntry.focus.set(true));
  assert.equal(firstEntry.fieldNode().focus.calls.length, 1);

  const expanded = setup(t, {focused: false, width: 1280});
  expanded.tabs.focused = false;
  expanded.run(() => expanded.tabs.press());
  expanded.run(() => expanded.focus.set(true));
  assert.equal(expanded.fieldNode().focus.calls.length, 0);

  const requested = setup(t, {focused: false, width: 700});
  requested.headerQuery.requestSearchFocus();
  requested.run(() => requested.focus.set(true));
  assert.equal(requested.fieldNode().focus.calls.length, 1);
});
