import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {test} from 'node:test';
import type {AndroidConfig, ExportedConfig} from '@expo/config-plugins';
import {modifyMainApplication} from '@sentry/react-native/plugin/build/withSentryAndroid.js';
import type {ExpoConfig} from 'expo/config';
import withSentryInstallSource from '../../plugins/withSentryInstallSource.mts';
import {projectRoot, templateFile} from './expoTemplate.mts';
import type {ModFixture} from './expoTemplate.mts';

type Plugin = (config: ExpoConfig) => ExpoConfig;
type ApplicationProjectFile = AndroidConfig.Paths.ApplicationProjectFile;

const require = createRequire(import.meta.url);

const {addInstallSourceTags, INSTALL_SOURCE_BLOCK} = withSentryInstallSource;
const mainApplicationPath = path.join(projectRoot, 'android/app/src/main/java/io/github/kunal26das/yify/MainApplication.kt');
const template = `package io.github.kunal26das.yify

import android.app.Application
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative

class MainApplication : Application(), ReactApplication {
  override fun onCreate() {
    super.onCreate()
    DefaultNewArchitectureEntryPoint.releaseLevel = ReleaseLevel.STABLE
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }
}
`;

function pluginName(plugin: string | unknown[]): unknown {
    return Array.isArray(plugin) ? plugin[0] : plugin;
}

async function runChain(contents: string, plugins: Plugin[]): Promise<string> {
    let config: ExportedConfig = {name: 'Yify', slug: 'yify'};
    for (const plugin of plugins) config = plugin(config);
    const result = await (config.mods!.android!.mainApplication! as ModFixture<ApplicationProjectFile>)({
        ...config,
        modRequest: {platform: 'android', modName: 'mainApplication', projectRoot, platformProjectRoot: path.join(projectRoot, 'android')},
        modResults: {path: mainApplicationPath, language: 'kt', contents},
    });
    return result.modResults.contents;
}

test('app.json registers the install-source tags directly after Sentry native init', () => {
    const app: typeof import('../../app.json') = require('../../app.json');
    const names = app.expo.plugins.map(pluginName);
    const sentry = names.indexOf('@sentry/react-native/expo');
    assert.equal(names.indexOf('./plugins/withSentryInstallSource'), sentry + 1);
    assert.equal((app.expo.plugins[sentry][1] as {useNativeInit: boolean}).useNativeInit, true);
});

test('the tags follow RNSentrySDK.init(this) and precede React Native when the mods run in app.json order', async () => {
    const result = await runChain(template, [modifyMainApplication, withSentryInstallSource]);
    const init = result.indexOf('    RNSentrySDK.init(this)\n');
    const block = INSTALL_SOURCE_BLOCK.map((line) => `    ${line}`).join('\n');
    assert.ok(init > result.indexOf('super.onCreate()'));
    assert.equal(result.indexOf(block), init + '    RNSentrySDK.init(this)\n'.length);
    assert.ok(result.indexOf(block) < result.indexOf('loadReactNative(this)'));
    assert.match(result, /^import io\.sentry\.react\.RNSentrySDK$/m);
    assert.doesNotMatch(result, /RNSentrySDK\.init\(this\);/);
    assert.equal(addInstallSourceTags(result, 'kt'), result);
    assert.equal(await runChain(result, [modifyMainApplication, withSentryInstallSource]), result);
    assert.equal(await runChain(template, [withSentryInstallSource, modifyMainApplication]), result);
});

test('the block tags the Play installer and the split count with the documented Sentry API', () => {
    const block = INSTALL_SOURCE_BLOCK.join('\n');
    assert.match(block, /^runCatching \{/);
    assert.match(block, /Build\.VERSION\.SDK_INT >= 30\) packageManager\.getInstallSourceInfo\(packageName\)\.installingPackageName else packageManager\.getInstallerPackageName\(packageName\)/);
    assert.match(block, /io\.sentry\.Sentry\.setTag\("installer", installer \?: "none"\)/);
    assert.match(block, /io\.sentry\.Sentry\.setTag\("split_count", \(applicationInfo\.splitSourceDirs\?\.size \?: 0\)\.toString\(\)\)/);
});

test('fails closed without native init, with Java, or with a misplaced block', async () => {
    await assert.rejects(runChain(template, [withSentryInstallSource]), /exactly one RNSentrySDK\.init\(this\)/);
    assert.throws(() => addInstallSourceTags(template, 'java'), /requires a Kotlin MainApplication/);
    const initialized = template.replace('    super.onCreate()\n', '    super.onCreate()\n    RNSentrySDK.init(this)\n');
    const twice = initialized.replace('    RNSentrySDK.init(this)\n', '    RNSentrySDK.init(this)\n    RNSentrySDK.init(this)\n');
    assert.throws(() => addInstallSourceTags(twice, 'kt'), /exactly one/);
    const tagged = addInstallSourceTags(initialized, 'kt');
    const moved = tagged.replace('    RNSentrySDK.init(this)\n', '').replace('    loadReactNative(this)\n', '    loadReactNative(this)\n    RNSentrySDK.init(this)\n');
    assert.throws(() => addInstallSourceTags(moved, 'kt'), /do not directly follow/);
});

test('on the Expo template MainApplication, Sentry starts first and the tags run before React Native', async () => {
    const template = templateFile('android/app/src/main/java/com/helloworld/MainApplication.kt');
    const generated = await runChain(template, [modifyMainApplication, withSentryInstallSource]);
    const onCreate = generated.indexOf('super.onCreate()');
    const init = generated.indexOf('RNSentrySDK.init(this)');
    const installer = generated.indexOf('io.sentry.Sentry.setTag("installer"');
    const splits = generated.indexOf('io.sentry.Sentry.setTag("split_count"');
    const react = generated.indexOf('loadReactNative(this)');
    assert.ok(onCreate > 0 && onCreate < init && init < installer && installer < splits && splits < react, generated);
    assert.equal(generated.match(/RNSentrySDK\.init\(this\)/g)!.length, 1);
    assert.equal(addInstallSourceTags(generated, 'kt'), generated);
});
