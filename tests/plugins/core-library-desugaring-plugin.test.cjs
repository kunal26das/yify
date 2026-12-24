const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {AndroidConfig} = require('@expo/config-plugins');
const {withBuildProperties} = require('expo-build-properties/app.plugin.js');
const withCoreLibraryDesugaring = require('../../plugins/withCoreLibraryDesugaring');
const {projectRoot, templateFile} = require('./expoTemplate.cjs');

const fixture = `plugins {
    id 'com.android.application'
}

android {
    namespace 'io.github.kunal26das.yify'
}

dependencies {
    implementation('com.facebook.react:react-android')
}
`;

async function apply(contents, language = 'groovy') {
    const config = withCoreLibraryDesugaring({name: 'Yify', slug: 'yify'});
    const result = await config.mods.android.appBuildGradle({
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

test('enables core library desugaring with the exact NIO library so java.nio.file resolves on API 24 and 25', async () => {
    const result = await apply(fixture);
    assert.match(result, /android \{\n {4}compileOptions \{\n {8}coreLibraryDesugaringEnabled true\n {4}\}\n\n {4}namespace/);
    assert.match(result, /dependencies \{\n {4}coreLibraryDesugaring\('com\.android\.tools:desugar_jdk_libs_nio:2\.1\.5'\)\n\n {4}implementation/);
    const reordered = result.replace('dependencies {\n', "dependencies {\n    constraints {\n        implementation('com.google.android.play:hsdp') {\n            version { strictly '2.2.0' }\n        }\n    }\n");
    assert.equal(await apply(reordered), reordered);
    assert.equal(await apply(result), result);
});

test('the registered plugin enables desugaring once in the Expo template and min SDK 24 reaches Gradle', async () => {
    const app = require('../../app.json');
    assert.ok(app.expo.plugins.includes('./plugins/withCoreLibraryDesugaring'));
    const contents = await apply(templateFile('android/app/build.gradle'));
    assert.equal((contents.match(/coreLibraryDesugaringEnabled true/g) ?? []).length, 1);
    assert.equal((contents.match(/desugar_jdk_libs_nio:2\.1\.5/g) ?? []).length, 1);
    assert.equal(await apply(contents), contents);
    const {android} = app.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties')[1];
    const config = withBuildProperties({name: 'Yify', slug: 'yify'}, {android});
    const result = await config.mods.android.gradleProperties({
        ...config,
        modRequest: {platform: 'android', modName: 'gradleProperties', projectRoot, platformProjectRoot: path.join(projectRoot, 'android')},
        modResults: AndroidConfig.Properties.parsePropertiesFile(templateFile('android/gradle.properties')),
    });
    const minSdk = result.modResults.filter((entry) => entry.type === 'property' && entry.key === 'android.minSdkVersion');
    assert.deepEqual(minSdk.map((entry) => entry.value), ['24']);
});

test('fails closed if the generated Gradle shape or a desugaring declaration changes', async () => {
    await assert.rejects(apply(fixture, 'kt'), /requires a Groovy app build.gradle/);
    await assert.rejects(apply(fixture.replace('android {', 'androidx {')), /exactly one android block/);
    await assert.rejects(apply(`${fixture}\nandroid {\n}\n`), /exactly one android block/);
    await assert.rejects(apply(fixture.replace('dependencies {', 'otherDependencies {')), /exactly one dependencies block/);
    await assert.rejects(apply(fixture.replace("    namespace", "    compileOptions {\n        sourceCompatibility JavaVersion.VERSION_17\n    }\n    namespace")), /existing Android compile options/);
    await assert.rejects(apply(fixture.replace("    implementation(", "    coreLibraryDesugaring('com.android.tools:desugar_jdk_libs:2.1.5')\n    implementation(")), /existing core library desugaring/);
    const enabled = await apply(fixture);
    await assert.rejects(apply(enabled.replace('desugar_jdk_libs_nio:2.1.5', 'desugar_jdk_libs_nio:2.1.4')), /existing core library desugaring/);
    await assert.rejects(apply(enabled.replace('coreLibraryDesugaringEnabled true', 'coreLibraryDesugaringEnabled false')), /existing core library desugaring/);
    await assert.rejects(apply(`${enabled}\ndependencies {\n}\n`), /exactly one dependencies block/);
});
