import type {BundlerConfig} from './scripts/metro/serverBundles.mts';

const { getSentryExpoConfig }: typeof import('@sentry/react-native/metro') = require('@sentry/react-native/metro');
const {withServerBundles}: typeof import('./scripts/metro/serverBundles.mts') = require('./scripts/metro/serverBundles.mts');

const config = getSentryExpoConfig(__dirname) as BundlerConfig;

module.exports = withServerBundles(config, {root: __dirname});
