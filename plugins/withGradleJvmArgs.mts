import {withGradleProperties} from '@expo/config-plugins';
import type {ExpoConfig} from 'expo/config';

interface GradleJvmArgsOptions {
    jvmArgs?: string;
    properties?: Record<string, string>;
}

const DEFAULT_PROPERTIES = {
    'org.gradle.jvmargs': '-Xmx6144m -XX:MaxMetaspaceSize=2g -XX:+HeapDumpOnOutOfMemoryError',
    'org.gradle.tooling.parallel': 'true',
};

const withGradleJvmArgs = (config: ExpoConfig, options: GradleJvmArgsOptions = {}): ExpoConfig => {
    const properties = {
        ...DEFAULT_PROPERTIES,
        ...(options.jvmArgs ? {'org.gradle.jvmargs': options.jvmArgs} : {}),
        ...(options.properties ?? {}),
    };
    const keys = new Set(Object.keys(properties));

    return withGradleProperties(config, (cfg) => {
        cfg.modResults = cfg.modResults.filter(
            (item) => !(item.type === 'property' && keys.has(item.key))
        );
        for (const [key, value] of Object.entries(properties)) {
            cfg.modResults.push({type: 'property', key, value});
        }
        return cfg;
    });
};

export default withGradleJvmArgs;
