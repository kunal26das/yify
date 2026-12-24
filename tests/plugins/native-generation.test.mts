import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import type {AndroidConfig} from '@expo/config-plugins';
import app from '../../app.json' with {type: 'json'};
import brand from '../../config/brand.json' with {type: 'json'};
import pkg from '../../package.json' with {type: 'json'};
import {projectRoot, templateFile} from './expoTemplate.mts';

interface IntrospectedAndroid {
    manifest: AndroidConfig.Manifest.AndroidManifest;
    strings: AndroidConfig.Resources.ResourceXML;
    colors: AndroidConfig.Resources.ResourceXML;
    gradleProperties: AndroidConfig.Properties.PropertiesItem[];
}

const require = createRequire(import.meta.url);

const KEPT_PERMISSIONS = ['android.permission.INTERNET', 'android.permission.VIBRATE'];

function introspect(): IntrospectedAndroid {
    const cli = require.resolve('expo/bin/cli', {paths: [projectRoot]});
    const result = spawnSync(process.execPath, [cli, 'config', '--type', 'introspect', '--json'], {
        cwd: projectRoot,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        env: {...process.env, EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1'},
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout)._internal.modResults.android;
}

const generated = introspect();
const manifest = generated.manifest.manifest;
const application = manifest.application![0];
const mainActivity = application.activity!.find((activity) => activity.$['android:name'] === '.MainActivity');
const templateProperties = templateFile('android/gradle.properties').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#') && line.includes('=')).map((line): [string, string] => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]);
const properties = Object.fromEntries([...templateProperties, ...generated.gradleProperties.filter((entry) => entry.type === 'property').map((entry): [string, string] => [entry.key, entry.value])]);

test('the generated strings carry the package version as the update runtime', () => {
    const strings = generated.strings.resources.string!;
    assert.deepEqual(strings.filter((entry) => entry.$.name === 'expo_runtime_version').map((entry) => entry._), [pkg.version]);
});

test('the generated manifest removes every blocked permission and requests only the kept ones', () => {
    const permissions = manifest['uses-permission']!.map((entry) => entry.$);
    const removed = permissions.filter((entry) => entry['tools:node'] === 'remove').map((entry) => entry['android:name']);
    const requested = permissions.filter((entry) => entry['tools:node'] !== 'remove').map((entry) => entry['android:name']);
    assert.deepEqual([...removed].sort(), [...app.expo.android.blockedPermissions].sort());
    assert.deepEqual([...requested].sort(), KEPT_PERMISSIONS);
});

test('only the notification permission is unblocked for alerts; badges and push registration stay removed', () => {
    const blocked = app.expo.android.blockedPermissions;
    assert.equal(blocked.includes('android.permission.POST_NOTIFICATIONS'), false);
    for (const permission of ['android.permission.READ_APP_BADGE', 'com.google.android.c2dm.permission.RECEIVE', 'com.sec.android.provider.badge.permission.WRITE', 'me.everything.badger.permission.BADGE_COUNT_WRITE']) {
        assert.ok(blocked.includes(permission), permission);
    }
    const fs: typeof import('node:fs') = require('node:fs');
    const expoNotifications = fs.readFileSync(require.resolve('expo-notifications/android/src/main/AndroidManifest.xml', {paths: [projectRoot]}), 'utf8');
    assert.match(expoNotifications, /android\.permission\.POST_NOTIFICATIONS/);
});

test('Firebase Messaging auto-init is off, so launching the app creates no push token', () => {
    const metaData = application['meta-data']!.filter((entry) => entry.$['android:name'] === 'firebase_messaging_auto_init_enabled').map((entry) => entry.$['android:value']);
    assert.deepEqual(metaData, ['false']);
});

test('notifications default to the brand icon and colour and leave channels to the app', () => {
    const metaData = Object.fromEntries(application['meta-data']!.map((entry): [string, string | undefined] => [entry.$['android:name'], entry.$['android:resource'] ?? entry.$['android:value']]));
    for (const prefix of ['expo.modules.notifications', 'com.google.firebase.messaging']) {
        assert.equal(metaData[`${prefix}.default_notification_icon`], '@drawable/notification_icon');
        assert.equal(metaData[`${prefix}.default_notification_color`], '@color/notification_icon_color');
    }
    assert.equal(Object.hasOwn(metaData, 'com.google.firebase.messaging.default_notification_channel_id'), false);
    assert.equal(Object.hasOwn(metaData, 'expo.modules.notifications.large_notification_icon'), false);
    const colors = generated.colors.resources.color!.filter((entry) => entry.$.name === 'notification_icon_color');
    assert.deepEqual(colors.map((entry) => entry._), [brand.androidIconBackground]);
});

test('the application opts into predictive back and keeps GWP-ASan', () => {
    assert.equal(application.$['android:enableOnBackInvokedCallback'], 'true');
    assert.equal(application.$['android:gwpAsanMode'], 'always');
});

test('one verified App Links filter covers the yify.expo.app paths of app.json', () => {
    const verified = mainActivity!['intent-filter']!.filter((filter) => filter.$?.['android:autoVerify'] === 'true');
    assert.equal(verified.length, 1);
    const [filter] = verified;
    assert.deepEqual(filter.action!.map((entry) => entry.$['android:name']), ['android.intent.action.VIEW']);
    assert.deepEqual(filter.category!.map((entry) => entry.$['android:name']).sort(), ['android.intent.category.BROWSABLE', 'android.intent.category.DEFAULT']);
    const expected = app.expo.android.intentFilters[0].data.map((entry) => `${entry.scheme}://${entry.host}${entry.pathPrefix}`);
    assert.deepEqual(filter.data!.map((entry) => `${entry.$['android:scheme']}://${entry.$['android:host']}${entry.$['android:pathPrefix']}`), expected);
    assert.ok(expected.every((url) => url.startsWith('https://yify.expo.app/')));
});

test('App Links open titles, search, Plus and the v1 movie and show paths, and no person pages', () => {
    const [filter] = mainActivity!['intent-filter']!.filter((entry) => entry.$?.['android:autoVerify'] === 'true');
    const prefixes = filter.data!.map((entry) => entry.$['android:pathPrefix']);
    assert.deepEqual(prefixes, ['/title', '/search', '/plus', '/movie', '/show']);
    assert.ok(['/movie/12', '/movies', '/show/tt0944947', '/shows'].every((route) => prefixes.some((prefix) => route.startsWith(prefix!))));
    assert.equal(prefixes.some((prefix) => '/person/1'.startsWith(prefix!)), false);
});

test('release builds minify, shrink and package native libraries uncompressed from min SDK 24', () => {
    assert.equal(properties['android.enableMinifyInReleaseBuilds'], 'true');
    assert.equal(properties['android.enableShrinkResourcesInReleaseBuilds'], 'true');
    assert.equal(properties['android.minSdkVersion'], '24');
    assert.equal(properties['expo.useLegacyPackaging'], 'false');
    assert.equal(JSON.stringify(app).includes('useLegacyPackaging'), false);
});
