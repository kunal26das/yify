import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export interface OtaCompatResult {
    ok: boolean;
    version: string;
    tag: string;
    differences: string[];
    missingTag: boolean;
}

type PackageSections = Record<string, unknown>;

interface CommandFailure {
    stderr?: unknown;
    status?: number | null;
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const NATIVE_PATHS = [
    'yarn.lock',
    'app.json',
    'app.config.js',
    'plugins',
    'patches',
    'config/brand.json',
    'config/android',
    'sentry.options.json',
    'firebase.json',
];
export const NATIVE_PACKAGE_SECTIONS = ['dependencies', 'devDependencies', 'resolutions', 'workspaces', 'expo'];

const CONFIG_FILES = `
const fs = require('node:fs');
const path = require('node:path');
const read = (name) => fs.existsSync(name) ? JSON.parse(fs.readFileSync(name, 'utf8')) : {};
const file = ['app.config.js', 'app.json'].find((name) => fs.existsSync(name));
const exported = file ? require(path.resolve(file)) : {};
const appJson = read('app.json');
const config = typeof exported === 'function' ? exported({config: appJson.expo ?? appJson}) : exported;
const {web, ios, ...expo} = config.expo ?? config;
const found = new Set();
const visit = (value) => {
    if (typeof value === 'string') {
        if (value.startsWith('./')) found.add(value);
    } else if (Array.isArray(value)) {
        value.forEach(visit);
    } else if (value && typeof value === 'object') {
        Object.values(value).forEach(visit);
    }
};
visit(expo);
process.stdout.write(JSON.stringify([...found]));
`;

function git(cwd: string, args: string[]): string {
    return execFileSync('git', args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
}

export function configFiles(cwd: string = projectRoot): string[] {
    let output: string;
    try {
        output = execFileSync(process.execPath, ['-e', CONFIG_FILES], {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
    } catch (error) {
        const stderr = String((error as CommandFailure).stderr ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
        const detail = stderr.find((line) => /^(?:[A-Z][A-Za-z]*)?Error\b/.test(line)) ?? stderr.at(-1) ?? `exit status ${(error as CommandFailure).status}`;
        throw new Error(`Cannot read the files the Expo config embeds, so native changes cannot be ruled out: ${detail}`);
    }
    const files: string[] = JSON.parse(output).map((file: string) => path.posix.normalize(file.replaceAll('\\', '/')));
    return [...new Set(files)].filter((file) => file !== '..' && !file.startsWith('../') && !file.startsWith('node_modules/')).sort();
}

function lines(output: string): string[] {
    return output.split('\n').map((line) => line.trim()).filter(Boolean);
}

function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
    }
    return value;
}

function same(left: unknown, right: unknown): boolean {
    return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

export function releaseTag(version: string): string {
    return `android-v${version}`;
}

export function checkOtaCompat({cwd = projectRoot}: {cwd?: string} = {}): OtaCompatResult {
    const pkg: PackageSections = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
    if (typeof pkg.version !== 'string' || pkg.version === '') throw new Error('package.json has no version.');
    const tag = releaseTag(pkg.version);
    try {
        git(cwd, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`]);
    } catch {
        return {ok: false, version: pkg.version, tag, differences: [], missingTag: true};
    }
    const paths = [...new Set([...NATIVE_PATHS, ...configFiles(cwd)])];
    if (lines(git(cwd, ['ls-files', '--', 'android'])).length > 0) paths.push('android');
    const changed = lines(git(cwd, ['diff', '--name-only', tag, '--', ...paths]));
    const untracked = lines(git(cwd, ['ls-files', '--others', '--exclude-standard', '--', ...paths]));
    const released: PackageSections = JSON.parse(git(cwd, ['show', `${tag}:package.json`]));
    const sections = NATIVE_PACKAGE_SECTIONS.filter((section) => !same(released[section], pkg[section])).map((section) => `package.json ${section}`);
    const differences = [...new Set([...changed, ...untracked])].sort().concat(sections);
    return {ok: differences.length === 0, version: pkg.version, tag, differences, missingTag: false};
}

export function describe(result: OtaCompatResult): string {
    if (result.missingTag) {
        return [
            `No tag ${result.tag}: no store build of runtime ${result.version} is recorded, so an update could reach no binary or the wrong one.`,
            `Tag the commit of the accepted production build first (git tag ${result.tag} <sha> && git push origin ${result.tag}), or fetch tags with git fetch --tags.`,
        ].join('\n');
    }
    if (result.ok) return `OTA compatible with ${result.tag}: no native input changed.`;
    return [
        `Refusing to publish an update for runtime ${result.version}: native inputs changed since ${result.tag}.`,
        ...result.differences.map((difference) => `  ${difference}`),
        'Native changes need a new store build: bump version and versionCode in package.json.',
    ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        const result = checkOtaCompat();
        const message = describe(result);
        if (result.ok) {
            console.log(message);
        } else {
            console.error(message);
            process.exitCode = 1;
        }
    } catch (error) {
        console.error((error as Error).message);
        process.exitCode = 1;
    }
}
