import path from 'node:path';
import type {Environment} from '../../tests/setup/clockShift.mts';

export type Resolution =
  | {type: 'sourceFile'; filePath: string}
  | {type: 'assetFiles'; filePaths: readonly string[]}
  | {type: 'empty'};

export interface ResolutionContext {
  dev: boolean;
  customResolverOptions?: {environment?: unknown};
  resolveRequest: Resolver;
}

export type Resolver = (context: ResolutionContext, moduleName: string, platform: string | null) => Resolution;

export interface ModuleIdContext {
  platform?: string;
  environment?: string;
}

export type ModuleIdFactory = (modulePath: string, context?: ModuleIdContext) => number;

export interface BundlerConfig {
  projectRoot: string;
  resolver: {resolveRequest?: Resolver | null};
  serializer: object;
}

export interface ServerBundleOptions {
  root?: string;
  env?: Environment;
}

const FIXTURE_FLAG = 'YIFY_EXPORT_FIXTURES';
const FIXTURE_MODULES = [
  'src/server/fixtures/catalog.ts',
  'src/server/fixtures/providers.ts',
  'src/server/fixtures/regions.ts',
  'src/server/sources/fixtures/fixtureFetch.ts',
];
const FIXTURE_STUB = 'src/server/fixtures/excluded.ts';
const CLIENT_ONLY_PACKAGES = ['@revenuecat/purchases-js', '@sentry/browser', 'firebase/app', 'firebase/auth', 'firebase/analytics'];
const CLIENT_ONLY_STUB = 'scripts/metro/clientOnly.ts';
const CLIENT_ONLY_MESSAGE = 'This client-only SDK is left out of server bundles.';
const SERVER_STAND_INS = {
  'react-native-reanimated': 'scripts/metro/server/reanimated.ts',
  'react-native-gesture-handler': 'scripts/metro/server/gestureHandler.ts',
  'react-native-worklets': 'scripts/metro/server/worklets.ts',
};
const UNUSED_ON_SERVER = ['react-dom/client'];
const UNUSED_ON_SERVER_FILES = ['node_modules/react-dom/cjs/react-dom-server-legacy.node.production.js'];

function isServerEnvironment(environment: unknown): environment is 'node' | 'react-server' {
  return environment === 'node' || environment === 'react-server';
}

function createScopedModuleIdFactory(): ModuleIdFactory {
  const scopes = new Map<string, Map<string, number>>();
  return (modulePath, context) => {
    const environment = context?.environment;
    const scope = isServerEnvironment(environment) ? `${environment}:${context!.platform}` : 'client';
    if (!scopes.has(scope)) scopes.set(scope, new Map());
    const ids = scopes.get(scope)!;
    if (!ids.has(modulePath)) ids.set(modulePath, ids.size);
    return ids.get(modulePath) as number;
  };
}

function withServerBundles<Config extends BundlerConfig>(config: Config, {root = config.projectRoot, env = process.env}: ServerBundleOptions = {}) {
  const fixtureModules = new Set(FIXTURE_MODULES.map((file) => path.join(root, file)));
  const unusedFiles = new Set(UNUSED_ON_SERVER_FILES.map((file) => path.join(root, file)));
  const fixtureStub = path.join(root, FIXTURE_STUB);
  const clientOnlyStub = path.join(root, CLIENT_ONLY_STUB);
  const standIns = new Map(Object.entries(SERVER_STAND_INS).map(([name, file]): [string, string] => [name, path.join(root, file)]));
  const upstream = config.resolver.resolveRequest;
  return {
    ...config,
    serializer: {...config.serializer, createModuleIdFactory: createScopedModuleIdFactory},
    resolver: {
      ...config.resolver,
      resolveRequest(context: ResolutionContext, moduleName: string, platform: string | null): Resolution {
        const resolve = upstream ?? context.resolveRequest;
        if (context.dev) return resolve(context, moduleName, platform);
        const server = isServerEnvironment(context.customResolverOptions?.environment);
        if (server && CLIENT_ONLY_PACKAGES.includes(moduleName)) return {type: 'sourceFile', filePath: clientOnlyStub};
        if (server && standIns.has(moduleName)) return {type: 'sourceFile', filePath: standIns.get(moduleName) as string};
        if (server && UNUSED_ON_SERVER.includes(moduleName)) return {type: 'empty'};
        const resolution = resolve(context, moduleName, platform);
        if (resolution?.type !== 'sourceFile') return resolution;
        if (fixtureModules.has(resolution.filePath) && env[FIXTURE_FLAG] !== '1') return {type: 'sourceFile', filePath: fixtureStub};
        if (server && unusedFiles.has(resolution.filePath)) return {type: 'empty'};
        return resolution;
      },
    },
  };
}

export {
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
};
