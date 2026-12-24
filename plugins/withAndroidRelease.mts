import {withAppBuildGradle} from '@expo/config-plugins';
import type {ExpoConfig} from 'expo/config';

const PREAMBLE = `
def keystorePropertiesFile = rootProject.file("keystore.properties")
def keystoreProperties = new Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
}
`;

const RELEASE_SIGNING_CONFIG = `        release {
            if (keystorePropertiesFile.exists()) {
                storeFile file(keystoreProperties['storeFile'])
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            }
        }
`;

type Replacement = string | ((match: string) => string);

type ReplaceMethod = (pattern: RegExp, replacement: Replacement) => string;

const replace = (contents: string, pattern: RegExp, replacement: Replacement, label: string): string => {
    if (!pattern.test(contents)) {
        throw new Error(`withAndroidRelease: could not find the ${label} anchor in android/app/build.gradle`);
    }
    return (contents.replace as ReplaceMethod)(pattern, replacement);
};

const withAndroidRelease = (config: ExpoConfig): ExpoConfig =>
    withAppBuildGradle(config, (cfg) => {
        let contents = cfg.modResults.contents;

        contents = replace(
            contents,
            /^def projectRoot = .*$/m,
            (match) => `${match}\n${PREAMBLE}`,
            'projectRoot'
        );

        contents = replace(
            contents,
            /^(\s*)keyPassword 'android'\n(\s*)\}\n/m,
            `$1keyPassword 'android'\n$2}\n${RELEASE_SIGNING_CONFIG}`,
            'debug signingConfig'
        );

        contents = replace(
            contents,
            /^\s*\/\/ Caution! In production.*\n\s*\/\/ see https:\/\/reactnative\.dev\/docs\/signed-apk-android\.\n(\s*)signingConfig signingConfigs\.debug$/m,
            '$1signingConfig keystorePropertiesFile.exists() ? signingConfigs.release : signingConfigs.debug',
            'release signingConfig'
        );

        contents = replace(
            contents,
            /getDefaultProguardFile\((["'])proguard-android(?:-optimize)?\.txt\1\)/,
            'getDefaultProguardFile("proguard-android-optimize.txt")',
            'optimized Proguard defaults'
        );

        cfg.modResults.contents = contents;
        return cfg;
    });

export default withAndroidRelease;
