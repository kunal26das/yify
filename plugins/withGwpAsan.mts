import {withAndroidManifest, AndroidConfig} from '@expo/config-plugins';
import type {ExpoConfig} from 'expo/config';

interface GwpAsanProps {
    mode?: string;
}

const MODES = ['always', 'default', 'never'];
const DEFAULT_MODE = 'always';

const withGwpAsan = (config: ExpoConfig, props?: GwpAsanProps): ExpoConfig => {
    const mode = props?.mode ?? DEFAULT_MODE;
    if (!MODES.includes(mode)) {
        throw new Error(
            `withGwpAsan: unsupported mode "${mode}", expected one of ${MODES.join(', ')}`
        );
    }
    return withAndroidManifest(config, (cfg) => {
        const application = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
        application.$['android:gwpAsanMode'] = mode;
        return cfg;
    });
};

export default withGwpAsan;
