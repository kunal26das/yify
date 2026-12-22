const {React, act, createKit, render, spy} = require('../../../core/ui/testing/kit.cjs');
const {fixedClock, memoryKv} = require('./library.cjs');

const ENTRY = 'src/features/library/testing/uiEntry.ts';

function subscribable(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    get: () => value,
    set(next) {
      value = typeof next === 'function' ? next(value) : next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const mounted = [];

function cleanup() {
  while (mounted.length > 0) mounted.pop().unmount();
}

function libraryUi(options = {}) {
  const kit = createKit(options.kit);
  const kv = options.kv ?? memoryKv();
  const clocks = options.clock ?? fixedClock();
  const {clock} = clocks;
  const track = spy();
  const openPaywall = spy();
  const openMedia = spy();
  const shareLink = spy(() => Promise.resolve('shared'));
  const setParams = spy();
  const status = subscribable(options.plus ?? 'free');
  const preferences = subscribable({recentPaused: false, ...options.preferences});
  const session = {ready: true, signingIn: false, available: false, account: null, error: null, ...options.session};
  const route = {pathname: options.pathname ?? '/library', params: options.params ?? {}};
  const realPlus = kit.load('src/features/monetization/public/plus.ts', {
    '../plus/plusRuntime': {
      plusController: () => {
        throw new Error('library UI tests replace usePlus and openPaywall, so they never reach the Plus runtime');
      },
    },
  });
  const ensureKnown = spy(() => Promise.resolve(status.get() === 'plus' ? 'plus' : 'free'));
  const plusModule = {
    ...realPlus,
    openPaywall,
    usePlus: () => {
      const current = React.useSyncExternalStore(status.subscribe, status.get, status.get);
      return {status: current, entitlement: realPlus.FREE_ENTITLEMENT, ensureKnown, openPaywall};
    },
  };
  const snackbar = kit.load('src/core/ui/components/SnackbarHost.tsx');
  const FlatList = React.forwardRef(function FlatList(props, ref) {
    const {data = [], renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent} = props;
    const items = data.map((item, index) => React.createElement(React.Fragment, {key: keyExtractor ? keyExtractor(item, index) : String(index)}, renderItem({item, index, separators: {}})));
    return React.createElement('FlatList', {...props, ref}, ListHeaderComponent ?? null, items.length > 0 ? items : ListEmptyComponent ?? null, ListFooterComponent ?? null);
  });
  const mocks = {
    'react-native': {...kit.rn, FlatList},
    '@/core/storage/kv': {kv},
    'expo-sqlite/kv-store': kv.module,
    './clock': clocks,
    '../stores/clock': clocks,
    '@/core/platform/telemetry/events': {track, trackScreen: spy(), contentId: (type, id) => `${type}:${id}`},
    '@/core/ui/components/SnackbarHost': snackbar,
    '@/core/query/options': {
      availabilityQueryOptions: (region, key) => ({queryKey: ['availability', region, key]}),
      movieQueryOptions: (key) => ({queryKey: ['title', key]}),
      showQueryOptions: (key) => ({queryKey: ['title', key]}),
    },
    '@tanstack/react-query': {
      useQueries: ({queries, combine}) => {
        const results = queries.map((query) => ({data: options.queryData?.(query.queryKey), isPending: false, dataUpdatedAt: options.queryData ? 1 : 0}));
        return combine ? combine(results) : results;
      },
      useQueryClient: () => ({prefetchQuery: spy()}),
    },
    '@/core/api/summaryCache': {getSummary: () => null},
    '@/core/api/endpoints': {postResolve: spy(() => Promise.resolve({results: {}}))},
    '@/core/platform/network': {isOnline: () => true, subscribeOnline: () => () => undefined},
    '@/core/platform/appState': {subscribeForeground: () => () => undefined},
    '@/core/platform/share': {shareLink},
    '@/features/title/public/useOpenMedia': {useOpenMedia: () => openMedia},
    '@/features/settings/public/region': {useEffectiveRegion: () => 'US'},
    '@/features/settings/public/streaming': {useMyServices: () => options.services ?? []},
    '@/features/settings/public/preferences': {
      usePreferences: (select) => select(React.useSyncExternalStore(preferences.subscribe, preferences.get, preferences.get)),
      getPreferences: () => preferences.get(),
      setPreference: (key, value) => preferences.set((current) => ({...current, [key]: value})),
    },
    '@/features/account/public/session': {useSession: () => session, getSession: () => session, subscribeUid: () => () => undefined},
    '@/features/monetization/public/plus': plusModule,
    'expo-router': {
      ...kit.mocks['expo-router'],
      usePathname: () => route.pathname,
      useLocalSearchParams: () => route.params,
      useNavigation: () => ({setParams}),
    },
    'expo-router/ui': {
      Tabs: ({children}) => children,
      TabList: ({children, style}) => React.cloneElement(children, {style: [{flexDirection: 'row', justifyContent: 'space-between'}, style]}),
      TabSlot: () => React.createElement('TabSlot'),
      TabTrigger: ({children, href}) => React.cloneElement(children, {href, isFocused: href === route.pathname}),
    },
    ...options.mocks,
  };
  const lib = kit.load(ENTRY, mocks);
  const mount = (element) => {
    const view = render(React.createElement(lib.ConfirmProvider, null, element));
    mounted.push(view);
    return view;
  };
  return {kit, kv, clock, track, openPaywall, ensureKnown, openMedia, shareLink, setParams, status, preferences, session, route, snackbar, lib, mount, router: kit.router};
}

function textsOf(root) {
  return root.findAll((node) => node.type === 'Text').map((node) => [].concat(node.props.children).filter((child) => typeof child === 'string' || typeof child === 'number').join(''));
}

function visibleModals(root) {
  return root.findAll((node) => node.type === 'Modal' && node.props.visible === true);
}

function modalTitled(root, title) {
  const titled = visibleModals(root).filter((modal) => modal.findAll((node) => node.type === 'Text' && node.props.role === 'heading').some((heading) => textsOf(heading).includes(title) || [].concat(heading.props.children).join('') === title));
  return titled.at(-1) ?? null;
}

function pressablesNamed(root, name) {
  return root.findAll((node) => node.type === 'Pressable' && (node.props['aria-label'] === name || textsOf(node).includes(name)));
}

function pressNamed(root, name, event) {
  const [node] = pressablesNamed(root, name);
  if (node === undefined) throw new Error(`No pressable named ${name}`);
  act(() => {
    node.props.onPress(event ?? {});
  });
}

function currentSnackbar(env) {
  return env.snackbar.snackbarStore.get().current;
}

module.exports = {React, act, cleanup, currentSnackbar, libraryUi, modalTitled, pressNamed, pressablesNamed, spy, textsOf, visibleModals};
