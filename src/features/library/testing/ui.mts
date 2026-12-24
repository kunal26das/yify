import type {ReactElement, ReactNode} from 'react';
import type {Mocks} from '../../../../tests/helpers/loadTs.mts';
import type {RenderResult, TestInstance} from '../../../../tests/helpers/render.mts';
import {React, act, createKit, render, spy} from '../../../core/ui/testing/kit.mts';
import type {KitOptions} from '../../../core/ui/testing/kit.mts';
import {fixedClock, memoryKv} from './library.mts';
import type {MemoryKv} from './library.mts';

export {React, act, spy};

const ENTRY = 'src/features/library/testing/uiEntry.ts';

interface Subscribable<Value> {
  get: () => Value;
  set: (next: Value | ((current: Value) => Value)) => void;
  subscribe: (listener: () => void) => () => boolean;
}

export interface LibraryUiOptions {
  kit?: KitOptions;
  kv?: MemoryKv;
  clock?: typeof import('@/features/library/stores/clock');
  plus?: string;
  preferences?: Record<string, unknown>;
  session?: Record<string, unknown>;
  pathname?: string;
  params?: Record<string, unknown>;
  queryData?: (queryKey: unknown[]) => unknown;
  services?: unknown[];
  mocks?: Mocks;
}

function subscribable<Value>(initial: Value): Subscribable<Value> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      value = typeof next === 'function' ? (next as (current: Value) => Value)(value) : next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const mounted: RenderResult[] = [];

export function cleanup(): void {
  while (mounted.length > 0) mounted.pop()!.unmount();
}

export function libraryUi(options: LibraryUiOptions = {}) {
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
  const preferences = subscribable<Record<string, unknown>>({recentPaused: false, ...options.preferences});
  const session = {ready: true, signingIn: false, available: false, account: null, error: null, ...options.session};
  const route = {pathname: options.pathname ?? '/library', params: options.params ?? {}};
  const realPlus = kit.load<typeof import('@/features/monetization/public/plus')>('src/features/monetization/public/plus.ts', {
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
  const snackbar = kit.load<typeof import('@/core/ui/components/SnackbarHost')>('src/core/ui/components/SnackbarHost.tsx');
  const mocks: Mocks = {
    'react-native': kit.rn,
    '@/core/storage/kv': {kv},
    'expo-sqlite/kv-store': kv.module,
    './clock': clocks,
    '../stores/clock': clocks,
    '@/core/platform/telemetry/events': {track, trackScreen: spy(), contentId: (type: string, id: number) => `${type}:${id}`},
    '@/core/ui/components/SnackbarHost': snackbar,
    '@/core/query/options': {
      availabilityQueryOptions: (region: string, key: string) => ({queryKey: ['availability', region, key]}),
      movieQueryOptions: (key: string) => ({queryKey: ['title', key]}),
      movieFactsQueryOptions: (key: string) => ({queryKey: ['facts', key]}),
      showQueryOptions: (key: string) => ({queryKey: ['title', key]}),
    },
    '@tanstack/react-query': {
      useQueries: ({queries, combine}: {queries: {queryKey: unknown[]}[]; combine?: (results: unknown[]) => unknown}) => {
        const results = queries.map((query) => ({data: options.queryData?.(query.queryKey), isPending: false, dataUpdatedAt: options.queryData ? 1 : 0}));
        return combine ? combine(results) : results;
      },
      useQueryClient: () => ({prefetchQuery: spy()}),
    },
    '@/core/api/summaryCache': {getSummary: () => null},
    '@/core/platform/share': {shareLink},
    '@/features/title/public/useOpenMedia': {useOpenMedia: () => openMedia},
    '@/features/settings/public/region': {useEffectiveRegion: () => 'US', useResolvedRegion: () => 'US'},
    '@/features/settings/public/streaming': {useMyServices: () => options.services ?? []},
    '@/features/settings/public/preferences': {
      usePreferences: <Selected,>(select: (state: Record<string, unknown>) => Selected) => select(React.useSyncExternalStore(preferences.subscribe, preferences.get, preferences.get)),
      getPreferences: () => preferences.get(),
      setPreference: (key: string, value: unknown) => preferences.set((current) => ({...current, [key]: value})),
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
      Tabs: ({children}: {children?: ReactNode}) => children,
      TabList: ({children, style}: {children: ReactElement<{style?: unknown}>; style?: unknown}) => React.cloneElement(children, {style: [{flexDirection: 'row', justifyContent: 'space-between'}, style]}),
      TabSlot: () => React.createElement('TabSlot'),
      TabTrigger: ({children, href}: {children: ReactElement<{href?: string; isFocused?: boolean}>; href: string}) => React.cloneElement(children, {href, isFocused: href === route.pathname}),
    },
    ...options.mocks,
  };
  const lib = kit.load<typeof import('@/features/library/testing/uiEntry')>(ENTRY, mocks);
  const mount = (element: ReactElement) => {
    const view = render(React.createElement(lib.ConfirmProvider, null, element));
    mounted.push(view);
    return view;
  };
  return {kit, kv, clock, track, openPaywall, ensureKnown, openMedia, shareLink, setParams, status, preferences, session, route, snackbar, lib, mount, router: kit.router};
}

export type LibraryUi = ReturnType<typeof libraryUi>;

export function textsOf(root: TestInstance): string[] {
  return root.findAll((node) => node.type === 'Text').map((node) => ([] as unknown[]).concat(node.props.children).filter((child) => typeof child === 'string' || typeof child === 'number').join(''));
}

export function visibleModals(root: TestInstance): TestInstance[] {
  return root.findAll((node) => node.type === 'Modal' && node.props.visible === true);
}

export function modalTitled(root: TestInstance, title: string): TestInstance | null {
  const titled = visibleModals(root).filter((modal) => modal.findAll((node) => node.type === 'Text' && node.props.role === 'heading').some((heading) => textsOf(heading).includes(title) || ([] as unknown[]).concat(heading.props.children).join('') === title));
  return titled.at(-1) ?? null;
}

export function pressablesNamed(root: TestInstance, name: string): TestInstance[] {
  return root.findAll((node) => node.type === 'Pressable' && (node.props['aria-label'] === name || textsOf(node).includes(name)));
}

export function pressNamed(root: TestInstance, name: string, event?: unknown): void {
  const [node] = pressablesNamed(root, name);
  if (node === undefined) throw new Error(`No pressable named ${name}`);
  act(() => {
    node.props.onPress(event ?? {});
  });
}

export function currentSnackbar(env: LibraryUi) {
  return env.snackbar.snackbarStore.get().current;
}
