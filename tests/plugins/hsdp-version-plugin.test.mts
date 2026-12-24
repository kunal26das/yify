import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {test} from 'node:test';
import type {AndroidConfig, ExportedConfig} from '@expo/config-plugins';
import withHsdpVersion from '../../plugins/withHsdpVersion.mts';
import {projectRoot, templateFile} from './expoTemplate.mts';
import type {ModFixture, ProjectFileFixture} from './expoTemplate.mts';

const require = createRequire(import.meta.url);

const fixture = `plugins {
    id 'com.android.application'
}

dependencies {
    implementation('com.facebook.react:react-android')
}
`;

async function apply(contents: string, language = 'groovy'): Promise<string> {
    const config: ExportedConfig = withHsdpVersion({name: 'Yify', slug: 'yify'});
    const result = await (config.mods!.android!.appBuildGradle! as ModFixture<AndroidConfig.Paths.GradleProjectFile, ProjectFileFixture>)({
        ...config,
        modRequest: {
            platform: 'android',
            modName: 'appBuildGradle',
            projectRoot,
            platformProjectRoot: path.join(projectRoot, 'android'),
        },
        modResults: {language, contents},
    });
    return result.modResults.contents;
}

test('pins the HSDP transitive dependency strictly to the shim crash fix', async () => {
    const result = await apply(fixture);
    assert.match(result, /implementation\('com\.google\.android\.play:hsdp'\) \{\s+version \{ strictly '2\.2\.0' \}\s+\}/);
    assert.match(result, /implementation\('com\.facebook\.react:react-android'\)/);
    assert.equal(await apply(result), result);
});

test('the registered plugin pins HSDP once in the Expo template build.gradle', async () => {
    const app: typeof import('../../app.json') = require('../../app.json');
    assert.ok(app.expo.plugins.includes('./plugins/withHsdpVersion'));
    const contents = await apply(templateFile('android/app/build.gradle'));
    assert.equal((contents.match(/com\.google\.android\.play:hsdp/g) ?? []).length, 1);
    assert.match(contents, /implementation\('com\.google\.android\.play:hsdp'\) \{\s+version \{ strictly '2\.2\.0' \}\s+\}/);
    assert.equal(await apply(contents), contents);
});

test('fails closed if the generated Gradle shape or an HSDP declaration changes', async () => {
    await assert.rejects(apply(fixture.replace('dependencies {', 'otherDependencies {')), /exactly one dependencies block/);
    await assert.rejects(apply(`${fixture}\ndependencies {\n}\n`), /exactly one dependencies block/);
    await assert.rejects(apply(fixture.replace("implementation('com.facebook.react:react-android')", "implementation('com.google.android.play:hsdp:2.0.1')")), /existing HSDP dependency/);
    const pinned = await apply(fixture);
    const pinBlock = pinned.slice(pinned.indexOf('    constraints {'), pinned.indexOf("    implementation('com.facebook.react:react-android')"));
    await assert.rejects(apply(pinned.replace(pinBlock, `${pinBlock}${pinBlock}`)), /existing HSDP dependency/);
    await assert.rejects(apply(`${pinned}\nimplementation('com.google.android.play:hsdp:2.0.1')\n`), /existing HSDP dependency/);
    await assert.rejects(apply(pinned.replace('dependencies {\n', 'dependencies {\n    implementation("com.google.android.play:hsdp:2.0.1")\n')), /existing HSDP dependency/);
    await assert.rejects(apply(pinned.replace('dependencies {\n', 'dependencies {\n    implementation("com.google.android.play:hsdp:2.2.0")\n')), /existing HSDP dependency/);
    await assert.rejects(apply(fixture, 'kt'), /requires a Groovy app build.gradle/);
});
