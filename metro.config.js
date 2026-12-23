const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const {withServerBundles} = require('./scripts/metro/serverBundles.cjs');

const config = getSentryExpoConfig(__dirname);

module.exports = withServerBundles(config, {root: __dirname});
