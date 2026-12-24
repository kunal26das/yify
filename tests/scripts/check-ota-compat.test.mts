import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {fileURLToPath} from 'node:url';
import {checkOtaCompat, configFiles, describe, NATIVE_PACKAGE_SECTIONS, releaseTag} from '../../scripts/check-ota-compat.mts';
import type {Environment} from '../setup/clockShift.mts';

interface WrapperOptions {
    locked?: boolean;
    globalEas?: boolean;
    isolated?: boolean;
}

interface WrapperRun {
    status: number | null;
    stderr: string;
    via: string | null;
    eas: string[] | null;
    privacy: boolean;
}

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const gitEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};
const PACKAGE = {
    name: 'fixture',
    version: '2.0.0',
    versionCode: 116,
    private: true,
    workspaces: ['tooling'],
    scripts: {test: 'node --test'},
    dependencies: {expo: '58.1.0', 'react-native': '0.88.1'},
    devDependencies: {typescript: '7.0.2'},
    resolutions: {'expo-modules-core': '58.2.0'},
    expo: {install: {exclude: ['typescript']}, autolinking: {android: {buildFromSource: ['.*']}}},
};
const APP_JSON = {
    expo: {
        slug: 'fixture',
        icon: './assets/images/icon.png',
        ios: {googleServicesFile: './config/ios/GoogleService-Info.plist'},
        web: {favicon: './assets/images/favicon.png'},
        plugins: [['expo-font', {fonts: ['./src/core/ui/icons/YifyIcons.ttf', './node_modules/fixture-font/Font.ttf']}], './plugins/withFixture'],
    },
};
const APP_CONFIG = [
    'const base = require(\'./app.json\');',
    'const brand = require(\'./config/brand.json\');',
    'const redirects = require(\'./config/legacy-redirects.json\');',
    'module.exports = {...base, expo: {...base.expo, name: brand.appName, extra: {redirects},',
    '    android: {googleServicesFile: \'./config/android/google-services.json\', adaptiveIcon: {backgroundColor: brand.androidIconBackground}}}};',
    '',
].join('\n');
const FONT = Buffer.from([0, 1, 0, 0, 0, 12, 0, 128]);
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function git(cwd: string, ...args: string[]): string {
    return execFileSync('git', args, {cwd, encoding: 'utf8', env: gitEnv});
}

function write(cwd: string, file: string, contents: string | Buffer): void {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), {recursive: true});
    fs.writeFileSync(path.join(cwd, file), contents);
}

function writePackage(cwd: string, pkg: Record<string, unknown>): void {
    write(cwd, 'package.json', `${JSON.stringify(pkg, null, 2)}\n`);
}

function commit(cwd: string, message: string): void {
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-q', '-m', message);
}

function fixture(t: TestContext, {tag = true}: {tag?: boolean} = {}): string {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-ota-'));
    t.after(() => fs.rmSync(cwd, {recursive: true, force: true}));
    git(cwd, 'init', '-q', '-b', 'main');
    writePackage(cwd, PACKAGE);
    write(cwd, 'yarn.lock', 'expo@58.1.0:\n  version "58.1.0"\n');
    write(cwd, 'app.json', `${JSON.stringify(APP_JSON, null, 2)}\n`);
    write(cwd, 'app.config.js', APP_CONFIG);
    write(cwd, 'plugins/withFixture.js', 'module.exports = (config) => config;\n');
    write(cwd, 'patches/expo-native/manifest.json', '{"files": []}\n');
    write(cwd, 'config/brand.json', '{"appName": "Fixture", "androidIconBackground": "#C8F03C"}\n');
    write(cwd, 'config/legacy-redirects.json', '[{"source": "/movies", "destination": "/search"}]\n');
    write(cwd, 'config/android/google-services.json', '{"project_info": {"project_number": "1"}}\n');
    write(cwd, 'config/ios/GoogleService-Info.plist', '<plist version="1.0"><dict/></plist>\n');
    write(cwd, 'sentry.options.json', '{"dsn": "https://key@example.invalid/1", "enableNdk": true}\n');
    write(cwd, 'firebase.json', '{"react-native": {"analytics_auto_collection_enabled": false}}\n');
    write(cwd, 'src/core/ui/icons/YifyIcons.ttf', FONT);
    write(cwd, 'assets/images/icon.png', PNG);
    write(cwd, 'assets/images/favicon.png', PNG);
    write(cwd, 'assets/images/unreferenced.png', PNG);
    write(cwd, 'src/screen.ts', 'export const title = 1;\n');
    write(cwd, 'android/app/build.gradle', 'android {}\n');
    write(cwd, '.gitignore', 'android/app/build/\nnode_modules/\n');
    commit(cwd, 'Release 2.0.0');
    if (tag) git(cwd, 'tag', releaseTag('2.0.0'));
    return cwd;
}

test('a missing release tag refuses and names the tagging command', (t) => {
    const cwd = fixture(t, {tag: false});
    const result = checkOtaCompat({cwd});
    assert.equal(result.ok, false);
    assert.equal(result.missingTag, true);
    assert.equal(result.tag, 'android-v2.0.0');
    assert.match(describe(result), /git tag android-v2\.0\.0 <sha> && git push origin android-v2\.0\.0/);
});

test('an unchanged tree and JavaScript-only commits are compatible', (t) => {
    const cwd = fixture(t);
    assert.deepEqual(checkOtaCompat({cwd}), {ok: true, version: '2.0.0', tag: 'android-v2.0.0', differences: [], missingTag: false});
    write(cwd, 'src/screen.ts', 'export const title = 2;\n');
    writePackage(cwd, {...PACKAGE, scripts: {test: 'node --test --watch'}, versionCode: 117});
    commit(cwd, 'JavaScript only');
    assert.equal(checkOtaCompat({cwd}).ok, true);
});

test('every native input path blocks an update and is listed', (t) => {
    const edits: [string, string | Buffer][] = [
        ['yarn.lock', 'expo@58.1.1:\n  version "58.1.1"\n'],
        ['app.json', '{"expo": {"slug": "fixture", "scheme": "x"}}\n'],
        ['app.config.js', 'module.exports = {...require(\'./app.json\')};\n'],
        ['plugins/withFixture.js', 'module.exports = (config) => ({...config});\n'],
        ['plugins/withNew.js', 'module.exports = (config) => config;\n'],
        ['patches/expo-native/manifest.json', '{"files": [{"package": "x"}]}\n'],
        ['config/brand.json', '{"appName": "Fixture", "androidIconBackground": "#000000"}\n'],
        ['config/android/google-services.json', '{"project_info": {"project_number": "2"}}\n'],
        ['sentry.options.json', '{"dsn": "https://key@example.invalid/1", "enableNdk": false}\n'],
        ['firebase.json', '{"react-native": {"analytics_auto_collection_enabled": true}}\n'],
        ['src/core/ui/icons/YifyIcons.ttf', Buffer.concat([FONT, Buffer.from([0])])],
        ['assets/images/icon.png', Buffer.concat([PNG, Buffer.from([0])])],
        ['android/app/build.gradle', 'android { compileSdk 37 }\n'],
    ];
    for (const [file, contents] of edits) {
        const cwd = fixture(t);
        write(cwd, file, contents);
        commit(cwd, `Change ${file}`);
        const result = checkOtaCompat({cwd});
        assert.equal(result.ok, false, file);
        assert.deepEqual(result.differences, [file]);
        assert.match(describe(result), new RegExp(`native inputs changed since android-v2\\.0\\.0\\.\\n  ${file.replaceAll('.', '\\.')}`));
    }
});

test('the files the Expo config embeds join the native inputs, without web, iOS or node_modules paths', (t) => {
    const cwd = fixture(t);
    assert.deepEqual(configFiles(cwd), ['assets/images/icon.png', 'config/android/google-services.json', 'plugins/withFixture', 'src/core/ui/icons/YifyIcons.ttf']);
});

test('an icon font, brand colour and Firebase config change refuse an update together', (t) => {
    const cwd = fixture(t);
    fs.appendFileSync(path.join(cwd, 'src/core/ui/icons/YifyIcons.ttf'), Buffer.from([0]));
    write(cwd, 'config/brand.json', '{"appName": "Fixture", "androidIconBackground": "#000000"}\n');
    write(cwd, 'config/android/google-services.json', '{"project_info": {"project_number": "2"}}\n');
    const result = checkOtaCompat({cwd});
    assert.equal(result.ok, false);
    assert.deepEqual(result.differences, ['config/android/google-services.json', 'config/brand.json', 'src/core/ui/icons/YifyIcons.ttf']);
});

test('web-only, iOS-only and unreferenced files stay compatible', (t) => {
    const cwd = fixture(t);
    write(cwd, 'config/legacy-redirects.json', '[{"source": "/movies", "destination": "/"}]\n');
    write(cwd, 'config/ios/GoogleService-Info.plist', '<plist version="1.0"><dict><key>A</key></dict></plist>\n');
    write(cwd, 'assets/images/favicon.png', Buffer.concat([PNG, Buffer.from([1])]));
    write(cwd, 'assets/images/unreferenced.png', Buffer.concat([PNG, Buffer.from([2])]));
    commit(cwd, 'Web and iOS only');
    assert.equal(checkOtaCompat({cwd}).ok, true);
});

test('an Expo config that cannot be read fails closed', (t) => {
    const cwd = fixture(t);
    write(cwd, 'app.config.js', 'throw new Error(\'broken config\');\n');
    assert.throws(() => checkOtaCompat({cwd}), /Cannot read the files the Expo config embeds, so native changes cannot be ruled out: Error: broken config/);
});

test('the repository config feeds its icon fonts, launcher icons, splash images and Firebase file to the guard', () => {
    const files = configFiles(repository);
    for (const file of [
        'src/core/ui/icons/YifyIcons.ttf',
        'src/core/ui/icons/YifyIconsFilled.ttf',
        'assets/images/icon.png',
        'assets/images/android-icon-foreground.png',
        'assets/images/android-icon-monochrome.png',
        'assets/images/splash-icon.png',
        'assets/images/splash-icon-dark.png',
        'config/android/google-services.json',
    ]) {
        assert.ok(files.includes(file), file);
        assert.ok(fs.existsSync(path.join(repository, file)), file);
    }
    assert.equal(files.includes('assets/images/favicon.png'), false);
    assert.equal(files.some((file) => file.startsWith('node_modules/') || file.startsWith('config/ios/')), false);
});

test('package.json native sections block an update while key order and other fields do not', (t) => {
    const changes = {
        dependencies: {...PACKAGE.dependencies, 'expo-image': '58.0.19'},
        devDependencies: {typescript: '7.0.3'},
        resolutions: {'expo-modules-core': '58.2.1'},
        workspaces: ['tooling', 'other'],
        expo: {...PACKAGE.expo, install: {exclude: []}},
    };
    assert.deepEqual(Object.keys(changes), NATIVE_PACKAGE_SECTIONS);
    for (const [section, value] of Object.entries(changes)) {
        const cwd = fixture(t);
        writePackage(cwd, {...PACKAGE, [section]: value});
        commit(cwd, `Change ${section}`);
        assert.deepEqual(checkOtaCompat({cwd}).differences, [`package.json ${section}`]);
    }
    const cwd = fixture(t);
    writePackage(cwd, {...PACKAGE, dependencies: {'react-native': '0.88.1', expo: '58.1.0'}});
    commit(cwd, 'Reorder');
    assert.equal(checkOtaCompat({cwd}).ok, true);
});

test('uncommitted and untracked native files count, ignored build output does not', (t) => {
    const cwd = fixture(t);
    write(cwd, 'android/app/build/generated.txt', 'ignored\n');
    assert.equal(checkOtaCompat({cwd}).ok, true);
    write(cwd, 'app.json', '{"expo": {"slug": "changed"}}\n');
    write(cwd, 'plugins/withUntracked.js', 'module.exports = (config) => config;\n');
    assert.deepEqual(checkOtaCompat({cwd}).differences, ['app.json', 'plugins/withUntracked.js']);
});

test('android/ counts only while it is tracked', (t) => {
    const cwd = fixture(t);
    git(cwd, 'rm', '-r', '-q', '--cached', 'android');
    write(cwd, '.gitignore', '/android\nnode_modules/\n');
    commit(cwd, 'Continuous native generation');
    git(cwd, 'tag', '-f', releaseTag('2.0.0'));
    write(cwd, 'android/app/build.gradle', 'android { compileSdk 99 }\n');
    assert.equal(checkOtaCompat({cwd}).ok, true);
});

test('a version bump needs its own release tag', (t) => {
    const cwd = fixture(t);
    writePackage(cwd, {...PACKAGE, version: '2.0.1', versionCode: 117});
    commit(cwd, 'Bump');
    const result = checkOtaCompat({cwd});
    assert.equal(result.missingTag, true);
    assert.equal(result.tag, 'android-v2.0.1');
});

const easStub = (via: string): string => `#!/bin/sh\nprintf '%s\\n' ${via} "$@" > "$EAS_LOG"\n`;

function wrapper(t: TestContext, cwd: string, {locked = true, globalEas = false, isolated = false}: WrapperOptions = {}): (args: string[], extra?: Environment) => WrapperRun {
    write(cwd, 'scripts/eas.sh', fs.readFileSync(path.join(repository, 'scripts/eas.sh'), 'utf8'));
    write(cwd, 'scripts/check-ota-compat.mts', fs.readFileSync(path.join(repository, 'scripts/check-ota-compat.mts'), 'utf8'));
    write(cwd, 'scripts/check-live-privacy.mts', [
        `export {requiresLivePrivacyCheck} from ${JSON.stringify(path.join(repository, 'scripts/check-live-privacy.mts'))};`,
        'import fs from \'node:fs\';',
        'export async function checkLivePrivacy() {',
        '  fs.appendFileSync(process.env.PRIVACY_LOG, \'checked\\n\');',
        '  if (process.env.PRIVACY_FAILS) throw new Error(\'Live privacy check failed\');',
        '}',
        '',
    ].join('\n'));
    commit(cwd, 'Wrapper');
    git(cwd, 'tag', '-f', releaseTag('2.0.0'));
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-ota-bin-'));
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-ota-home-'));
    t.after(() => {
        fs.rmSync(bin, {recursive: true, force: true});
        fs.rmSync(home, {recursive: true, force: true});
    });
    if (locked) {
        write(cwd, 'tools/eas-cli/node_modules/.bin/eas', easStub('locked'));
        fs.chmodSync(path.join(cwd, 'tools/eas-cli/node_modules/.bin/eas'), 0o755);
    }
    if (globalEas) {
        write(bin, 'eas', easStub('global'));
        fs.chmodSync(path.join(bin, 'eas'), 0o755);
    }
    if (isolated) fs.symlinkSync(process.execPath, path.join(bin, 'node'));
    const easLog = path.join(bin, 'eas.log');
    const privacyLog = path.join(bin, 'privacy.log');
    return (args, extra = {}) => {
        fs.rmSync(easLog, {force: true});
        fs.rmSync(privacyLog, {force: true});
        const env: NodeJS.ProcessEnv = {...gitEnv, HOME: home, PATH: isolated ? [bin, '/usr/bin', '/bin'].join(path.delimiter) : `${bin}${path.delimiter}${process.env.PATH}`, EAS_LOG: easLog, PRIVACY_LOG: privacyLog, ...extra};
        delete env.EXPO_TOKEN;
        const run = spawnSync('bash', ['scripts/eas.sh', ...args], {cwd, env, encoding: 'utf8'});
        const lines = fs.existsSync(easLog) ? fs.readFileSync(easLog, 'utf8').trim().split('\n') : null;
        return {
            status: run.status,
            stderr: run.stderr,
            via: lines?.[0] ?? null,
            eas: lines?.slice(1) ?? null,
            privacy: fs.existsSync(privacyLog),
        };
    };
}

test('eas.sh runs the OTA guard before update and never reaches eas-cli when it fails', (t) => {
    const cwd = fixture(t);
    const eas = wrapper(t, cwd);
    const clean = eas(['update', '--channel', 'Production', '--platform', 'android']);
    assert.equal(clean.status, 0, clean.stderr);
    assert.deepEqual(clean.eas, ['update', '--channel', 'Production', '--platform', 'android']);
    assert.equal(clean.via, 'locked');
    write(cwd, 'plugins/withFixture.js', 'module.exports = (config) => ({...config, changed: true});\n');
    const blocked = eas(['update', '--channel', 'Production']);
    assert.notEqual(blocked.status, 0);
    assert.equal(blocked.eas, null);
    assert.match(blocked.stderr, /Refusing to publish an update for runtime 2\.0\.0[\s\S]*plugins\/withFixture\.js/);
    write(cwd, 'plugins/withFixture.js', 'module.exports = (config) => config;\n');
    write(cwd, 'app.config.js', 'throw new Error(\'broken config\');\n');
    const unreadable = eas(['update', '--channel', 'Production']);
    assert.notEqual(unreadable.status, 0);
    assert.equal(unreadable.eas, null);
    assert.match(unreadable.stderr, /Cannot read the files the Expo config embeds/);
    const help = eas(['update', '--help']);
    assert.equal(help.status, 0, help.stderr);
    assert.deepEqual(help.eas, ['update', '--help']);
    const build = eas(['build', '--platform', 'android', '--profile', 'preview']);
    assert.equal(build.status, 0, build.stderr);
    assert.equal(build.privacy, false);
});

test('eas.sh runs the live privacy preflight before production builds and submissions', (t) => {
    const cwd = fixture(t);
    const eas = wrapper(t, cwd);
    for (const args of [['build', '--platform', 'android', '--profile', 'production'], ['submit', '--platform', 'android', '--id', 'build-id']]) {
        const passed = eas(args);
        assert.equal(passed.status, 0, passed.stderr);
        assert.equal(passed.privacy, true);
        assert.deepEqual(passed.eas, args);
        const failed = eas(args, {PRIVACY_FAILS: '1'});
        assert.notEqual(failed.status, 0);
        assert.equal(failed.eas, null);
        assert.match(failed.stderr, /Live privacy check failed/);
    }
    const development = eas(['build', '--platform', 'android', '--profile', 'development']);
    assert.equal(development.privacy, false);
    assert.equal(development.status, 0, development.stderr);
});

test('eas.sh falls back to an eas on PATH only without the locked CLI, and otherwise stops before any check', (t) => {
    const args = ['build', '--platform', 'android', '--profile', 'production'];
    const both = wrapper(t, fixture(t), {globalEas: true})(args);
    assert.equal(both.status, 0, both.stderr);
    assert.equal(both.via, 'locked');
    const fallback = wrapper(t, fixture(t), {locked: false, globalEas: true, isolated: true})(args);
    assert.equal(fallback.status, 0, fallback.stderr);
    assert.equal(fallback.via, 'global');
    assert.deepEqual(fallback.eas, args);
    const missing = wrapper(t, fixture(t), {locked: false, isolated: true})(args);
    assert.equal(missing.status, 1);
    assert.equal(missing.eas, null);
    assert.equal(missing.privacy, false);
    assert.match(missing.stderr, /eas-cli is not installed\. Run: yarn --cwd tools\/eas-cli install --frozen-lockfile/);
});

test('the repository wrapper keeps the token lookup and runs the locked eas-cli', () => {
    const script = fs.readFileSync(path.join(repository, 'scripts/eas.sh'), 'utf8');
    assert.match(script, /^#!\/usr\/bin\/env bash\nset -euo pipefail\n/);
    assert.match(script, /\$HOME\/\.yify-release\.json/);
    assert.match(script, /node scripts\/check-ota-compat\.mts/);
    assert.match(script, /^EAS_BIN="\$ROOT\/tools\/eas-cli\/node_modules\/\.bin\/eas"$/m);
    assert.match(script, /exec "\$EAS_BIN" "\$@"\n$/);
    assert.doesNotMatch(script, /npx/);
    const pkg: {scripts: Record<string, string>} = JSON.parse(fs.readFileSync(path.join(repository, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts['update:android'].startsWith('bash scripts/eas.sh update '), true);
    const locked: {dependencies: Record<string, string>} = JSON.parse(fs.readFileSync(path.join(repository, 'tools/eas-cli/package.json'), 'utf8'));
    const version = locked.dependencies['eas-cli'];
    assert.match(version, /^\d+\.\d+\.\d+$/);
    const required: string = JSON.parse(fs.readFileSync(path.join(repository, 'eas.json'), 'utf8')).cli.version;
    const semver: {satisfies: (version: string, range: string) => boolean} = createRequire(path.join(repository, 'package.json'))('semver');
    assert.equal(semver.satisfies(version, required), true, `eas.json requires ${required}`);
});
