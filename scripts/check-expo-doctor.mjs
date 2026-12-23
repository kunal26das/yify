import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {checkPins} from './check-dependency-pins.mjs';

const require = createRequire(import.meta.url);
const semver = createRequire(require.resolve('@expo/cli/package.json'))('semver');
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function verifyInstalledDependencies(pkg, root) {
    checkPins(pkg, 'package.json');
    for (const [name, expected] of Object.entries({...pkg.dependencies, ...pkg.devDependencies})) {
        let installed;
        try {
            installed = JSON.parse(await readFile(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
        } catch {
            throw new Error(`Cannot read installed dependency ${name}; install the committed dependency tree before checking Expo.`);
        }
        if (installed !== expected) throw new Error(`Installed ${name}@${installed} does not match package.json (${expected}); reinstall before checking Expo.`);
    }
}

function recommendation(value) {
    const match = typeof value === 'string' && value.match(/^([~^]?)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/);
    const version = match && semver.parse(match[2]);
    return version ? {operator: match[1], version} : null;
}

function isBundledRecommendationUpdate(actualVersion, expected, bundled, reviewedExpected) {
    const actual = semver.parse(actualVersion);
    const next = recommendation(expected);
    const baseline = recommendation(bundled);
    const reviewed = recommendation(reviewedExpected ?? bundled);
    if (!actual || !next || !baseline || !reviewed) return false;
    if (actualVersion === bundled && next.operator === baseline.operator &&
        isPrereleaseRecommendationUpdate(actualVersion, expected, reviewedExpected ?? bundled)) return true;
    if (!semver.satisfies(actual, bundled)) return false;
    return [actual, baseline.version, reviewed.version, next.version].every((version) =>
        version.prerelease.length === 0 && version.major === actual.major && version.minor === actual.minor) &&
        next.operator === baseline.operator && next.operator === reviewed.operator &&
        semver.gt(next.version, actual) && semver.gt(next.version, baseline.version) && semver.gt(next.version, reviewed.version);
}

function isPrereleaseRecommendationUpdate(actualVersion, expected, reviewedExpected) {
    const actual = recommendation(actualVersion);
    const next = recommendation(expected);
    const reviewed = recommendation(reviewedExpected);
    if (!actual || !next || !reviewed || next.operator !== reviewed.operator) return false;
    const versions = [actual.version, reviewed.version, next.version];
    return versions.every((version) =>
        version.major === actual.version.major && version.minor === actual.version.minor && version.patch === actual.version.patch &&
        version.prerelease.length === 2 && typeof version.prerelease[0] === 'string' && typeof version.prerelease[1] === 'number' &&
        version.prerelease[0] === actual.version.prerelease[0]) &&
        semver.gte(reviewed.version, actual.version) && semver.gt(next.version, reviewed.version);
}

function isReviewedStableSdkRecommendationUpdate(actualVersion, expected, reviewedExpected) {
    const actual = semver.parse(actualVersion);
    const next = recommendation(expected);
    const reviewed = recommendation(reviewedExpected);
    if (!actual || !next || !reviewed || next.operator !== reviewed.operator) return false;
    return [reviewed.version, next.version].every((version) =>
        version.prerelease.length === 0 && version.major === actual.major && version.minor === actual.minor) &&
        semver.gte(reviewed.version, actual) && semver.gt(next.version, reviewed.version);
}

function isReviewedPatchRecommendationUpdate(expected, reviewedExpected) {
    const next = recommendation(expected);
    const reviewed = recommendation(reviewedExpected);
    if (!next || !reviewed || next.operator !== reviewed.operator) return false;
    return [reviewed.version, next.version].every((version) => version.prerelease.length === 0) &&
        next.version.major === reviewed.version.major && next.version.minor === reviewed.version.minor &&
        semver.gt(next.version, reviewed.version);
}

export function reviewDeviations(dependencies, policy, sdkVersion, installedSdk) {
    if (policy.sdkVersion !== sdkVersion) throw new Error('Review Expo dependency deviations for the installed SDK.');
    if (installedSdk) {
        const {expoVersion, installedVersions, bundledNativeModules} = installedSdk;
        const approvedExpo = policy.packages.expo;
        if (!semver.valid(expoVersion) || `${semver.major(expoVersion)}.0.0` !== sdkVersion ||
            approvedExpo?.version !== expoVersion || !approvedExpo.reason?.trim() ||
            !installedVersions || !bundledNativeModules || typeof bundledNativeModules !== 'object' || Array.isArray(bundledNativeModules)) {
            throw new Error('Review Expo dependency deviations for the installed SDK version.');
        }
        for (const [name, approved] of Object.entries(policy.packages)) {
            if (installedVersions[name] !== approved.version || !approved.reason?.trim()) {
                throw new Error(`Unreviewed installed Expo dependency: ${name}@${installedVersions[name]}; reviewed ${approved.version}.`);
            }
        }
    }
    return dependencies.map((dependency) => {
        const {packageName, actualVersion, expectedVersionOrRange} = dependency;
        const approved = policy.packages[packageName];
        const reject = () => {
            throw new Error(`Unreviewed Expo dependency: ${packageName}@${actualVersion}; expected ${expectedVersionOrRange}.`);
        };
        if (installedSdk && installedSdk.installedVersions[packageName] !== actualVersion) reject();
        if (approved && (approved.version !== actualVersion || !approved.reason?.trim())) reject();
        if (approved?.expected === expectedVersionOrRange) {
            return `${packageName}@${actualVersion}; Expo recommends ${expectedVersionOrRange}. ${approved.reason}`;
        }
        if (installedSdk) {
            const bundled = installedSdk.bundledNativeModules[packageName];
            if (packageName === 'expo' && approved &&
                (isPrereleaseRecommendationUpdate(actualVersion, expectedVersionOrRange, approved.expected) ||
                    isReviewedStableSdkRecommendationUpdate(actualVersion, expectedVersionOrRange, approved.expected))) {
                return `${packageName}@${actualVersion}; Expo now recommends ${expectedVersionOrRange} (reviewed ${approved.expected}). Schedule a coordinated SDK update. ${approved.reason}`;
            }
            if (packageName === 'react-native' && approved?.expected === bundled &&
                isPrereleaseRecommendationUpdate(bundled, actualVersion, bundled) &&
                isPrereleaseRecommendationUpdate(actualVersion, expectedVersionOrRange, actualVersion)) {
                return `${packageName}@${actualVersion} matches the reviewed native runtime; Expo now recommends ${expectedVersionOrRange}. Schedule a coordinated dependency update. ${approved.reason}`;
            }
            if (packageName !== 'expo' && approved && isReviewedPatchRecommendationUpdate(expectedVersionOrRange, approved.expected)) {
                return `${packageName}@${actualVersion}; Expo now recommends ${expectedVersionOrRange} (reviewed ${approved.expected}). Review the deviation with the next coordinated dependency update. ${approved.reason}`;
            }
            if (packageName !== 'expo' && isBundledRecommendationUpdate(actualVersion, expectedVersionOrRange, bundled, approved?.expected)) {
                return `${packageName}@${actualVersion} satisfies bundled ${bundled} from Expo ${installedSdk.expoVersion}; Expo now recommends ${expectedVersionOrRange}. Schedule a coordinated dependency update.${approved ? ` ${approved.reason}` : ''}`;
            }
        }
        return reject();
    });
}

export function readDependencyCheck(run) {
    if (run.error || run.signal || ![0, 1].includes(run.status)) throw new Error('Expo dependency check could not finish successfully.');
    const output = (run.stdout ?? '').trim();
    const start = output.indexOf('{');
    let result;
    try { result = JSON.parse(output.slice(start)); } catch { throw new Error('Expo dependency check did not return valid JSON.'); }
    if (!Array.isArray(result.dependencies) || typeof result.upToDate !== 'boolean' ||
        result.upToDate !== (result.dependencies.length === 0) || (run.status === 0) !== result.upToDate ||
        result.dependencies.some((dependency) => !['packageName', 'actualVersion', 'expectedVersionOrRange'].every((key) => typeof dependency[key] === 'string' && dependency[key]))) {
        throw new Error('Expo dependency check returned inconsistent results.');
    }
    return result.dependencies;
}

export const OFFLINE_FALLBACK_NOTICES = [/Unable to reach well-known versions endpoint/, /Dependency validation is unreliable in offline-mode/];

export function usedOfflineRecommendations(run) {
    const output = `${run.stderr ?? ''}\n${run.stdout ?? ''}`;
    return OFFLINE_FALLBACK_NOTICES.some((notice) => notice.test(output));
}

export function offlineWarning(expoVersion) {
    return `Warning: Expo's online dependency recommendations could not be reached, so this check fell back to the offline list bundled with expo@${expoVersion} (node_modules/expo/bundledNativeModules.json). Recommendations Expo has published since that release were not checked; rerun yarn check:expo with network access before relying on this result.`;
}

export async function main({root = projectRoot, spawn = spawnSync, log = console.log, warn = console.warn} = {}) {
    const require = createRequire(join(root, 'package.json'));
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    if (pkg.expo?.install?.exclude?.length) throw new Error('Use the reviewed Expo dependency policy instead of expo.install.exclude.');
    await verifyInstalledDependencies(pkg, root);
    const expo = require('expo/package.json');
    const sdkVersion = `${expo.version.split('.')[0]}.0.0`;
    const policy = JSON.parse(await readFile(join(root, 'scripts/expo-dependency-policy.json'), 'utf8'));
    const bundledNativeModules = JSON.parse(await readFile(join(dirname(require.resolve('expo/package.json')), 'bundledNativeModules.json'), 'utf8'));
    const env = {...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', FORCE_COLOR: '0'};
    for (const name of ['EXPO_OFFLINE', 'EXPO_NO_DEPENDENCY_VALIDATION', 'EXPO_DOCTOR_SKIP_DEPENDENCY_VERSION_CHECK', 'EXPO_DOCTOR_WARN_ON_NETWORK_ERRORS']) delete env[name];
    const options = {cwd: root, encoding: 'utf8', env, timeout: 120_000, maxBuffer: 10 * 1024 * 1024};
    const cli = join(dirname(require.resolve('expo/package.json')), 'bin/cli');
    const run = spawn(process.execPath, [cli, 'install', '--check', '--json'], options);
    const dependencies = readDependencyCheck(run);
    const offline = usedOfflineRecommendations(run);
    if (offline) warn(offlineWarning(expo.version));
    const reviewed = reviewDeviations(dependencies, policy, sdkVersion, {
        expoVersion: expo.version,
        installedVersions: {...pkg.dependencies, ...pkg.devDependencies},
        bundledNativeModules,
    });
    for (const message of reviewed) log(`Reviewed Expo deviation: ${message}`);
    const source = offline ? `the offline recommendations bundled with Expo ${expo.version}, not Expo's online recommendations,` : `Expo ${expo.version}'s recommendations`;
    log(`Expo dependency check passed against ${source} with ${reviewed.length} reviewed deviations.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
