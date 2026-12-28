import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {test} from 'node:test';
import React from 'react';
import type {ComponentType, ReactNode} from 'react';
import type {ScrollView as NativeScrollView, StyleSheet as NativeStyleSheet, Text as NativeText, View as NativeView} from 'react-native';
import {loadTs} from '../helpers/loadTs.mts';
import type {Environment} from '../setup/clockShift.mts';
import {
    CLIENT_ONLY_MESSAGE,
    CLIENT_ONLY_PACKAGES,
    CLIENT_ONLY_STUB,
    FIXTURE_FLAG,
    FIXTURE_MODULES,
    FIXTURE_STUB,
    SERVER_STAND_INS,
    UNUSED_ON_SERVER,
    UNUSED_ON_SERVER_FILES,
    createScopedModuleIdFactory,
    withServerBundles,
} from '../../scripts/metro/serverBundles.mts';
import type {BundlerConfig, ModuleIdFactory, Resolution, Resolver} from '../../scripts/metro/serverBundles.mts';

type ServerBundleConfig = ReturnType<typeof withServerBundles<BundlerConfig>>;

interface HarnessOptions {
    env?: Environment;
    upstream?: Resolver;
}

interface ResolveOptions {
    environment?: string;
    dev?: boolean;
    platform?: string;
}

interface AppImports {
    used: Map<string, Set<string>>;
    members: Map<string, Set<string>>;
}

type Reanimated = typeof import('react-native-reanimated');

type StandInModules = {
    'react-native-reanimated': typeof import('../../scripts/metro/server/reanimated.ts');
    'react-native-gesture-handler': typeof import('../../scripts/metro/server/gestureHandler.ts');
    'react-native-worklets': typeof import('../../scripts/metro/server/worklets.ts');
};

type ScrollerProps = {
    scrollEventThrottle?: number;
    children?: ReactNode;
};

interface ReactDomServer {
    renderToStaticMarkup: (node: ReactNode) => string;
    renderToString: (node: ReactNode) => string;
}

interface ReactNativeWebModule {
    ScrollView: typeof NativeScrollView;
    StyleSheet: typeof NativeStyleSheet;
    Text: typeof NativeText;
    View: typeof NativeView;
}

const require = createRequire(import.meta.url);
const {renderToStaticMarkup, renderToString}: ReactDomServer = require('react-dom/server');
const ReactNativeWeb: ReactNativeWebModule = require('react-native-web');

const root = path.resolve(import.meta.dirname, '../..');
const STAND_IN_PACKAGES = Object.keys(SERVER_STAND_INS);
const h = React.createElement;

function harness({env = {}, upstream}: HarnessOptions = {}) {
    const calls: string[] = [];
    const resolveRequest: Resolver = (context, moduleName, platform) => {
        calls.push(`${moduleName}@${platform}`);
        return {type: 'sourceFile', filePath: path.isAbsolute(moduleName) ? moduleName : path.join(root, 'node_modules', moduleName, 'index.js')};
    };
    const config: ServerBundleConfig = withServerBundles({projectRoot: root, resolver: {resolveRequest: upstream}, serializer: {getPolyfills: () => []}}, {root, env});
    const resolve = (moduleName: string, {environment, dev = false, platform = 'web'}: ResolveOptions = {}) => config.resolver.resolveRequest(
        {dev, resolveRequest, customResolverOptions: environment === undefined ? {} : {environment}},
        moduleName,
        platform,
    );
    return {config, calls, resolve};
}

function sourceFile(file: string): Resolution {
    return {type: 'sourceFile', filePath: path.join(root, file)};
}

function loadConfig(): ServerBundleConfig {
    const file = require.resolve('../../metro.config.cts');
    delete require.cache[file];
    return require(file);
}

function standIns(reactNative: unknown = ReactNativeWeb): StandInModules {
    const mocks = {react: React, 'react-native': reactNative};
    return Object.fromEntries(Object.entries(SERVER_STAND_INS).map(([name, file]): [string, unknown] => [name, loadTs(file, mocks)])) as StandInModules;
}

function sourceFiles(directory: string): string[] {
    return fs.readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(file);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
    });
}

function appImports(): AppImports {
    const used = new Map(STAND_IN_PACKAGES.map((name): [string, Set<string>] => [name, new Set()]));
    const members = new Map(STAND_IN_PACKAGES.map((name): [string, Set<string>] => [name, new Set()]));
    const memberUses = (source: string, name: string, local: string, imported: string) => {
        for (const [, member] of source.matchAll(new RegExp(`\\b${local}\\.([A-Za-z_$][\\w$]*)`, 'g'))) members.get(name)!.add(`${imported}.${member}`);
    };
    const pattern = new RegExp(`import\\s+(type\\s+)?([^;]*?)\\s+from\\s+'(${STAND_IN_PACKAGES.join('|')})'`, 'g');
    for (const file of [...sourceFiles(path.join(root, 'src')), ...sourceFiles(path.join(root, 'app'))]) {
        const source = fs.readFileSync(file, 'utf8');
        for (const [, typeOnly, clause, name] of source.matchAll(pattern)) {
            if (typeOnly) continue;
            const named = /\{([^}]*)\}/.exec(clause)?.[1] ?? '';
            for (const entry of named.split(',').map((part) => part.trim()).filter(Boolean)) {
                if (entry.startsWith('type ')) continue;
                const [imported, local = imported] = entry.split(/\s+as\s+/);
                used.get(name)!.add(imported);
                memberUses(source, name, local, imported);
            }
            const defaultName = /^([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause.trim())?.[1];
            if (defaultName === undefined) continue;
            used.get(name)!.add('default');
            memberUses(source, name, defaultName, 'default');
        }
    }
    return {used, members};
}

test('production exports resolve the fixture modules to the throwing stand-in unless YIFY_EXPORT_FIXTURES=1, and development never changes', () => {
    for (const file of [...FIXTURE_MODULES, FIXTURE_STUB, CLIENT_ONLY_STUB, ...Object.values(SERVER_STAND_INS)]) {
        assert.ok(fs.existsSync(path.join(root, file)), file);
    }
    assert.equal(FIXTURE_FLAG, 'YIFY_EXPORT_FIXTURES');
    const production = harness();
    const fixtures = harness({env: {[FIXTURE_FLAG]: '1'}});
    for (const file of FIXTURE_MODULES) {
        const absolute = path.join(root, file);
        for (const environment of [undefined, 'node', 'react-server']) {
            assert.deepEqual(production.resolve(absolute, {environment}), sourceFile(FIXTURE_STUB), `${file} in ${environment ?? 'client'}`);
            assert.deepEqual(fixtures.resolve(absolute, {environment}), sourceFile(file), `${file} with the flag`);
            assert.deepEqual(production.resolve(absolute, {environment, dev: true}), sourceFile(file), `${file} in development`);
        }
    }
    const other = path.join(root, 'src/server/fixtures/v2/home.json');
    assert.deepEqual(production.resolve(other, {environment: 'node'}), {type: 'sourceFile', filePath: other});
});

test('server bundles get the client-only stub, the server stand-ins and empty modules, and client bundles keep every real package', () => {
    const {calls, resolve} = harness();
    for (const environment of ['node', 'react-server']) {
        for (const name of CLIENT_ONLY_PACKAGES) assert.deepEqual(resolve(name, {environment}), sourceFile(CLIENT_ONLY_STUB), name);
        for (const [name, file] of Object.entries(SERVER_STAND_INS)) assert.deepEqual(resolve(name, {environment}), sourceFile(file), name);
        for (const name of UNUSED_ON_SERVER) assert.deepEqual(resolve(name, {environment}), {type: 'empty'}, name);
        for (const file of UNUSED_ON_SERVER_FILES) assert.deepEqual(resolve(path.join(root, file), {environment}), {type: 'empty'}, file);
    }
    assert.deepEqual(calls, UNUSED_ON_SERVER_FILES.flatMap((file) => [`${path.join(root, file)}@web`, `${path.join(root, file)}@web`]));
    const names = [...CLIENT_ONLY_PACKAGES, ...STAND_IN_PACKAGES, ...UNUSED_ON_SERVER];
    for (const name of names) {
        assert.deepEqual(resolve(name), {type: 'sourceFile', filePath: path.join(root, 'node_modules', name, 'index.js')}, `${name} on the client`);
        assert.deepEqual(resolve(name, {environment: 'node', dev: true}), {type: 'sourceFile', filePath: path.join(root, 'node_modules', name, 'index.js')}, `${name} in development`);
    }
    assert.deepEqual(resolve(path.join(root, UNUSED_ON_SERVER_FILES[0])), {type: 'sourceFile', filePath: path.join(root, UNUSED_ON_SERVER_FILES[0])});
});

test('the project resolver keeps running before Expo resolves, and its answers pass through', () => {
    const upstreamCalls: string[] = [];
    const {calls, resolve} = harness({upstream: (context, moduleName, platform) => {
        upstreamCalls.push(`${moduleName}@${platform}`);
        return moduleName === 'mapped' ? {type: 'empty'} : context.resolveRequest(context, moduleName, platform);
    }});
    assert.deepEqual(resolve('mapped', {platform: 'android'}), {type: 'empty'});
    assert.deepEqual(resolve('react', {environment: 'node'}), {type: 'sourceFile', filePath: path.join(root, 'node_modules/react/index.js')});
    assert.deepEqual(upstreamCalls, ['mapped@android', 'react@web']);
    assert.deepEqual(calls, ['react@web']);
});

test('module ids count per environment, so the client numbering never depends on what the server bundles hold', () => {
    const createModuleId: ModuleIdFactory = createScopedModuleIdFactory();
    const node = {platform: 'web', environment: 'node'};
    assert.equal(createModuleId('/render-only.js', node), 0);
    assert.equal(createModuleId('/shared.js', node), 1);
    assert.equal(createModuleId('/shared.js', {platform: 'web', environment: 'client'}), 0);
    assert.equal(createModuleId('/client-only.js'), 1);
    assert.equal(createModuleId('/shared.js', {platform: 'web'}), 0);
    assert.equal(createModuleId('/shared.js', node), 1);
    assert.equal(createModuleId('/shared.js', {platform: 'web', environment: 'react-server'}), 0);
    assert.equal(createModuleId('/shared.js', {platform: 'ios', environment: 'node'}), 0);
    assert.equal(createModuleId('/render-only.js', node), 0);
    const fresh: ModuleIdFactory = createScopedModuleIdFactory();
    assert.equal(fresh('/client-only.js', {platform: 'web'}), 0);
});

test('metro.config.js applies the server bundle rules and numbers modules per environment', () => {
    const config = loadConfig();
    assert.equal(config.serializer.createModuleIdFactory, createScopedModuleIdFactory);
    assert.deepEqual(
        config.resolver.resolveRequest({dev: false, customResolverOptions: {environment: 'node'}, resolveRequest: () => assert.fail('Expo must not resolve a stand-in')}, 'react-native-reanimated', 'web'),
        sourceFile(SERVER_STAND_INS['react-native-reanimated']),
    );
});

test('metro.config.js keeps react-native-webview unwrapped on Android and iOS, where Sentry would put its tracing shim around the YouTube player', () => {
    const config = loadConfig();
    const webView = sourceFile('node_modules/react-native-webview/index.js');
    for (const platform of ['android', 'ios']) {
        assert.deepEqual(config.resolver.resolveRequest({dev: false, customResolverOptions: {}, resolveRequest: () => webView}, 'react-native-webview', platform), webView, platform);
    }
});

test('the client-only stub throws its message, which the client scan also bans', () => {
    assert.throws(() => require(path.join(root, CLIENT_ONLY_STUB)), {message: CLIENT_ONLY_MESSAGE});
});

test('every name the app imports from Reanimated, Gesture Handler and Worklets, and every Animated member it uses, has a server stand-in', () => {
    const {used, members} = appImports();
    assert.ok(used.get('react-native-reanimated')!.has('useSharedValue'));
    for (const member of ['default.View', 'default.ScrollView', 'Easing.inOut', 'Easing.ease', 'Easing.bezier', 'ReduceMotion.System']) {
        assert.ok(members.get('react-native-reanimated')!.has(member), member);
    }
    const modules: Record<string, Record<string, unknown>> = standIns();
    for (const [name, names] of used) {
        for (const value of names) assert.ok(modules[name][value] !== undefined, `${name} ${value}`);
    }
    for (const [name, uses] of members) {
        for (const use of uses) {
            const [imported, member] = use.split('.');
            assert.ok((modules[name][imported] as Record<string, unknown>)[member] !== undefined, `${name} ${use}`);
        }
    }
});

test('Animated components render what react-native-web renders for the first frame of their animated style', () => {
    const reanimated = standIns()['react-native-reanimated'];
    const Animated = reanimated.default;
    const {View, ScrollView} = ReactNativeWeb;
    function Probe() {
        const offset = reanimated.useSharedValue(4);
        const label = reanimated.useSharedValue('Probe');
        const style = reanimated.useAnimatedStyle(() => ({
            opacity: (reanimated.withTiming as Reanimated['withTiming'])(reanimated.interpolate(0.5, [0, 1], [0, 1]), {duration: 200, easing: (reanimated.Easing.bezier as Reanimated['Easing']['bezier'])(0.2, 0, 0, 1)}),
            transform: [{translateY: (reanimated.withRepeat as Reanimated['withRepeat'])(reanimated.withTiming(offset.get()), -1, true)}],
        }));
        return h(Animated.View, {style: [{flex: 1}, [style, null]], accessibilityLabel: label}, h(Animated.ScrollView, {horizontal: true}));
    }
    function Plain() {
        return h(View, {style: [{flex: 1}, {opacity: 0.5, transform: [{translateY: 4}]}], accessibilityLabel: 'Probe'}, h(ScrollView, {horizontal: true, scrollEventThrottle: 1}));
    }
    assert.equal(renderToStaticMarkup(h(Probe)), renderToStaticMarkup(h(Plain)));
    assert.equal(renderToStaticMarkup(h(reanimated.ReducedMotionConfig, {mode: reanimated.ReduceMotion.System})), '');
    assert.deepEqual(reanimated.ReduceMotion, {System: 'system', Always: 'always', Never: 'never'});
    assert.equal(reanimated.useReducedMotion(), false);
    assert.equal(typeof (reanimated.Easing.bezier as Reanimated['Easing']['bezier'])(0, 0, 1, 1).factory(), 'function');
    assert.equal(reanimated.cancelAnimation(), undefined);
});

test('Animated.ScrollView keeps a given scroll throttle and defaults it to 1, as Reanimated does on the web', () => {
    const seen: (number | undefined)[] = [];
    const Recorder = (props: ScrollerProps) => {
        seen.push(props.scrollEventThrottle);
        return null;
    };
    const Animated = standIns({...ReactNativeWeb, ScrollView: Recorder})['react-native-reanimated'].default;
    renderToStaticMarkup(h(React.Fragment, null, h(Animated.ScrollView), h(Animated.ScrollView, {scrollEventThrottle: 16})));
    assert.deepEqual(seen, [1, 16]);
});

test('Animated.ScrollView keeps the element tree of the installed Reanimated ScrollView, so every useId below it matches the client', () => {
    const reanimated = standIns()['react-native-reanimated'];
    const installed = loadTs<typeof import('react-native-reanimated/lib/typescript/component/ScrollView')>(require.resolve('react-native-reanimated/lib/module/component/ScrollView.js'), {
        react: React,
        'react-native': ReactNativeWeb,
        '../createAnimatedComponent/index.js': {createAnimatedComponent: reanimated.createAnimatedComponent},
        '../hook/index.js': {useAnimatedRef: () => () => undefined, useScrollOffset: () => undefined},
        '../reactUtils.js': {mergeRefs: () => () => undefined},
    });
    const {ScrollView, Text} = ReactNativeWeb;
    function Labelled() {
        const id = React.useId();
        return h(Text, {nativeID: id}, id);
    }
    const page = (Scroller: ComponentType<ScrollerProps>, props: ScrollerProps = {}) => renderToString(h(React.Fragment, null, h(Labelled), h(Scroller, props, h(Labelled), h('section', null, h(Labelled)))));
    const expected = page(installed.AnimatedScrollView);
    assert.equal(page(reanimated.default.ScrollView), expected);
    assert.notEqual(page(ScrollView, {scrollEventThrottle: 1}), expected);
});

test('server renders that would need real animation fail loudly instead of rendering something else', () => {
    const reanimated = standIns()['react-native-reanimated'];
    const Animated = reanimated.default;
    for (const prop of ['entering', 'exiting', 'layout', 'animatedProps', 'sharedTransitionTag']) {
        assert.throws(() => renderToStaticMarkup(h(Animated.View, {[prop]: {}})), new RegExp(`The ${prop} prop has no server stand-in`));
    }
    assert.throws(() => renderToStaticMarkup(h(Animated.View, {style: {transitionProperty: 'opacity'}})), /The CSS property transitionProperty has no server stand-in/);
    assert.throws(() => renderToStaticMarkup(h(Animated.View, {style: {opacity: {default: 1, ':hover': 0.5}}})), /The pseudo-selector value of opacity has no server stand-in/);
    function InlineShared() {
        const opacity = reanimated.useSharedValue(1);
        return h(Animated.View, {style: {opacity}});
    }
    assert.throws(() => renderToStaticMarkup(h(InlineShared)), /A shared value inside a style has no server stand-in/);
    const gestureHandler = standIns()['react-native-gesture-handler'];
    assert.throws(() => renderToStaticMarkup(h(gestureHandler.GestureDetector, {gesture: gestureHandler.usePanGesture({})}, h('span'))), /GestureDetector has no server stand-in/);
});

test('the gesture root renders the View that Gesture Handler renders on the web, and scheduled callbacks run at once', () => {
    const {'react-native-gesture-handler': gestureHandler, 'react-native-worklets': worklets} = standIns();
    const {StyleSheet, View} = ReactNativeWeb;
    const container = StyleSheet.create({container: {flex: 1}}).container;
    assert.equal(renderToStaticMarkup(h(gestureHandler.GestureHandlerRootView, {testID: 'root'})), renderToStaticMarkup(h(View, {style: container, testID: 'root'})));
    assert.equal(renderToStaticMarkup(h(gestureHandler.GestureHandlerRootView, {style: {flex: 2}})), renderToStaticMarkup(h(View, {style: {flex: 2}})));
    const calls: unknown[][] = [];
    worklets.scheduleOnRN((...args: unknown[]) => calls.push(args), 1, 'two');
    assert.deepEqual(calls, [[1, 'two']]);
});
