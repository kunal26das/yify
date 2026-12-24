import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {ExportedConfig} from '@expo/config-plugins';
import app from '../../app.json' with {type: 'json'};
import {projectRoot, templateFile} from './expoTemplate.mts';
import type {ModFixture, ModRequestFixture} from './expoTemplate.mts';

const require = createRequire(import.meta.url);
const {withBuildProperties}: typeof import('expo-build-properties') = require('expo-build-properties/app.plugin.js');

interface AppBuildProperties {
    android: {enableProguardInReleaseBuilds: boolean; extraProguardRules: string};
}

const KEEP_RULES = [
    '-keep class expo.modules.ExpoModulesV2ModuleList { *; }',
    '-keep class * extends io.github.expo.modules.v2.Module { *; }',
    '-keep class io.github.expo.kolibri.** { *; }',
    '-keep class io.github.expo.modules.v2.** { *; }',
];
const {android} = app.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties')![1] as AppBuildProperties;
const read = (file: string): string => fs.readFileSync(path.join(projectRoot, file), 'utf8');

async function generatedRules(t: TestContext): Promise<string[]> {
    const platformProjectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-proguard-'));
    t.after(() => fs.rmSync(platformProjectRoot, {recursive: true, force: true}));
    const file = path.join(platformProjectRoot, 'app/proguard-rules.pro');
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, templateFile('android/app/proguard-rules.pro'));
    const config: ExportedConfig = withBuildProperties({name: 'Yify', slug: 'yify'}, {android});
    const modRequest: ModRequestFixture = {platform: 'android', modName: 'dangerous', projectRoot, platformProjectRoot};
    await (config.mods!.android!.dangerous! as ModFixture<unknown, Record<string, never>>)({...config, modRequest, modResults: {}});
    const first = fs.readFileSync(file, 'utf8');
    await ((withBuildProperties({name: 'Yify', slug: 'yify'}, {android}) as ExportedConfig).mods!.android!.dangerous! as ModFixture<unknown, Record<string, never>>)({...config, modRequest, modResults: {}});
    assert.equal(fs.readFileSync(file, 'utf8'), first);
    return first.split('\n');
}

test('expo-modules-core loads the Expo Modules v2 registry and its modules by reflection', () => {
    const host = read('node_modules/expo-modules-core/android/src/main/java/expo/modules/v2/ExpoModulesV2Host.kt');
    assert.match(host, /const val GENERATED_PROVIDER_CLASS = "expo\.modules\.ExpoModulesV2ModuleList"/);
    assert.match(host, /Class\.forName\(GENERATED_PROVIDER_CLASS\)/);
    assert.match(host, /^import io\.github\.expo\.modules\.v2\.Module$/m);
    assert.match(host, /moduleClass\.getDeclaredConstructor\(\)/);
    assert.match(read('node_modules/expo-modules-core/android/build.gradle'), /implementation\("io\.github\.expo\.kolibri:kolibri-android"\)/);
    assert.match(read('node_modules/expo-haptics/android/src/main/java/expo/modules/haptics/HapticsModule.kt'), /@ExpoModule\("ExpoHaptics"\)\nclass HapticsModule : Module\(\)/);
});

test('release R8 keeps the reflected registry, the v2 modules and their runtime after prebuild', async (t) => {
    assert.equal(android.enableProguardInReleaseBuilds, true);
    const source = android.extraProguardRules.split('\n');
    const generated = await generatedRules(t);
    for (const rule of KEEP_RULES) {
        assert.ok(source.includes(rule), `app.json is missing ${rule}`);
        assert.equal(generated.filter((line) => line === rule).length, 1, `the generated proguard-rules.pro is missing ${rule}`);
    }
    assert.ok(generated.includes('-keepattributes SourceFile,LineNumberTable'));
});
