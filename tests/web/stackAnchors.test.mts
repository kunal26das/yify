import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire, Module} from 'node:module';
import path from 'node:path';
import {test} from 'node:test';
import {loadTs} from '../helpers/loadTs.mts';

interface SeedRoute {
  name: string;
  params?: Record<string, string>;
  state?: SeedState;
}

interface SeedState {
  index: number;
  routes: SeedRoute[];
}

interface RouteContext {
  (key: string): object;
  keys: () => string[];
  resolve: (key: string) => string;
  id: string;
}

interface RouteOptions {
  platform: string;
  skipGenerated: boolean;
  importMode: string;
  ignoreEntryPoints: boolean;
}

type RouteTree = object;
type Linking = object;

interface ExpoRouterInternals {
  getRoutes: (context: RouteContext, options: RouteOptions) => RouteTree | null;
  getNavigationConfig: (routes: RouteTree, metaOnly: boolean, options: {sitemap: boolean; notFound: boolean}) => Linking;
  getStateFromPath: (path: string, linking: Linking) => object | undefined;
  getPathFromState: (state: SeedState, linking: Linking) => string;
  createSeededRootState: (state: object | undefined, routes: RouteTree) => SeedState;
}

const root = path.resolve(import.meta.dirname, '../..');
const routerRequire = createRequire(path.join(root, 'node_modules/expo-router/package.json'));

function stub(specifier: string, exports: unknown): void {
  const filename = routerRequire.resolve(specifier);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  routerRequire.cache[filename] = module;
}

function expoRouter(): ExpoRouterInternals {
  stub('react-native', {Platform: {OS: 'web'}, useColorScheme: () => null});
  stub('expo-constants', {__esModule: true, default: {expoConfig: {extra: {router: {}}}}});
  return {
    ...routerRequire('./build/getRoutesCore.js'),
    ...routerRequire('./build/getLinkingConfig.js'),
    ...routerRequire('./build/fork/getStateFromPath.js'),
    ...routerRequire('./build/fork/getPathFromState.js'),
    ...routerRequire('./build/global-state/createSeededNavigationState.js'),
  };
}

const internals = expoRouter();

function router(keys: string[], load: (key: string) => object) {
  const context: RouteContext = Object.assign(load, {keys: () => keys, resolve: (key: string) => key, id: 'app'});
  const routes = internals.getRoutes(context, {platform: 'web', skipGenerated: true, importMode: 'sync', ignoreEntryPoints: true});
  assert.ok(routes);
  const linking = internals.getNavigationConfig(routes, true, {sitemap: false, notFound: false});
  const seed = (url: string): SeedState => internals.createSeededRootState(internals.getStateFromPath(url, linking), routes);
  return {seed, pathAfterBack: (url: string): string => internals.getPathFromState(withoutTop(seed(url)), linking)};
}

function appFiles(dir: string, prefix = '.'): string[] {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap((entry) =>
    entry.isDirectory() ? appFiles(path.join(dir, entry.name), `${prefix}/${entry.name}`) : [`${prefix}/${entry.name}`]);
}

function appRouter() {
  const keys = appFiles(path.join(root, 'app')).filter((key) => /\.tsx?$/.test(key));
  const mocks = {
    'expo-router': {Stack: Object.assign(() => null, {Screen: () => null})},
    'react-native-reanimated': {useReducedMotion: () => false},
  };
  return router(keys, (key) => {
    const file = path.join(root, 'app', key);
    if (!key.endsWith('/_layout.tsx') || !fs.readFileSync(file, 'utf8').includes('unstable_settings')) return {default: () => null};
    return {default: () => null, unstable_settings: loadTs<{unstable_settings: object}>(file, mocks).unstable_settings};
  });
}

function stackOfTop(state: SeedState): SeedState {
  let stack = state;
  for (let current: SeedState | undefined = state; current; current = current.routes[current.index]!.state) {
    if (current.index > 0) stack = current;
  }
  return stack;
}

function withoutTop(state: SeedState): SeedState {
  const stack = stackOfTop(state);
  const copy = (current: SeedState): SeedState => current === stack
    ? {index: current.index - 1, routes: current.routes.slice(0, current.index)}
    : {...current, routes: current.routes.map((route, index) => index === current.index && route.state ? {...route, state: copy(route.state)} : route)};
  return copy(state);
}

function stackNames(state: SeedState): {name: string; params?: Record<string, string>}[] {
  return stackOfTop(state).routes.map(({name, params}) => ({name, params}));
}

test('a cold title link puts the tab root under the title without the title parameters, so going back lands on a clean /', () => {
  const app = appRouter();
  const cases = [
    ['/title/movie/38698-the-matrix-resurrections', 'title/movie/[id]', {id: '38698-the-matrix-resurrections'}],
    ['/title/tv/910001', 'title/tv/[id]/index', {id: '910001'}],
    ['/title/tv/910001/season/1', 'title/tv/[id]/season/[season]', {id: '910001', season: '1'}],
    ['/title/movie/38698-the-matrix-resurrections?from=share', 'title/movie/[id]', {id: '38698-the-matrix-resurrections', from: 'share'}],
  ] as const;
  for (const [url, name, params] of cases) {
    assert.deepEqual(stackNames(app.seed(url)), [{name: 'index', params: undefined}, {name, params}], url);
    assert.equal(app.pathAfterBack(url), '/', url);
  }
});

test('a cold link into another tab stack puts that tab root under it without the link parameters', () => {
  const app = appRouter();
  assert.deepEqual(stackNames(app.seed('/list/abc')), [{name: 'library', params: undefined}, {name: 'list/[id]', params: {id: 'abc'}}]);
  assert.equal(app.pathAfterBack('/list/abc'), '/library');
});

test('an anchor under a dynamic layout keeps the parameters of that layout and drops those of the route above it', () => {
  const keys = ['./_layout.tsx', './[org]/_layout.tsx', './[org]/index.tsx', './[org]/items/[id].tsx', './[org]/[team]/_layout.tsx', './[org]/[team]/index.tsx', './[org]/[team]/tasks/[task].tsx'];
  const nested = router(keys, (key) => key === './_layout.tsx' ? {default: () => null} : key.endsWith('/_layout.tsx') ? {default: () => null, unstable_settings: {anchor: 'index'}} : {default: () => null});
  assert.deepEqual(stackNames(nested.seed('/acme/items/5')), [{name: 'index', params: {org: 'acme'}}, {name: 'items/[id]', params: {org: 'acme', id: '5'}}]);
  assert.equal(nested.pathAfterBack('/acme/items/5'), '/acme');
  assert.deepEqual(stackNames(nested.seed('/acme/core/tasks/9')), [{name: 'index', params: {org: 'acme', team: 'core'}}, {name: 'tasks/[task]', params: {org: 'acme', team: 'core', task: '9'}}]);
  assert.equal(nested.pathAfterBack('/acme/core/tasks/9'), '/acme/core');
});
