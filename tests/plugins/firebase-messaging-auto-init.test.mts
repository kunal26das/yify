import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {test} from 'node:test';
import type {AndroidConfig, ExportedConfig} from '@expo/config-plugins';
import plugin from '../../plugins/withFirebaseMessagingAutoInit.mts';
import {projectRoot} from './expoTemplate.mts';
import type {ModFixture} from './expoTemplate.mts';

type AndroidManifest = AndroidConfig.Manifest.AndroidManifest;
type ManifestMetaData = AndroidConfig.Manifest.ManifestMetaData;

interface ManifestFixture {
    manifest: {
        $: Record<string, string>;
        application: {$: Record<string, string>; 'meta-data'?: ManifestMetaData[]}[];
    };
}

const require = createRequire(import.meta.url);

const {AUTO_INIT, disableMessagingAutoInit} = plugin;

function manifest(metaData?: ManifestMetaData[]): ManifestFixture {
    return {manifest: {$: {'xmlns:android': 'http://schemas.android.com/apk/res/android'}, application: [{$: {'android:name': '.MainApplication'}, ...(metaData ? {'meta-data': metaData} : {})}]}};
}

function metaData(result: AndroidManifest): ManifestMetaData['$'][] {
    return result.manifest.application![0]['meta-data']!.map((entry) => entry.$);
}

async function apply(modResults: ManifestFixture): Promise<AndroidManifest> {
    const config: ExportedConfig = plugin({name: 'Yify', slug: 'yify'});
    const result = await (config.mods!.android!.manifest! as ModFixture<AndroidManifest, ManifestFixture>)({
        ...config,
        modResults,
        modRequest: {platform: 'android', modName: 'manifest', projectRoot, platformProjectRoot: path.join(projectRoot, 'android')},
    });
    return result.modResults;
}

test('app.json registers the plugin after expo-notifications, which brings Firebase Messaging in', () => {
    const app: typeof import('../../app.json') = require('../../app.json');
    const names = app.expo.plugins.map((entry) => (Array.isArray(entry) ? entry[0] : entry));
    assert.ok(names.indexOf('./plugins/withFirebaseMessagingAutoInit') > names.indexOf('expo-notifications'));
    assert.ok(names.includes('expo-notifications'));
});

test('the main application turns Messaging auto-init off so no push token is created at launch', async () => {
    const result = await apply(manifest());
    assert.deepEqual(metaData(result), [{'android:name': AUTO_INIT, 'android:value': 'false'}]);
    assert.equal(AUTO_INIT, 'firebase_messaging_auto_init_enabled');
});

test('an existing value is overwritten in place, other entries stay and repeated prebuilds do not stack', async () => {
    const other = {$: {'android:name': 'expo.modules.updates.ENABLED', 'android:value': 'true'}};
    const result = await apply(manifest([other, {$: {'android:name': AUTO_INIT, 'android:value': 'true'}}]));
    assert.deepEqual(metaData(result), [other.$, {'android:name': AUTO_INIT, 'android:value': 'false'}]);
    assert.deepEqual(metaData(disableMessagingAutoInit(result)), metaData(result));
});

test('a manifest without an application is rejected', () => {
    assert.throws(() => (disableMessagingAutoInit as (manifest: {manifest: {$: Record<string, string | undefined>}}) => AndroidManifest)({manifest: {$: {}}}), /MainApplication|application/i);
});
