const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const plugin = require('../../plugins/withFirebaseMessagingAutoInit');
const {projectRoot} = require('./expoTemplate.cjs');

const {AUTO_INIT, disableMessagingAutoInit} = plugin;

function manifest(metaData) {
    return {manifest: {$: {'xmlns:android': 'http://schemas.android.com/apk/res/android'}, application: [{$: {'android:name': '.MainApplication'}, ...(metaData ? {'meta-data': metaData} : {})}]}};
}

function metaData(result) {
    return result.manifest.application[0]['meta-data'].map((entry) => entry.$);
}

async function apply(modResults) {
    const config = plugin({name: 'Yify', slug: 'yify'});
    const result = await config.mods.android.manifest({
        ...config,
        modResults,
        modRequest: {platform: 'android', modName: 'manifest', projectRoot, platformProjectRoot: path.join(projectRoot, 'android')},
    });
    return result.modResults;
}

test('app.json registers the plugin after expo-notifications, which brings Firebase Messaging in', () => {
    const app = require('../../app.json');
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
    assert.throws(() => disableMessagingAutoInit({manifest: {$: {}}}), /MainApplication|application/i);
});
