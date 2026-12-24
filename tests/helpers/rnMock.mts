import React from 'react';
import type {ComponentType, ReactElement, ReactNode} from 'react';

export type Spy<Result = unknown> = ((...args: any[]) => Result) & {calls: any[][]};

interface Subscribable<Value> {
    get: () => Value;
    set: (next: Value) => void;
    subscribe: (listener: (value: Value) => void) => () => boolean;
}

interface WindowSize {
    width: number;
    height: number;
    scale: number;
    fontScale: number;
}

type ListPart = ReactElement | ComponentType | null | undefined;

interface FlatListProps {
    data?: readonly unknown[];
    renderItem?(info: {item: unknown; index: number; separators: object}): ReactNode;
    keyExtractor?(item: unknown, index: number): string;
    ListHeaderComponent?: ListPart;
    ListEmptyComponent?: ListPart;
    ListFooterComponent?: ListPart;
    [prop: string]: unknown;
}

export function spy(): Spy<undefined>;
export function spy<Result>(implementation: (...args: any[]) => Result): Spy<Result>;
export function spy(implementation: (...args: any[]) => unknown = () => undefined): Spy {
    const calls: any[][] = [];
    const fn = (...args: any[]) => {
        calls.push(args);
        return implementation(...args);
    };
    fn.calls = calls;
    return fn;
}

function createSubscribable<Value>(initial: Value): Subscribable<Value> {
    let value = initial;
    const listeners = new Set<(value: Value) => void>();
    return {
        get: () => value,
        set(next) {
            value = next;
            for (const listener of [...listeners]) listener(value);
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

function useSubscribable<Value>(store: Subscribable<Value>): Value {
    return React.useSyncExternalStore(store.subscribe, store.get, store.get);
}

function flattenStyle(style: unknown): unknown {
    if (!Array.isArray(style)) return style ?? undefined;
    return style.reduce<Record<string, unknown>>((merged, item) => {
        const flat = flattenStyle(item);
        return flat && typeof flat === 'object' ? {...merged, ...flat} : merged;
    }, {});
}

export function createRnMock() {
    const dimensions = createSubscribable<WindowSize>({width: 390, height: 844, scale: 3, fontScale: 1});
    const colorScheme = createSubscribable<string | null>('dark');
    const appState = createSubscribable('active');
    const appStateListeners = new Map<unknown, () => boolean>();

    const listPart = (component: ListPart) => {
        if (component === null || component === undefined) return null;
        return React.isValidElement(component) ? component : React.createElement(component);
    };

    const FlatList = React.forwardRef(function FlatList(props: FlatListProps, ref) {
        const {data = [], renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent} = props;
        const items = renderItem ? data.map((item, index) => React.createElement(React.Fragment, {
            key: keyExtractor ? keyExtractor(item, index) : String((item as {key?: unknown} | null | undefined)?.key ?? index),
        }, renderItem({item, index, separators: {}}))) : null;
        return React.createElement(
            'FlatList',
            {...props, ref},
            listPart(ListHeaderComponent),
            data.length === 0 ? listPart(ListEmptyComponent) : items,
            listPart(ListFooterComponent),
        );
    });

    const AccessibilityInfo = {
        announceForAccessibility: spy(),
        setAccessibilityFocus: spy(),
        isReduceMotionEnabled: spy(() => Promise.resolve(false)),
        isScreenReaderEnabled: spy(() => Promise.resolve(false)),
        addEventListener: spy(() => ({remove: () => undefined})),
    };

    const AppState = {
        get currentState() {
            return appState.get();
        },
        addEventListener: spy((type, listener) => {
            if (type !== 'change') return {remove: () => undefined};
            const unsubscribe = appState.subscribe(listener);
            appStateListeners.set(listener, unsubscribe);
            return {remove: () => {
                unsubscribe();
                appStateListeners.delete(listener);
            }};
        }),
    };

    const BackHandler = {
        exitApp: spy(),
        addEventListener: spy(() => ({remove: () => undefined})),
    };

    const Linking = {
        openURL: spy(() => Promise.resolve(true)),
        canOpenURL: spy(() => Promise.resolve(true)),
        getInitialURL: spy(() => Promise.resolve(null)),
        addEventListener: spy(() => ({remove: () => undefined})),
    };

    return {
        View: 'View',
        Text: 'Text',
        Pressable: 'Pressable',
        ScrollView: 'ScrollView',
        FlatList,
        TextInput: 'TextInput',
        Modal: 'Modal',
        Image: 'Image',
        ActivityIndicator: 'ActivityIndicator',
        RefreshControl: 'RefreshControl',
        KeyboardAvoidingView: 'KeyboardAvoidingView',
        StyleSheet: {
            create: <Styles,>(styles: Styles) => styles,
            flatten: flattenStyle,
            compose: (first: unknown, second: unknown) => [first, second],
            hairlineWidth: 1,
            absoluteFill: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0},
            absoluteFillObject: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0},
        },
        Platform: {
            OS: 'android',
            Version: 36,
            select: <Choice,>(choices: {android?: Choice; native?: Choice; default?: Choice}) => ('android' in choices ? choices.android : 'native' in choices ? choices.native : choices.default),
        },
        AccessibilityInfo,
        AppState,
        BackHandler,
        Linking,
        useWindowDimensions: () => useSubscribable(dimensions),
        useColorScheme: () => useSubscribable(colorScheme),
        setWindowDimensions: (size: Partial<WindowSize>) => dimensions.set({...dimensions.get(), ...size}),
        setColorScheme: (scheme: string | null) => colorScheme.set(scheme),
        setAppState: (state: string) => appState.set(state),
    };
}

export type RnMock = ReturnType<typeof createRnMock>;
