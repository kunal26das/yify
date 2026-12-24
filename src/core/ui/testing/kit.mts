import React from 'react';
import type {ReactNode} from 'react';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';
import type {Mocks} from '../../../../tests/helpers/loadTs.mts';
import {createRnMock, spy} from '../../../../tests/helpers/rnMock.mts';
import {act, render} from '../../../../tests/helpers/render.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';

export {React, act, render, spy};

export type ChildrenAsArgument<Module, Name extends keyof Module> = Omit<Module, Name> & {[Key in Name]: Module[Key] extends (props: infer Props) => infer Rendered ? (props: Omit<Props, 'children'>) => Rendered : never};

interface SharedValue<Value> {
  get: () => Value;
  set: (next: Value | ((current: Value) => Value)) => void;
  readonly value: Value;
}

interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface RouterState {
  canGoBack: boolean;
  segments: string[];
  focused: boolean;
}

export interface KitOptions {
  insets?: Insets;
  router?: Partial<RouterState>;
  web?: boolean;
  mocks?: Mocks;
}

function sharedValue<Value>(initial: Value): SharedValue<Value> {
  let value = initial;
  return {
    get: () => value,
    set: (next) => {
      value = typeof next === 'function' ? (next as (current: Value) => Value)(value) : next;
    },
    get value() {
      return value;
    },
  };
}

function createReanimatedMock() {
  const Animated = {
    View: 'Animated.View',
    ScrollView: 'Animated.ScrollView',
    Text: 'Animated.Text',
    createAnimatedComponent: <Component,>(component: Component) => component,
  };
  return {
    __esModule: true,
    default: Animated,
    ...Animated,
    useSharedValue: <Value,>(initial: Value) => React.useState(() => sharedValue(initial))[0],
    useAnimatedStyle: <Style,>(factory: () => Style) => factory(),
    useAnimatedReaction: <Prepared,>(prepare: () => Prepared, react: (current: Prepared, previous: Prepared | null) => void) => {
      React.useEffect(() => {
        react(prepare(), null);
      });
    },
    useReducedMotion: () => false,
    withTiming: <Value,>(value: Value) => value,
    withRepeat: <Value,>(value: Value) => value,
    withSequence: <Value,>(...values: Value[]) => values[values.length - 1],
    cancelAnimation: spy(),
    interpolate: (value: number, input: readonly number[], output: readonly number[]) => {
      const [x0, x1] = input;
      const [y0, y1] = output;
      return y0 + ((value - x0) * (y1 - y0)) / (x1 - x0);
    },
    Easing: {bezier: () => (t: number) => t, inOut: <Curve,>(f: Curve) => f, ease: (t: number) => t},
    ReduceMotion: {System: 'system'},
  };
}

function createRouterMock(overrides: Partial<RouterState> = {}) {
  const router = {
    push: spy(),
    replace: spy(),
    back: spy(),
    navigate: spy(),
    dismissTo: spy(),
  };
  const state: RouterState = {canGoBack: true, segments: ['(tabs)', '(home)'], focused: true, ...overrides};
  return {
    router,
    state,
    module: {
      useRouter: () => router,
      useCanGoBack: () => state.canGoBack,
      useSegments: () => state.segments,
      useFocusEffect: (effect: React.EffectCallback) => React.useEffect(effect, [effect]),
      useIsFocused: () => state.focused,
    },
  };
}

function createKvMock() {
  const data = new Map<string, string>();
  return {
    data,
    module: {
      __esModule: true,
      default: {
        getItemSync: (key: string) => (data.has(key) ? data.get(key) : null),
        setItemSync: (key: string, value: string) => data.set(key, value),
        removeItemSync: (key: string) => data.delete(key),
        getAllKeysSync: () => [...data.keys()],
      },
    },
  };
}

export function createKit(options: KitOptions = {}) {
  const rn = createRnMock();
  rn.AccessibilityInfo.announceForAccessibility = spy();
  const insets = options.insets ?? {top: 24, bottom: 16, left: 0, right: 0};
  const routing = createRouterMock(options.router);
  const kv = createKvMock();
  const navigationBar = {setStyle: spy()};
  const statusBar = {setStatusBarStyle: spy()};
  const systemUi = {setBackgroundColorAsync: spy(() => Promise.resolve())};
  const heightContext = React.createContext<((height: number) => void) | undefined>(undefined);
  const mocks = {
    react: React,
    'react-native': rn,
    'react-native-reanimated': createReanimatedMock(),
    'react-native-worklets': {scheduleOnRN: <Args extends unknown[], Result>(fn: (...args: Args) => Result, ...args: Args) => fn(...args)},
    'react-native-gesture-handler': {
      GestureDetector: ({children}: {children?: ReactNode}) => children,
      GestureHandlerRootView: 'GestureHandlerRootView',
      usePanGesture: <Config,>(config: Config) => config,
    },
    'react-native-safe-area-context': {useSafeAreaInsets: () => insets},
    'expo-router': routing.module,
    'expo-router/head': {__esModule: true, default: ({children}: {children?: ReactNode}) => React.createElement('Head', null, children)},
    'expo-router/js-tabs': {BottomTabBarHeightCallbackContext: heightContext},
    'expo-image': {Image: 'ExpoImage'},
    '@expo/vector-icons/createIconSet': {
      __esModule: true,
      default: (glyphMap: Record<string, number | string>, fontName: string) => {
        function GlyphIcon(props: {name: string}) {
          return React.createElement('Glyph', {...props, fontName, glyph: glyphMap[props.name]});
        }
        return GlyphIcon;
      },
    },
    'expo-navigation-bar': {NavigationBar: navigationBar},
    'expo-status-bar': statusBar,
    'expo-system-ui': systemUi,
    'expo-sqlite/kv-store': kv.module,
    ...(options.web ? webMocks() : {}),
    ...options.mocks,
  };
  return {
    rn,
    router: routing.router,
    routerState: routing.state,
    kv,
    navigationBar,
    statusBar,
    systemUi,
    heightContext,
    mocks,
    load: <Module = unknown,>(file: string, extra: Mocks = {}) => loadTs<Module>(file, {...mocks, ...extra}),
  };
}

export type Kit = ReturnType<typeof createKit>;

function webMocks(): Mocks {
  return {
    '../environment': {IS_WEB: true},
    '../a11y': loadTs<typeof import('@/core/ui/a11y.web')>('src/core/ui/a11y.web.ts'),
    './themeColors': loadTs<typeof import('@/core/ui/theme/themeColors.web')>('src/core/ui/theme/themeColors.web.ts'),
    './fontStack': loadTs<typeof import('@/core/ui/theme/fontStack.web')>('src/core/ui/theme/fontStack.web.ts'),
  };
}

export function hosts(root: TestInstance, type: string): TestInstance[] {
  return root.findAll((node) => node.type === type);
}

export function texts(root: TestInstance): string[] {
  return hosts(root, 'Text').map((node) => ([] as unknown[]).concat(node.props.children).filter((child) => typeof child === 'string' || typeof child === 'number').join(''));
}

export function findByProp(root: TestInstance, name: string, value: unknown): TestInstance[] {
  return root.findAll((node) => typeof node.type === 'string' && node.props[name] === value);
}

export function press(node: TestInstance, event?: unknown): void {
  act(() => {
    node.props.onPress(event ?? {});
  });
}

export function flatStyle(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

export function clipOf(node: TestInstance): TestInstance | null {
  const parent = node.parent;
  if (!parent || parent.type !== 'View') return null;
  const style = flatStyle(parent.props.style);
  return style.overflow === 'hidden' && style.pointerEvents === 'box-none' ? parent : null;
}

export function touchableStyle(node: TestInstance): Record<string, unknown> {
  const clip = clipOf(node);
  return clip ? {...flatStyle(node.props.style), ...flatStyle(clip.props.style)} : flatStyle(node.props.style);
}
