const {withAndroidManifest, AndroidConfig} = require('@expo/config-plugins');

const AUTO_INIT = 'firebase_messaging_auto_init_enabled';

function disableMessagingAutoInit(manifest) {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, AUTO_INIT, 'false');
    return manifest;
}

function withFirebaseMessagingAutoInit(config) {
    return withAndroidManifest(config, (cfg) => {
        cfg.modResults = disableMessagingAutoInit(cfg.modResults);
        return cfg;
    });
}

module.exports = withFirebaseMessagingAutoInit;
module.exports.disableMessagingAutoInit = disableMessagingAutoInit;
module.exports.AUTO_INIT = AUTO_INIT;
