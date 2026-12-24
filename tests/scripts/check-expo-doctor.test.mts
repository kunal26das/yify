import {test} from 'node:test';
import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {SpawnSyncOptionsWithStringEncoding} from 'node:child_process';
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import type {DependencyCheckRun, DependencyFinding, DependencyPolicy, InstalledSdk, ReviewedDeviation} from '../../scripts/check-expo-doctor.mts';

interface CommittedPackage {
    scripts: Record<string, string>;
    expo: {install?: unknown};
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
}

interface SdkReview {
    policy: DependencyPolicy;
    installedSdk: InstalledSdk;
}

interface SpawnCall {
    command: string;
    args: string[];
    options: SpawnSyncOptionsWithStringEncoding;
}

interface CheckOutput {
    logs: string[];
    warnings: string[];
    done?: Promise<void>;
}

const require = createRequire(import.meta.url);
const helpers = import('../../scripts/check-expo-doctor.mts');
const pins = import('../../scripts/check-dependency-pins.mts');

const repository = join(import.meta.dirname, '../..');
const dependency: DependencyFinding = {packageName: 'react', actualVersion: '19.3.0', expectedVersionOrRange: '19.2.3'};
const policy: DependencyPolicy = {sdkVersion: '57.0.0', packages: {react: {version: '19.3.0', expected: '19.2.3', reason: 'Match React DOM.'}}};
const expoVersion = '58.0.0-preview.6';
const expoPolicy: ReviewedDeviation = {version: expoVersion, expected: '~58.0.0-preview.7', reason: 'Keep validated native runtime.'};
const REVIEWED = ['expo', '@sentry/react-native', 'react', 'react-dom', 'react-native-gesture-handler', 'react-native-reanimated', 'react-native-worklets', '@babel/core', 'typescript'];

function sdkReview(packages: Record<string, ReviewedDeviation> = {}, bundledNativeModules: Record<string, string> = {}, installedVersions: Record<string, string> = {}): SdkReview {
    return {
        policy: {sdkVersion: '58.0.0', packages: {expo: expoPolicy, ...packages}},
        installedSdk: {
            expoVersion,
            bundledNativeModules,
            installedVersions: {expo: expoVersion, ...Object.fromEntries(Object.entries(packages).map(([name, entry]) => [name, entry.version])), ...installedVersions},
        },
    };
}

async function committed() {
    const pkg: CommittedPackage = JSON.parse(await readFile(join(repository, 'package.json'), 'utf8'));
    const reviewed: DependencyPolicy = JSON.parse(await readFile(join(repository, 'scripts/expo-dependency-policy.json'), 'utf8'));
    const bundledNativeModules: Record<string, string> = JSON.parse(await readFile(join(repository, 'node_modules/expo/bundledNativeModules.json'), 'utf8'));
    const installedSdk: InstalledSdk = {
        expoVersion: pkg.dependencies.expo,
        installedVersions: {...pkg.dependencies, ...pkg.devDependencies},
        bundledNativeModules,
    };
    return {pkg, reviewed, installedSdk, bundledNativeModules};
}

test('the committed policy reviews exactly Expo and the eight former exclusions, at their pinned versions', async () => {
    const {pkg, reviewed} = await committed();
    assert.equal(pkg.expo.install, undefined);
    assert.equal(pkg.scripts['check:expo'], 'node scripts/check-expo-doctor.mts');
    assert.equal(reviewed.sdkVersion, `${pkg.dependencies.expo.split('.')[0]}.0.0`);
    assert.deepEqual(Object.keys(reviewed.packages).sort(), [...REVIEWED].sort());
    for (const [name, entry] of Object.entries(reviewed.packages)) {
        assert.equal(entry.version, pkg.dependencies[name] ?? pkg.devDependencies[name], name);
        assert.ok(entry.reason.trim().length > 40, name);
        assert.match(entry.expected, /^[~^]?\d+\.\d+\.\d+$/, name);
    }
});

test('the eight deviations at their reviewed recommendations pass, and the installed SDK bundle still names each one', async () => {
    const {reviewDeviations} = await helpers;
    const {reviewed, installedSdk, bundledNativeModules} = await committed();
    const findings = REVIEWED.filter((name) => name !== 'expo').map((packageName) => ({
        packageName,
        actualVersion: reviewed.packages[packageName].version,
        expectedVersionOrRange: reviewed.packages[packageName].expected,
    }));
    const messages = reviewDeviations(findings, reviewed, reviewed.sdkVersion, installedSdk);
    assert.equal(messages.length, 8);
    for (const [index, message] of messages.entries()) assert.match(message, new RegExp(`^${findings[index].packageName.replace('/', '\\/')}@`));
    assert.equal(bundledNativeModules.expo, undefined);
    assert.match(bundledNativeModules['expo-router'], /^~58\.\d+\.\d+$/);
});

test('a patch-only recommendation change is reported for SDK packages, the SDK itself and the reviewed deviations', async () => {
    const {reviewDeviations} = await helpers;
    const {pkg, reviewed, installedSdk, bundledNativeModules} = await committed();
    const router = bundledNativeModules['expo-router'].slice(1).split('.').map(Number);
    const next = `~${router[0]}.${router[1]}.${router[2] + 1}`;
    const cases: [DependencyFinding, RegExp][] = [
        [{packageName: 'expo-router', actualVersion: pkg.dependencies['expo-router'], expectedVersionOrRange: next}, /satisfies bundled .*now recommends .*coordinated dependency update/],
        [{packageName: 'expo', actualVersion: pkg.dependencies.expo, expectedVersionOrRange: '~58.1.9'}, /now recommends ~58\.1\.9 \(reviewed ~58\.1\.5\).*coordinated SDK update/],
        [{packageName: 'react-native-reanimated', actualVersion: '4.8.1', expectedVersionOrRange: '4.7.2'}, /now recommends 4\.7\.2 \(reviewed 4\.7\.1\).*Review the deviation/],
        [{packageName: '@sentry/react-native', actualVersion: '8.40.1', expectedVersionOrRange: '~8.28.4'}, /now recommends ~8\.28\.4 \(reviewed ~8\.28\.1\)/],
        [{packageName: 'typescript', actualVersion: '7.1.2', expectedVersionOrRange: '~6.0.4'}, /now recommends ~6\.0\.4/],
        [{packageName: '@babel/core', actualVersion: '8.1.9', expectedVersionOrRange: '^7.29.8'}, /now recommends \^7\.29\.8/],
    ];
    for (const [finding, pattern] of cases) {
        const [message] = reviewDeviations([finding], reviewed, reviewed.sdkVersion, installedSdk);
        assert.match(message, pattern, finding.packageName);
    }
});

test('minor or major recommendation drift, unknown packages and unreviewed installed versions fail', async () => {
    const {reviewDeviations} = await helpers;
    const {pkg, reviewed, installedSdk} = await committed();
    const router = pkg.dependencies['expo-router'];
    for (const finding of [
        {packageName: 'expo-router', actualVersion: router, expectedVersionOrRange: '~58.2.0'},
        {packageName: 'expo-router', actualVersion: router, expectedVersionOrRange: '~59.0.0'},
        {packageName: 'expo-router', actualVersion: router, expectedVersionOrRange: '^58.1.9'},
        {packageName: 'expo', actualVersion: pkg.dependencies.expo, expectedVersionOrRange: '~58.2.0'},
        {packageName: 'expo', actualVersion: pkg.dependencies.expo, expectedVersionOrRange: '~59.0.0'},
        {packageName: 'react-native-reanimated', actualVersion: '4.8.1', expectedVersionOrRange: '4.8.0'},
        {packageName: 'react-native-reanimated', actualVersion: '4.8.1', expectedVersionOrRange: '5.0.0'},
        {packageName: 'react-native-worklets', actualVersion: '0.14.2', expectedVersionOrRange: '0.14.3'},
        {packageName: 'typescript', actualVersion: '7.1.2', expectedVersionOrRange: '~7.1.2-beta.1'},
        {packageName: '@sentry/react-native', actualVersion: '8.40.1', expectedVersionOrRange: '^8.28.2'},
        {packageName: 'react', actualVersion: '19.3.1', expectedVersionOrRange: '19.3.0-canary.1'},
        {packageName: 'left-pad', actualVersion: '1.3.0', expectedVersionOrRange: '1.3.1'},
        {packageName: 'react-native-reanimated', actualVersion: '4.8.2', expectedVersionOrRange: '4.7.1'},
    ]) {
        assert.throws(() => reviewDeviations([finding], reviewed, reviewed.sdkVersion, installedSdk), /Unreviewed/, JSON.stringify(finding));
    }
    const moved = {...installedSdk, installedVersions: {...installedSdk.installedVersions, 'react-native-reanimated': '4.8.2'}};
    assert.throws(() => reviewDeviations([], reviewed, reviewed.sdkVersion, moved), /Unreviewed installed Expo dependency: react-native-reanimated@4\.8\.2/);
    assert.throws(() => reviewDeviations([], reviewed, '59.0.0', installedSdk), /installed SDK/);
});

test('only exact, SDK-scoped policy entries permit dependency deviations', async () => {
    const {reviewDeviations} = await helpers;
    assert.match(reviewDeviations([dependency], policy, '57.0.0')[0], /React DOM/);
    assert.throws(() => reviewDeviations([dependency], policy, '58.0.0'), /installed SDK/);
    for (const change of [{actualVersion: '19.3.1'}, {expectedVersionOrRange: '19.2.4'}, {packageName: 'react-native'}]) {
        assert.throws(() => reviewDeviations([{...dependency, ...change}], policy, '57.0.0'), /Unreviewed/);
    }
    assert.throws(() => reviewDeviations([dependency], {...policy, packages: {react: {...policy.packages.react, reason: ''}}}, '57.0.0'), /Unreviewed/);
});

test('remote patch recommendations can advance while the exact reviewed installed version remains supported by its SDK bundle', async () => {
    const {reviewDeviations} = await helpers;
    const entry = {version: '58.0.6', expected: '~58.0.7', reason: 'Keep validated native runtime.'};
    const {policy, installedSdk} = sdkReview({'expo-constants': entry}, {'expo-constants': '~58.0.6'});
    const current = {packageName: 'expo-constants', actualVersion: entry.version, expectedVersionOrRange: '~58.0.8'};
    assert.match(reviewDeviations([current], policy, '58.0.0', installedSdk)[0], /now recommends ~58.0.8/);
    assert.throws(() => reviewDeviations([current], policy, '58.0.0'), /Unreviewed/);
    for (const expectedVersionOrRange of ['~58.1.0', '~59.0.0', '^58.0.8', '>=58.0.8', '~58.0.8 || ~59.0.0', '~58.0.8-preview.1', '~58.0.6']) {
        assert.throws(() => reviewDeviations([{...current, expectedVersionOrRange}], policy, '58.0.0', installedSdk), /Unreviewed/);
    }
});

test('an installed SDK default permits patch drift only for a known package with a matching installed version', async () => {
    const {reviewDeviations} = await helpers;
    const current = {packageName: 'expo-font', actualVersion: '58.0.2', expectedVersionOrRange: '~58.0.3'};
    const {policy, installedSdk} = sdkReview({}, {'expo-font': '~58.0.2'}, {'expo-font': current.actualVersion});
    assert.match(reviewDeviations([current], policy, '58.0.0', installedSdk)[0], /satisfies bundled ~58.0.2/);
    assert.throws(() => reviewDeviations([current], policy, '58.0.0', {...installedSdk, bundledNativeModules: {}}), /Unreviewed/);
    for (const change of [{packageName: 'unknown'}, {actualVersion: '58.0.1'}, {actualVersion: '58.0.3'}]) {
        assert.throws(() => reviewDeviations([{...current, ...change}], policy, '58.0.0', installedSdk), /Unreviewed/);
    }
    for (const bundled of ['~58.0.3', '~57.0.2', '~58.1.0', 'invalid']) {
        assert.throws(() => reviewDeviations([current], policy, '58.0.0', {...installedSdk, bundledNativeModules: {'expo-font': bundled}}), /Unreviewed/);
    }
});

test('a reviewed deviation tolerates only a stable patch step of its reviewed recommendation', async () => {
    const {reviewDeviations} = await helpers;
    for (const [packageName, actualVersion, expected, patch, rejected] of [
        ['@sentry/react-native', '8.27.0', '~7.11.0', '~7.11.1', ['~7.12.0', '~8.0.0', '^7.11.1', '7.11.1', '~7.11.0-rc.1', '~7.10.9']],
        ['react-native-worklets', '0.13.0', '0.12.2', '0.12.3', ['0.13.0', '0.12.1', '~0.12.3', '0.12.3-rc.0']],
        ['react', '19.3.0', '19.2.3', '19.2.4', ['19.3.0', '20.0.0', '19.2.2']],
    ] as const) {
        const {policy, installedSdk} = sdkReview({[packageName]: {version: actualVersion, expected, reason: 'Validated deliberate deviation.'}}, {[packageName]: expected});
        assert.equal(reviewDeviations([{packageName, actualVersion, expectedVersionOrRange: expected}], policy, '58.0.0', installedSdk).length, 1);
        assert.match(reviewDeviations([{packageName, actualVersion, expectedVersionOrRange: patch}], policy, '58.0.0', installedSdk)[0], /Review the deviation/);
        assert.throws(() => reviewDeviations([{packageName, actualVersion, expectedVersionOrRange: patch}], policy, '58.0.0'), /Unreviewed/);
        for (const expectedVersionOrRange of rejected) {
            assert.throws(() => reviewDeviations([{packageName, actualVersion, expectedVersionOrRange}], policy, '58.0.0', installedSdk), /Unreviewed/, `${packageName} ${expectedVersionOrRange}`);
        }
        assert.throws(() => reviewDeviations([{packageName, actualVersion: `${actualVersion}-next.1`, expectedVersionOrRange: patch}], policy, '58.0.0', installedSdk), /Unreviewed/);
    }
    const {policy, installedSdk} = sdkReview({'expo-constants': {version: '58.0.6', expected: '~58.0.7', reason: 'Keep validated native runtime.'}}, {'expo-constants': '~58.0.6'});
    const changedInstalled = {...installedSdk, installedVersions: {...installedSdk.installedVersions, 'expo-constants': '58.0.7'}};
    assert.throws(() => reviewDeviations([], policy, '58.0.0', changedInstalled), /Unreviewed installed Expo dependency/);
    assert.throws(() => reviewDeviations([], policy, '58.0.0', {...installedSdk, expoVersion: '58.0.0-preview.7'}), /installed SDK version/);
    assert.throws(() => reviewDeviations([], policy, '58.0.0', {...installedSdk, expoVersion: '59.0.0-preview.6'}), /installed SDK version/);
    assert.throws(() => reviewDeviations([], policy, '58.0.0', {...installedSdk, bundledNativeModules: null}), /installed SDK version/);
});

test('Expo recommendation drift is limited to progression within the exact reviewed prerelease core and channel', async () => {
    const {reviewDeviations} = await helpers;
    const {policy, installedSdk} = sdkReview();
    const current = {packageName: 'expo', actualVersion: expoVersion, expectedVersionOrRange: '~58.0.0-preview.8'};
    assert.match(reviewDeviations([current], policy, '58.0.0', installedSdk)[0], /now recommends ~58.0.0-preview.8.*coordinated SDK update/);
    for (const expectedVersionOrRange of ['~58.0.0-preview.5', '~58.0.0-preview.6', '~58.0.0-rc.1', '~58.0.0', '~58.0.1-preview.8', '~58.1.0-preview.8', '~59.0.0-preview.8', '^58.0.0-preview.8']) {
        assert.throws(() => reviewDeviations([{...current, expectedVersionOrRange}], policy, '58.0.0', installedSdk), /Unreviewed/);
    }
    assert.throws(() => reviewDeviations([{...current, actualVersion: '58.0.0-preview.7'}], policy, '58.0.0', installedSdk), /Unreviewed/);
});

test('stable Expo recommendations advance by patch without changing the approved installed runtime', async () => {
    const {reviewDeviations} = await helpers;
    for (const installed of ['58.0.0-preview.7', '58.0.0', '58.0.1']) {
        const {policy, installedSdk} = sdkReview({expo: {version: installed, expected: '~58.0.1', reason: 'Retain the validated native runtime.'}});
        installedSdk.expoVersion = installed;
        for (const patch of [2, 3, 12]) {
            const current = {packageName: 'expo', actualVersion: installed, expectedVersionOrRange: `~58.0.${patch}`};
            assert.match(reviewDeviations([current], policy, '58.0.0', installedSdk)[0], /now recommends.*reviewed ~58.0.1.*coordinated SDK update/);
        }
    }
    const installed = '58.0.0-preview.7';
    const {policy, installedSdk} = sdkReview({expo: {version: installed, expected: '~58.0.1', reason: 'Retain the validated native runtime.'}});
    installedSdk.expoVersion = installed;
    const current = {packageName: 'expo', actualVersion: installed, expectedVersionOrRange: '~58.0.3'};
    for (const expectedVersionOrRange of ['~58.0.0', '~58.0.2-preview.1', '~58.1.0', '~59.0.0', '^58.0.3', '58.0.3', '>=58.0.3', '~58.0.3 || ~59.0.0']) {
        assert.throws(() => reviewDeviations([{...current, expectedVersionOrRange}], policy, '58.0.0', installedSdk), /Unreviewed/);
    }
    assert.throws(() => reviewDeviations([current], {...policy, packages: {}}, '58.0.0', installedSdk), /installed SDK version/);
    for (const actualVersion of ['58.0.0-preview.8', '58.0.0', '58.0.3', '58.1.0', '59.0.0']) {
        assert.throws(() => reviewDeviations([], policy, '58.0.0', {...installedSdk, installedVersions: {expo: actualVersion}}), /Unreviewed installed/);
    }
});

test('a bundled React Native prerelease permits only newer recommendations in its exact core and channel', async () => {
    const {reviewDeviations} = await helpers;
    const current = {packageName: 'react-native', actualVersion: '0.88.0-rc.1', expectedVersionOrRange: '0.88.0-rc.2'};
    const {policy, installedSdk} = sdkReview({}, {'react-native': '0.88.0-rc.1'}, {'react-native': current.actualVersion});
    assert.match(reviewDeviations([current], policy, '58.0.0', installedSdk)[0], /satisfies bundled 0.88.0-rc.1.*now recommends 0.88.0-rc.2/);
    for (const expectedVersionOrRange of ['0.88.0-rc.0', '0.88.0-rc.1', '0.88.0-preview.2', '0.88.0', '0.88.1-rc.2', '0.89.0-rc.2', '1.88.0-rc.2', '~0.88.0-rc.2']) {
        assert.throws(() => reviewDeviations([{...current, expectedVersionOrRange}], policy, '58.0.0', installedSdk), /Unreviewed/);
    }
});

async function checkProject(t: TestContext) {
    const root = await mkdtemp(join(tmpdir(), 'expo-dependency-check-'));
    t.after(() => rm(root, {recursive: true, force: true}));
    const {policy, installedSdk} = sdkReview({}, {'expo-constants': '~58.0.6'});
    const pkg = {dependencies: {expo: expoVersion, 'expo-constants': '58.0.6'}, devDependencies: {'@types/node': '26.0.0'}};
    const save = async (path: string, value: unknown) => {
        await mkdir(dirname(join(root, path)), {recursive: true});
        await writeFile(join(root, path), JSON.stringify(value));
    };
    await Promise.all([
        save('package.json', pkg),
        save('scripts/expo-dependency-policy.json', policy),
        save('node_modules/expo/package.json', {version: expoVersion}),
        save('node_modules/expo/bundledNativeModules.json', installedSdk.bundledNativeModules),
        save('node_modules/expo-constants/package.json', {version: '58.0.6'}),
        save('node_modules/@types/node/package.json', {version: '26.0.0'}),
    ]);
    return {root, pkg, save};
}

test('the check runs Expo online with every bypass removed, and reports patch drift while failing minor drift', async (t) => {
    const {main} = await helpers;
    const {root, pkg, save} = await checkProject(t);
    const bypasses = ['EXPO_OFFLINE', 'EXPO_NO_DEPENDENCY_VALIDATION', 'EXPO_DOCTOR_SKIP_DEPENDENCY_VERSION_CHECK', 'EXPO_DOCTOR_WARN_ON_NETWORK_ERRORS'];
    const previousEnv = Object.fromEntries(bypasses.map((name) => [name, process.env[name]]));
    t.after(() => {
        for (const [name, value] of Object.entries(previousEnv)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    });
    for (const name of bypasses) process.env[name] = '1';
    const run = async (findings: DependencyFinding[]) => {
        const calls: SpawnCall[] = [];
        const logs: string[] = [];
        await main({root, log: (line) => logs.push(line), spawn: (command, args, options) => {
            calls.push({command, args, options});
            return {status: findings.length ? 1 : 0, stdout: JSON.stringify({upToDate: findings.length === 0, dependencies: findings})};
        }});
        assert.equal(calls.length, 1);
        assert.equal(calls[0].command, process.execPath);
        assert.match(calls[0].args[0], /node_modules\/expo\/bin\/cli$/);
        assert.deepEqual(calls[0].args.slice(1), ['install', '--check', '--json']);
        assert.equal(calls[0].options.env!.CI, '1');
        for (const name of bypasses) assert.equal(Object.hasOwn(calls[0].options.env!, name), false);
        return logs.join('\n');
    };
    assert.match(await run([]), /passed against Expo 58\.0\.0-preview\.6's recommendations with 0 reviewed deviations/);
    const drift = await run([{packageName: 'expo-constants', actualVersion: '58.0.6', expectedVersionOrRange: '~58.0.7'}]);
    assert.match(drift, /Reviewed Expo deviation: expo-constants@58\.0\.6 satisfies bundled ~58\.0\.6.*now recommends ~58\.0\.7/);
    assert.match(drift, /with 1 reviewed deviations/);
    await assert.rejects(run([{packageName: 'expo-constants', actualVersion: '58.0.6', expectedVersionOrRange: '~58.1.0'}]), /Unreviewed Expo dependency: expo-constants@58\.0\.6; expected ~58\.1\.0/);
    await assert.rejects(run([{packageName: 'unknown-native', actualVersion: '1.0.0', expectedVersionOrRange: '1.0.1'}]), /Unreviewed Expo dependency: unknown-native/);
    await save('package.json', {...pkg, expo: {install: {exclude: ['expo-constants']}}});
    await assert.rejects(run([]), /instead of expo\.install\.exclude/);
});

const OFFLINE_NOTICES = [
    'Unable to reach well-known versions endpoint. Using local dependency map expo/bundledNativeModules.json for version validation',
    'Dependency validation is unreliable in offline-mode',
];

test('a check that fell back to Expo\'s bundled offline list says so clearly, and unreviewed minor or major drift still fails', async (t) => {
    const {main, usedOfflineRecommendations} = await helpers;
    const {root} = await checkProject(t);
    const check = (findings: DependencyFinding[], stderr: string) => {
        const output: CheckOutput = {logs: [], warnings: []};
        output.done = main({root, log: (line) => output.logs.push(line), warn: (line) => output.warnings.push(line), spawn: () => ({
            status: findings.length ? 1 : 0, stdout: JSON.stringify({upToDate: findings.length === 0, dependencies: findings}), stderr,
        })});
        return output;
    };
    const online = check([], '');
    await online.done;
    assert.deepEqual(online.warnings, []);
    assert.match(online.logs.at(-1)!, /passed against Expo 58\.0\.0-preview\.6's recommendations with 0 reviewed deviations/);
    const offline = check([], `${OFFLINE_NOTICES.join('\n')}\n`);
    await offline.done;
    assert.equal(offline.warnings.length, 1);
    assert.match(offline.warnings[0], /^Warning: Expo's online dependency recommendations could not be reached, so this check fell back to the offline list bundled with expo@58\.0\.0-preview\.6 \(node_modules\/expo\/bundledNativeModules\.json\)\. .*rerun yarn check:expo with network access/);
    assert.match(offline.logs.at(-1)!, /passed against the offline recommendations bundled with Expo 58\.0\.0-preview\.6, not Expo's online recommendations, with 0 reviewed deviations/);
    const patch = check([{packageName: 'expo-constants', actualVersion: '58.0.6', expectedVersionOrRange: '~58.0.7'}], OFFLINE_NOTICES[0]);
    await patch.done;
    assert.equal(patch.warnings.length, 1);
    assert.match(patch.logs.join('\n'), /Reviewed Expo deviation: expo-constants@58\.0\.6 satisfies bundled ~58\.0\.6.*now recommends ~58\.0\.7/);
    for (const expected of ['~58.1.0', '~59.0.0']) {
        const drift = check([{packageName: 'expo-constants', actualVersion: '58.0.6', expectedVersionOrRange: expected}], OFFLINE_NOTICES[1]);
        await assert.rejects(drift.done!, new RegExp(`Unreviewed Expo dependency: expo-constants@58\\.0\\.6; expected ${expected.replaceAll('.', '\\.')}`));
        assert.equal(drift.warnings.length, 1, expected);
    }
    for (const notice of OFFLINE_NOTICES) assert.equal(usedOfflineRecommendations({stderr: `\u001b[33m${notice}\u001b[39m\n`, stdout: '{}'}), true, notice);
    assert.equal(usedOfflineRecommendations({stderr: 'env: load .env\n', stdout: JSON.stringify({upToDate: true, dependencies: []})}), false);
});

test('the offline notices the check looks for are the ones the installed Expo CLI prints when it falls back', async () => {
    const {OFFLINE_FALLBACK_NOTICES} = await helpers;
    const source = join(dirname(require.resolve('@expo/cli/package.json')), 'build/src/start/doctor/dependencies');
    const [bundled, versioned] = await Promise.all(['bundledNativeModules.js', 'getVersionedPackages.js'].map((file) => readFile(join(source, file), 'utf8')));
    assert.match(bundled, OFFLINE_FALLBACK_NOTICES[0]);
    assert.match(versioned, OFFLINE_FALLBACK_NOTICES[1]);
    for (const [index, notice] of OFFLINE_NOTICES.entries()) assert.match(notice, OFFLINE_FALLBACK_NOTICES[index]);
});

test('dependency JSON must agree with process status and package findings', async () => {
    const {readDependencyCheck} = await helpers;
    assert.deepEqual(readDependencyCheck({status: 1, stdout: JSON.stringify({upToDate: false, dependencies: [dependency]})}), [dependency]);
    assert.deepEqual(readDependencyCheck({status: 0, stdout: 'env: loaded .env\n' + JSON.stringify({upToDate: true, dependencies: []})}), []);
    for (const run of [
        {status: 1, stderr: 'network error'},
        {status: null, error: new Error('ENOENT')},
        {status: null, signal: 'SIGTERM'},
        {status: 0, stdout: JSON.stringify({upToDate: false, dependencies: [dependency]})},
        {status: 1, stdout: JSON.stringify({upToDate: true, dependencies: []})},
        {status: 1, stdout: JSON.stringify({upToDate: false, dependencies: [{}]})},
        {status: 1, stdout: JSON.stringify({upToDate: false, dependencies: []})},
    ] satisfies DependencyCheckRun[]) assert.throws(() => readDependencyCheck(run));
});

test('dependency versions remain exact in every manifest the pin check reads', async () => {
    const {checkPins} = await pins;
    checkPins({dependencies: {a: '1.2.3'}, devDependencies: {b: '2.0.0-beta.1'}, resolutions: {c: '3.4.5'}}, 'package.json');
    for (const version of ['^1.2.3', '~1.2.3', '*', 'latest', '>=1.2.3', '1.2', 'workspace:*']) {
        for (const section of ['dependencies', 'devDependencies', 'resolutions']) {
            assert.throws(() => checkPins({[section]: {a: version}}, 'tools/eas-cli/package.json'), /exact version/);
        }
    }
});

test('a stale or missing installed dependency cannot validate a changed manifest', async (t) => {
    const {verifyInstalledDependencies} = await helpers;
    const root = await mkdtemp(join(tmpdir(), 'expo-installed-dependencies-'));
    t.after(() => rm(root, {recursive: true, force: true}));
    await mkdir(join(root, 'node_modules/react'), {recursive: true});
    await writeFile(join(root, 'node_modules/react/package.json'), JSON.stringify({version: '19.3.0'}));
    await verifyInstalledDependencies({dependencies: {react: '19.3.0'}}, root);
    await assert.rejects(() => verifyInstalledDependencies({dependencies: {react: '19.3.1'}}, root), /does not match package.json/);
    await assert.rejects(() => verifyInstalledDependencies({devDependencies: {'left-pad': '1.3.0'}}, root), /Cannot read installed/);
    await assert.rejects(() => verifyInstalledDependencies({dependencies: {react: '^19.3.0'}}, root), /exact version/);
});
