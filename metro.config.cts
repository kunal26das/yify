import type {BundlerConfig} from './scripts/metro/serverBundles.mts';

type MetroConfig = BundlerConfig & {serializer: {polyfillModuleNames: string[]}};

const { getSentryExpoConfig }: typeof import('@sentry/react-native/metro') = require('@sentry/react-native/metro');
const {withServerBundles}: typeof import('./scripts/metro/serverBundles.mts') = require('./scripts/metro/serverBundles.mts');

const config = getSentryExpoConfig(__dirname, {includeWebViewTracing: false}) as MetroConfig;
const polyfillModuleNames = [...config.serializer.polyfillModuleNames, require.resolve('./src/core/platform/polyfills.ts')];

module.exports = withServerBundles({...config, serializer: {...config.serializer, polyfillModuleNames}}, {root: __dirname});
