import {withAndroidManifest, AndroidConfig} from '@expo/config-plugins';
import type {ExpoConfig} from 'expo/config';

type AndroidManifest = AndroidConfig.Manifest.AndroidManifest;

const AUTO_INIT = 'firebase_messaging_auto_init_enabled';

function disableMessagingAutoInit(manifest: AndroidManifest): AndroidManifest {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, AUTO_INIT, 'false');
    return manifest;
}

function withFirebaseMessagingAutoInit(config: ExpoConfig): ExpoConfig {
    return withAndroidManifest(config, (cfg) => {
        cfg.modResults = disableMessagingAutoInit(cfg.modResults);
        return cfg;
    });
}

withFirebaseMessagingAutoInit.disableMessagingAutoInit = disableMessagingAutoInit;
withFirebaseMessagingAutoInit.AUTO_INIT = AUTO_INIT;

export default withFirebaseMessagingAutoInit;
