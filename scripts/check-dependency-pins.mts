import {readFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {applyCompatibility} from './expo-native-compat.mts';

export interface Manifest {
    name?: string;
    version?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    resolutions?: Record<string, string>;
}

export type PinnedSections = Partial<Record<'dependencies' | 'devDependencies' | 'resolutions', Record<string, unknown>>>;

export interface Advisory {
    package: string;
    vulnerable: string[];
}

export interface ForcedConsumer {
    consumer: string;
    version: string;
    range: string;
}

export interface TestedConsumer extends ForcedConsumer {
    test: string;
}

export interface Override {
    selector: string;
    version: string;
    advisories: string[];
    forces: ForcedConsumer[];
}

export interface ToolOverride extends Override {
    forces: TestedConsumer[];
}

export type ToolSection = 'easCli' | 'openspec';

export interface UnaffectedCopies {
    advisory: string;
    package: string;
    versions: string[];
}

export interface SecurityRecord {
    advisories: Record<string, Advisory>;
    overrides: Override[];
    easCli: ToolOverride[];
    openspec: ToolOverride[];
    unaffected: UnaffectedCopies[];
}

export interface OverrideTarget {
    name: string;
    parent: string | null;
}

export interface FirebaseAlignment {
    version: string | undefined;
    firebase: string | undefined;
    modules: string[];
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const packageAlias = /^npm:(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*@(.+)$/;
export const easCliManifest = 'tools/eas-cli/package.json';
export const openspecManifest = 'tools/openspec/package.json';
const manifests = ['package.json', 'tooling/package.json', easCliManifest, openspecManifest];
const firebaseScope = '@react-native-firebase/';
const firebaseApp = `${firebaseScope}app`;
export const securityRecord = 'scripts/security-overrides.json';

async function readJson<Value>(file: string): Promise<Value> {
    return JSON.parse(await readFile(file, 'utf8'));
}

function packageSegments(parts: string[]): number {
    return parts.length > 1 && parts[parts.length - 2].startsWith('@') ? 2 : 1;
}

export function overrideTarget(selector: string): OverrideTarget {
    const parts = selector.split('/');
    const size = packageSegments(parts);
    const parentParts = parts.slice(0, -size);
    const parent = parentParts.slice(-packageSegments(parentParts)).join('/');
    return {name: parts.slice(-size).join('/'), parent: parent === '' || parent.includes('*') ? null : parent};
}

export function checkSecurityOverrides(pkg: Manifest, record: SecurityRecord, filename = 'package.json'): number {
    const resolutions = pkg.resolutions ?? {};
    const advised = new Set(Object.values(record.advisories).map((advisory) => advisory.package));
    const recorded = new Set<string>();
    for (const override of record.overrides) {
        recorded.add(override.selector);
        if (resolutions[override.selector] !== override.version) {
            throw new Error(`${filename}: resolutions["${override.selector}"] must be ${override.version}, as ${securityRecord} records.`);
        }
        const unknown = override.advisories.filter((id) => !Object.hasOwn(record.advisories, id));
        if (override.advisories.length === 0 || unknown.length > 0) {
            throw new Error(`${securityRecord}: ${override.selector} must cite recorded advisories${unknown.length > 0 ? `, not ${unknown.join(', ')}` : ''}.`);
        }
    }
    for (const selector of Object.keys(resolutions)) {
        if (advised.has(overrideTarget(selector).name) && !recorded.has(selector)) {
            throw new Error(`${filename}: resolutions["${selector}"] overrides a package with a recorded advisory; record it in ${securityRecord}.`);
        }
    }
    return record.overrides.length;
}

export function checkToolOverrides(pkg: Manifest, record: SecurityRecord, section: ToolSection, filename: string): number {
    const resolutions = pkg.resolutions ?? {};
    const recorded = new Map(record[section].map((override): [string, Override] => [override.selector, override]));
    for (const [selector, version] of Object.entries(resolutions)) {
        if (!recorded.has(selector)) throw new Error(`${filename}: resolutions["${selector}"] is not recorded in the ${section} section of ${securityRecord}.`);
        if (recorded.get(selector)!.version !== version) {
            throw new Error(`${filename}: resolutions["${selector}"] must be ${recorded.get(selector)!.version}, as ${securityRecord} records.`);
        }
    }
    for (const override of record[section]) {
        if (!Object.hasOwn(resolutions, override.selector)) throw new Error(`${filename}: resolutions["${override.selector}"] is recorded in ${securityRecord} but missing.`);
        const unknown = override.advisories.filter((id) => !Object.hasOwn(record.advisories, id));
        if (unknown.length > 0) throw new Error(`${securityRecord}: ${override.selector} cites unrecorded advisories ${unknown.join(', ')}.`);
    }
    return record[section].length;
}

export function checkEasCliOverrides(pkg: Manifest, record: SecurityRecord, filename: string = easCliManifest): number {
    return checkToolOverrides(pkg, record, 'easCli', filename);
}

export function checkOpenSpecOverrides(pkg: Manifest, record: SecurityRecord, filename: string = openspecManifest): number {
    return checkToolOverrides(pkg, record, 'openspec', filename);
}

export function checkPins(pkg: PinnedSections, filename: string): void {
    for (const section of ['dependencies', 'devDependencies', 'resolutions'] as const) {
        for (const [name, version] of Object.entries(pkg[section] ?? {})) {
            const aliasedVersion = typeof version === 'string' ? version.match(packageAlias)?.[1] : undefined;
            if (typeof version !== 'string' || version.trim() !== version || !exactVersion.test(aliasedVersion ?? version)) {
                throw new Error(`${filename}: ${section}.${name} must use an exact version, received ${version}.`);
            }
        }
    }
}

export async function checkFirebaseAlignment(projectRoot: string = root): Promise<FirebaseAlignment> {
    const pkg = await readJson<Manifest>(join(projectRoot, 'package.json'));
    const dependencies = pkg.dependencies ?? {};
    const modules = Object.keys(dependencies).filter((name) => name.startsWith(firebaseScope)).sort();
    if (!modules.includes(firebaseApp)) throw new Error(`package.json: dependencies must include ${firebaseApp}.`);
    const app = await readJson<Manifest>(join(projectRoot, 'node_modules', firebaseApp, 'package.json'));
    for (const name of modules) {
        const installed = (await readJson<Manifest>(join(projectRoot, 'node_modules', name, 'package.json'))).version;
        if (dependencies[name] !== dependencies[firebaseApp] || installed !== dependencies[name]) {
            throw new Error(`${name} ${installed} (declared ${dependencies[name]}) does not match ${firebaseApp} ${dependencies[firebaseApp]}.`);
        }
    }
    const expected = app.dependencies?.firebase;
    if (dependencies.firebase !== expected) {
        throw new Error(`Firebase JS SDK ${dependencies.firebase} does not match ${firebaseApp} ${app.version} (expects ${expected}).`);
    }
    return {version: app.version, firebase: expected, modules};
}

export async function main({manifestsOnly = false}: {manifestsOnly?: boolean} = {}): Promise<void> {
    for (const filename of manifests) {
        checkPins(await readJson<Manifest>(join(root, filename)), filename);
    }
    const record = await readJson<SecurityRecord>(join(root, securityRecord));
    const overrides = checkSecurityOverrides(await readJson<Manifest>(join(root, 'package.json')), record);
    const easCli = checkEasCliOverrides(await readJson<Manifest>(join(root, easCliManifest)), record);
    const openspec = checkOpenSpecOverrides(await readJson<Manifest>(join(root, openspecManifest)), record);
    const pinned = `Application, tooling, EAS CLI and OpenSpec CLI dependencies use exact versions; ${overrides} security overrides, ${easCli} EAS CLI overrides and ${openspec} OpenSpec CLI override${openspec === 1 ? '' : 's'} are recorded`;
    if (manifestsOnly) {
        console.log(`${pinned}.`);
        return;
    }
    const firebase = await checkFirebaseAlignment(root);
    await applyCompatibility({check: true});
    console.log(`${pinned}; ${firebase.modules.length} React Native Firebase modules share ${firebase.version} with firebase ${firebase.firebase}; Expo native patches are applied.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main({manifestsOnly: process.argv.includes('--manifests-only')}).catch((error: Error) => { console.error(error.message); process.exitCode = 1; });
}
