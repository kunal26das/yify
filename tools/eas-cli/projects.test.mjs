import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join, relative} from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const easRequire = createRequire(require.resolve('eas-cli/package.json'));
const configEntries = {
    'EAS CLI': easRequire.resolve('@expo/config'),
    '@expo/prebuild-config': createRequire(easRequire.resolve('@expo/prebuild-config')).resolve('@expo/config'),
};
const configPluginsEntries = {
    'EAS CLI': easRequire.resolve('@expo/config-plugins'),
    ...Object.fromEntries(Object.entries(configEntries).map(([consumer, entry]) => [`@expo/config under ${consumer}`, createRequire(entry).resolve('@expo/config-plugins')])),
};

function project(t, files) {
    const root = mkdtempSync(join(tmpdir(), 'eas-project-'));
    t.after(() => rmSync(root, {recursive: true, force: true}));
    for (const [path, contents] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), {recursive: true});
        writeFileSync(join(root, path), contents);
    }
    return root;
}

test('Xcode generates distinct project identifiers through its installed UUID dependency', () => {
    const project = createRequire(easRequire.resolve('@expo/config-plugins'))('xcode').project('compatibility.pbxproj');
    project.hash = {project: {objects: {}}};
    const ids = Array.from({length: 20}, () => project.generateUuid());
    for (const id of ids) assert.match(id, /^[0-9A-F]{24}$/);
    assert.equal(new Set(ids).size, ids.length);
});

test('EAS fingerprint comparison renders removed and added lines through its installed diff dependency', (t) => {
    const log = easRequire('eas-cli/build/log').default;
    const output = [];
    t.mock.method(log, 'log', (line) => output.push(line));
    const {abridgedDiff} = easRequire('eas-cli/build/fingerprint/diff');
    abridgedDiff('first\nold\nlast\n', 'first\nnew\nlast\n', 1);
    const plain = output.join('\n').replace(/\u001b\[[0-9;]*m/g, '');
    assert.match(plain, /@@ -1,3 \+1,3 @@/);
    assert.match(plain, /^-old$/m);
    assert.match(plain, /^\+new$/m);
    assert.match(plain, /^ last$/m);
});

test('every config-plugins copy under EAS finds iOS and Android project files through its overridden glob', async (t) => {
    const root = project(t, {
        'ios/App.xcodeproj/project.pbxproj': '',
        'ios/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme': '',
        'ios/App/Info.plist': '',
        'ios/App/App.entitlements': '',
        'ios/Pods/Pods.xcodeproj/project.pbxproj': '',
        'ios/Pods/Info.plist': '',
        'ios/Pods/Pods.entitlements': '',
        'android/app/src/main/java/com/example/app/MainActivity.kt': '',
    });
    const local = (path) => relative(root, path);
    for (const [consumer, entry] of Object.entries(configPluginsEntries)) {
        await t.test(consumer, async () => {
            const {IOSConfig, AndroidConfig} = require(entry);
            assert.deepEqual(IOSConfig.Paths.getAllXcodeProjectPaths(root).map(local), ['ios/App.xcodeproj']);
            assert.equal(local(IOSConfig.Paths.getPBXProjectPath(root)), 'ios/App.xcodeproj/project.pbxproj');
            assert.deepEqual(IOSConfig.BuildScheme.getSchemesFromXcodeproj(root), ['App']);
            assert.deepEqual(IOSConfig.Paths.getAllInfoPlistPaths(root).map(local), ['ios/App/Info.plist']);
            assert.deepEqual(IOSConfig.Paths.getAllEntitlementsPaths(root).map(local), ['ios/App/App.entitlements']);
            assert.equal(local((await AndroidConfig.Paths.getMainActivityAsync(root)).path), 'android/app/src/main/java/com/example/app/MainActivity.kt');
        });
    }
});

test('every Expo config copy under EAS detects native projects through its overridden glob', async (t) => {
    const packageJson = JSON.stringify({name: 'fixture', version: '1.0.0'});
    const managed = project(t, {'package.json': packageJson, 'ios/App/Info.plist': '', 'android/app/build.gradle.kts': ''});
    const ios = project(t, {'package.json': packageJson, 'ios/App.xcodeproj/project.pbxproj': ''});
    const android = project(t, {'package.json': packageJson, 'android/app/build.gradle': ''});
    for (const [consumer, entry] of Object.entries(configEntries)) {
        await t.test(consumer, () => {
            const {getDefaultTarget} = require(entry);
            assert.equal(getDefaultTarget(managed, {}), 'managed');
            assert.equal(getDefaultTarget(ios, {}), 'bare');
            assert.equal(getDefaultTarget(android, {}), 'bare');
        });
    }
});

test('EAS evaluates TypeScript app configs through sucrase, which loads glob only from its command line', (t) => {
    const prebuildConfig = createRequire(configEntries['@expo/prebuild-config']);
    const sucrase = dirname(prebuildConfig.resolve('sucrase/package.json'));
    const globImporters = readdirSync(sucrase, {recursive: true})
        .filter((file) => /\.[cm]?js$/.test(file) && !file.split('/').includes('node_modules'))
        .filter((file) => /require\(["']glob["']\)|from ["']glob["']/.test(readFileSync(join(sucrase, file), 'utf8')))
        .sort();
    assert.deepEqual(globImporters, ['dist/cli.js', 'dist/esm/cli.js']);
    const root = project(t, {
        'app.config.ts': "import type {ExpoConfig} from 'expo/config';\nconst name: string = 'Fixture';\nexport default ({config}: {config: ExpoConfig}): ExpoConfig => ({...config, name});\n",
    });
    const {evalConfig} = prebuildConfig('./evalConfig');
    const result = evalConfig(join(root, 'app.config.ts'), {config: {slug: 'fixture'}, projectRoot: root, staticConfigPath: null, packageJsonPath: null});
    assert.deepEqual(result.config, {slug: 'fixture', name: 'Fixture'});
    assert.equal(result.exportedObjectType, 'function');
});
