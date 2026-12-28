import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import type {ServerDuplexStream} from '@grpc/grpc-js';
import {checkEasCliOverrides, checkOpenSpecOverrides, checkSecurityOverrides, easCliManifest, openspecManifest, overrideTarget, securityRecord} from '../../scripts/check-dependency-pins.mts';
import type {Advisory, Manifest, Override, SecurityRecord, ToolOverride, UnaffectedCopies} from '../../scripts/check-dependency-pins.mts';

interface Semver {
    satisfies(version: string | undefined, range: string): boolean;
    validRange(range: string): string | null;
}

interface RootManifest extends Manifest {
    devDependencies: Record<string, string>;
    resolutions: Record<string, string>;
}

interface LockedPackage {
    name: string;
    version?: string;
}

interface LockedEntry extends LockedPackage {
    patterns: string[];
    dependencies: Record<string, string>;
}

interface InstalledManifest {
    name: string;
    version: string;
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
}

interface InstalledPackage {
    directory: string;
    manifest: InstalledManifest;
}

interface ListenRequest {
    metadata: Record<string, unknown>;
    body: string;
}

interface PathMatcher {
    pattern: string;
}

interface FingerprintPaths {
    buildPathMatchObjects(paths: string[]): PathMatcher[];
    buildDirMatchObjects(objects: PathMatcher[]): PathMatcher[];
    isIgnoredPathWithMatchObjects(file: string, objects: PathMatcher[]): boolean;
}

interface ProjectServiceSettings {
    service: {
        host: {getCurrentDirectory: () => string};
        setHostConfiguration: () => void;
        getScriptInfo: (fileName: string) => {fileName: string};
        openClientFile: () => never;
        getDefaultProjectForFile: () => {getLanguageService: () => {getProgram: () => undefined}};
    };
    allowDefaultProject: string[] | undefined;
    lastReloadTimestamp: number;
}

interface ParseSettings {
    filePath: string;
    tsconfigRootDir: string;
    extraFileExtensions: string[];
    codeFullText: string;
    singleRun: boolean;
}

interface ElectronBuilderConfig {
    files: string[];
    mac: {target: string[]};
    beforeBuild: (context: object) => Promise<boolean>;
}

interface FileStat {
    isDirectory: () => boolean;
}

interface AsarPackagerOptions {
    resourcePath: string;
    defaultDestination: string;
    options: {smartUnpack: boolean};
}

interface AsarFileSet {
    src: string;
    destination: string;
    files: string[];
    metadata: Map<string, fs.Stats>;
}

interface Asar {
    listPackage(archive: string, options: {isPack: boolean}): string[];
    extractFile(archive: string, filename: string): Buffer;
    statFile(archive: string, filename: string, followLinks: boolean): unknown;
}

interface Tar {
    create(options: {file: string; gzip: boolean; cwd: string}, files: string[]): Promise<void>;
}

interface NodeGyp {
    parseArgv(argv: string[]): void;
    todo: {name: string; args: string[]}[];
    commands: Record<string, unknown>;
    opts: Record<string, unknown>;
}

type ConsumerCheck = (t: TestContext) => void | Promise<void>;

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rootRequire = createRequire(path.join(repository, 'package.json'));
const semver: Semver = rootRequire('semver');
const readJson = <Value,>(file: string): Value => JSON.parse(fs.readFileSync(file, 'utf8'));
const pkg: RootManifest = readJson(path.join(repository, 'package.json'));
const record: SecurityRecord = readJson(path.join(repository, securityRecord));

function lockedName(pattern: string): string {
    const at = pattern.indexOf('@', 1);
    const range = pattern.slice(at + 1);
    if (!range.startsWith('npm:')) return pattern.slice(0, at);
    const target = range.slice('npm:'.length);
    return target.slice(0, target.indexOf('@', 1));
}

function lockedPackages(text: string): LockedPackage[] {
    const entries: LockedPackage[] = [];
    let current: LockedPackage | null = null;
    for (const line of text.split('\n')) {
        if (line !== '' && !line.startsWith(' ') && !line.startsWith('#') && line.endsWith(':')) {
            const names = [...new Set(line.slice(0, -1).split(', ').map((pattern) => lockedName(pattern.replace(/^"|"$/g, ''))))];
            assert.equal(names.length, 1, `one package per lock entry: ${line}`);
            current = {name: names[0]};
            entries.push(current);
        } else if (current && line.startsWith('  version ')) {
            current.version = line.slice('  version '.length).replace(/^"|"$/g, '');
        }
    }
    return entries;
}

function lockedEntries(text: string): LockedEntry[] {
    const entries: LockedEntry[] = [];
    let current: LockedEntry | null = null;
    let dependencies = false;
    for (const line of text.split('\n')) {
        if (line !== '' && !line.startsWith(' ') && !line.startsWith('#') && line.endsWith(':')) {
            const patterns = line.slice(0, -1).split(', ').map((pattern) => pattern.replace(/^"|"$/g, ''));
            current = {name: lockedName(patterns[0]), patterns, dependencies: {}};
            entries.push(current);
            dependencies = false;
        } else if (current && line.startsWith('  version ')) {
            current.version = line.slice('  version '.length).replace(/^"|"$/g, '');
        } else if (current && /^ {2}(?:dependencies|optionalDependencies):$/.test(line)) {
            dependencies = true;
        } else if (current && dependencies && line.startsWith('    ')) {
            const match = line.match(/^ {4}"?([^" ]+)"? "?([^"]+)"?$/);
            assert.ok(match, `a dependency line: ${line}`);
            current.dependencies[match[1]] = match[2];
        } else {
            dependencies = false;
        }
    }
    return entries;
}

function lockedForces(entries: LockedEntry[], overrides: ToolOverride[]): string[] {
    const targets = overrides.map((override) => ({...override, ...overrideTarget(override.selector)}));
    const forces = new Set<string>();
    for (const entry of entries) {
        for (const [name, range] of Object.entries(entry.dependencies)) {
            if (!semver.validRange(range)) continue;
            const candidates = targets.filter((target) => target.name === name);
            const resolved = entries.find((other) => other.patterns.includes(`${name}@${range}`));
            assert.ok(resolved, `${name}@${range} is locked`);
            if (semver.satisfies(resolved.version, range)) continue;
            const matching = candidates.filter((target) => target.version === resolved.version);
            const override = matching.find((target) => target.parent === entry.name) ?? matching.find((target) => target.parent === null);
            forces.add(override ? `${override.selector} forces ${entry.name}@${entry.version} (${range})` : `unrecorded ${entry.name}@${entry.version} gets ${name}@${resolved.version} for ${range}`);
        }
    }
    return [...forces].sort();
}

function toolTestTitles(folder: string): Set<string> {
    const titles = new Set<string>();
    for (const file of fs.readdirSync(path.join(repository, folder)).filter((name) => name.endsWith('.test.mjs'))) {
        for (const match of fs.readFileSync(path.join(repository, folder, file), 'utf8').matchAll(/^test\('((?:[^'\\]|\\.)*)'/gm)) {
            titles.add(`${file}: ${match[1].replace(/\\'/g, "'")}`);
        }
    }
    return titles;
}

function assertToolOverrides(overrides: ToolOverride[], titles: Set<string>): void {
    for (const override of overrides) {
        const {name, parent} = overrideTarget(override.selector);
        for (const id of override.advisories) {
            const advisory = record.advisories[id];
            assert.equal(advisory.package, name, `${override.selector} cites ${id}`);
            assert.equal(advisory.vulnerable.some((range) => semver.satisfies(override.version, range)), false, `${override.selector} ${override.version} is inside ${id}`);
        }
        for (const force of override.forces) {
            if (parent !== null) assert.equal(force.consumer, parent, override.selector);
            assert.equal(semver.satisfies(override.version, force.range), false, `${force.consumer} ${force.range} admits ${override.version}`);
            assert.ok(titles.has(force.test), `${override.selector} for ${force.consumer}: ${force.test}`);
        }
    }
}

function advisoryFindings(entries: LockedPackage[], advisories: Record<string, Advisory>, unaffected: UnaffectedCopies[] = []): string[] {
    const excepted = new Set(unaffected.flatMap(({advisory, package: name, versions}) => versions.map((version) => `${advisory} ${name}@${version}`)));
    const findings: string[] = [];
    for (const {name, version} of entries) {
        for (const [id, advisory] of Object.entries(advisories)) {
            if (advisory.package !== name || excepted.has(`${id} ${name}@${version}`)) continue;
            if (advisory.vulnerable.some((range) => semver.satisfies(version, range))) findings.push(`${name}@${version} ${id}`);
        }
    }
    return findings;
}

function installedPackages(): InstalledPackage[] {
    const seen = new Set<string>();
    const packages: InstalledPackage[] = [];
    const visit = (directory: string): void => {
        if (!fs.existsSync(directory)) return;
        for (const entry of fs.readdirSync(directory)) {
            if (entry.startsWith('.')) continue;
            const full = path.join(directory, entry);
            if (entry.startsWith('@')) {
                visit(full);
                continue;
            }
            const real = fs.realpathSync(full);
            const manifest = path.join(real, 'package.json');
            if (seen.has(real) || !fs.existsSync(manifest)) continue;
            seen.add(real);
            packages.push({directory: real, manifest: readJson<InstalledManifest>(manifest)});
            visit(path.join(real, 'node_modules'));
        }
    };
    visit(path.join(repository, 'node_modules'));
    visit(path.join(repository, 'tooling/node_modules'));
    return packages;
}

function installedVersion(directory: string, name: string): string | null {
    for (let current = directory; ; current = path.dirname(current)) {
        const manifest = path.join(current, 'node_modules', name, 'package.json');
        if (fs.existsSync(manifest)) return readJson<InstalledManifest>(manifest).version;
        if (path.dirname(current) === current) return null;
    }
}

function packageDirectory(name: string, from = repository): string {
    for (let current = from; ; current = path.dirname(current)) {
        const directory = path.join(current, 'node_modules', name);
        if (fs.existsSync(path.join(directory, 'package.json'))) return fs.realpathSync(directory);
        if (path.dirname(current) === current) throw new Error(`${name} is not installed above ${from}`);
    }
}

function requireFrom(directory: string): NodeJS.Require {
    return createRequire(path.join(directory, 'package.json'));
}

async function importFrom<Module>(directory: string, name: string): Promise<Module> {
    return import(pathToFileURL(requireFrom(directory).resolve(name)).href);
}

function temporaryDirectory(t: TestContext): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-security-'));
    t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
    return directory;
}

function forceKey(selector: string, consumer: string, version: string): string {
    return `${selector} forces ${consumer}@${version}`;
}

const locked = lockedPackages(fs.readFileSync(path.join(repository, 'yarn.lock'), 'utf8'));
const recordedForces = record.overrides.flatMap((override) => override.forces.map((force) => forceKey(override.selector, force.consumer, force.version)));

test('the security record matches package.json and rejects unrecorded or drifted overrides', () => {
    assert.equal(checkSecurityOverrides(pkg, record), record.overrides.length);
    const [first] = record.overrides;
    const drifted = {...pkg, resolutions: {...pkg.resolutions, [first.selector]: '0.0.1'}};
    assert.throws(() => checkSecurityOverrides(drifted, record), /must be/);
    const missing = {...pkg, resolutions: {...pkg.resolutions}};
    delete missing.resolutions[first.selector];
    assert.throws(() => checkSecurityOverrides(missing, record), /must be/);
    const unrecorded = {...pkg, resolutions: {...pkg.resolutions, '**/metro/ws': '7.5.15'}};
    assert.throws(() => checkSecurityOverrides(unrecorded, record), /record it/);
    const uncited = {...record, overrides: [{...first, advisories: ['GHSA-0000-0000-0000']}, ...record.overrides.slice(1)]};
    assert.throws(() => checkSecurityOverrides(pkg, uncited), /recorded advisories/);
});

test('override selectors name the overridden package and the consumer they are scoped to', () => {
    assert.deepEqual(overrideTarget('@grpc/grpc-js'), {name: '@grpc/grpc-js', parent: null});
    assert.deepEqual(overrideTarget('**/app-builder-lib/@electron/asar'), {name: '@electron/asar', parent: 'app-builder-lib'});
    assert.deepEqual(overrideTarget('**/@sentry/bundler-plugins/glob'), {name: 'glob', parent: '@sentry/bundler-plugins'});
    assert.deepEqual(overrideTarget('@yify/tooling/**/ts-api-utils'), {name: 'ts-api-utils', parent: null});
});

test('every recorded advisory range is a valid semver range for one package', () => {
    for (const [id, advisory] of Object.entries(record.advisories)) {
        assert.match(id, /^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/);
        assert.ok(advisory.vulnerable.length > 0, id);
        for (const range of advisory.vulnerable) assert.ok(semver.validRange(range), `${id}: ${range}`);
    }
});

test('each override moves its package outside the advisories it cites for that package', () => {
    for (const override of record.overrides) {
        const {name} = overrideTarget(override.selector);
        for (const id of override.advisories) {
            const advisory = record.advisories[id];
            if (advisory.package !== name) continue;
            assert.equal(advisory.vulnerable.some((range) => semver.satisfies(override.version, range)), false, `${override.selector} ${override.version} is inside ${id}`);
        }
    }
});

test('no locked version falls inside a recorded advisory range', () => {
    assert.ok(locked.length > 1000);
    assert.deepEqual(advisoryFindings(locked, record.advisories, record.unaffected), []);
    const vulnerable = lockedPackages('"semver@^7.1.3", "semver@^7.7.4":\n  version "7.8.5"\n\n"tooling@npm:ws@^8":\n  version "8.22.0"\n');
    assert.deepEqual(advisoryFindings(vulnerable, record.advisories), ['semver@7.8.5 GHSA-rfgr-cjwv-66j6', 'ws@8.22.0 GHSA-37g9-w4hg-h9qr']);
});

test('the EAS CLI overrides match tools/eas-cli/package.json, and drift or an unrecorded override fails', () => {
    const easCli: RootManifest = readJson(path.join(repository, easCliManifest));
    assert.equal(checkEasCliOverrides(easCli, record), Object.keys(easCli.resolutions).length);
    const [first] = record.easCli;
    assert.throws(() => checkEasCliOverrides({...easCli, resolutions: {...easCli.resolutions, [first.selector]: '0.0.1'}}, record), /must be/);
    const missing = {...easCli, resolutions: {...easCli.resolutions}};
    delete missing.resolutions[first.selector];
    assert.throws(() => checkEasCliOverrides(missing, record), /but missing/);
    assert.throws(() => checkEasCliOverrides({...easCli, resolutions: {...easCli.resolutions, 'left-pad': '1.3.0'}}, record), /not recorded/);
    const uncited = {...record, easCli: [{...first, advisories: ['GHSA-0000-0000-0000']}, ...record.easCli.slice(1)]};
    assert.throws(() => checkEasCliOverrides(easCli, uncited), /unrecorded advisories/);
});

test('each EAS CLI override leaves its cited advisories and names an existing test for every consumer it forces', () => {
    const titles = toolTestTitles('tools/eas-cli');
    assert.ok(titles.size >= 20);
    assertToolOverrides(record.easCli, titles);
});

test('no version locked in tools/eas-cli/yarn.lock falls inside a recorded advisory range', () => {
    const easLocked = lockedPackages(fs.readFileSync(path.join(repository, 'tools/eas-cli/yarn.lock'), 'utf8'));
    assert.ok(easLocked.length > 300);
    assert.ok(easLocked.some((entry) => entry.name === 'eas-cli'));
    assert.deepEqual(advisoryFindings(easLocked, record.advisories, record.unaffected), []);
    for (const override of record.easCli) {
        const {name} = overrideTarget(override.selector);
        assert.ok(easLocked.some((entry) => entry.name === name && entry.version === override.version), `${name}@${override.version} is not locked`);
    }
});

test('the OpenSpec CLI overrides match tools/openspec/package.json, and drift or an unrecorded override fails', () => {
    const openspec: RootManifest = readJson(path.join(repository, openspecManifest));
    assert.equal(checkOpenSpecOverrides(openspec, record), Object.keys(openspec.resolutions).length);
    const [first] = record.openspec;
    assert.throws(() => checkOpenSpecOverrides({...openspec, resolutions: {...openspec.resolutions, [first.selector]: '0.0.1'}}, record), /must be/);
    const missing = {...openspec, resolutions: {...openspec.resolutions}};
    delete missing.resolutions[first.selector];
    assert.throws(() => checkOpenSpecOverrides(missing, record), /but missing/);
    assert.throws(() => checkOpenSpecOverrides({...openspec, resolutions: {...openspec.resolutions, 'left-pad': '1.3.0'}}, record), /not recorded in the openspec section/);
    const uncited = {...record, openspec: [{...first, advisories: ['GHSA-0000-0000-0000']}, ...record.openspec.slice(1)]};
    assert.throws(() => checkOpenSpecOverrides(openspec, uncited), /unrecorded advisories/);
    assert.throws(() => checkEasCliOverrides(openspec, record), /but missing/);
});

test('each OpenSpec CLI override leaves its cited advisories and names an existing test for every consumer it forces', () => {
    const titles = toolTestTitles('tools/openspec');
    assert.ok(titles.size >= 4);
    assert.ok(record.openspec.every((override) => override.forces.length > 0));
    assertToolOverrides(record.openspec, titles);
});

test('tools/openspec/yarn.lock locks no version inside a recorded advisory range and forces exactly the recorded consumers', () => {
    const openspec: RootManifest = readJson(path.join(repository, openspecManifest));
    const text = fs.readFileSync(path.join(repository, 'tools/openspec/yarn.lock'), 'utf8');
    const entries = lockedEntries(text);
    assert.deepEqual(entries.map(({name, version}) => ({name, version})), lockedPackages(text));
    assert.ok(entries.length > 40);
    assert.ok(entries.some((entry) => entry.name === '@fission-ai/openspec' && entry.version === openspec.devDependencies['@fission-ai/openspec']));
    assert.deepEqual(advisoryFindings(entries, record.advisories, record.unaffected), []);
    for (const override of record.openspec) {
        const {name} = overrideTarget(override.selector);
        assert.ok(entries.some((entry) => entry.name === name && entry.version === override.version), `${name}@${override.version} is not locked`);
    }
    const recorded = record.openspec.flatMap((override) => override.forces.map((force) => `${override.selector} forces ${force.consumer}@${force.version} (${force.range})`));
    assert.deepEqual(lockedForces(entries, record.openspec), [...new Set(recorded)].sort());
    const loosened = lockedEntries('skills@1.10.1:\n  version "1.10.1"\n  dependencies:\n    tar "^7.5.22"\n    "@scope/other" "^1.0.0"\n\n"@scope/other@^1.0.0":\n  version "1.2.0"\n\ntar@^7.5.22:\n  version "8.1.9"\n');
    assert.deepEqual(loosened[0].dependencies, {tar: '^7.5.22', '@scope/other': '^1.0.0'});
    assert.deepEqual(lockedForces(loosened, []), ['unrecorded skills@1.10.1 gets tar@8.1.9 for ^7.5.22']);
    assert.deepEqual(lockedForces(loosened, [{selector: 'semver', version: '7.8.0', advisories: [], forces: []}]), ['unrecorded skills@1.10.1 gets tar@8.1.9 for ^7.5.22']);
    assert.deepEqual(lockedForces(loosened, [{selector: 'tar', version: '8.1.9', advisories: [], forces: []}]), ['tar forces skills@1.10.1 (^7.5.22)']);
    assert.deepEqual(lockedForces(loosened, [{selector: 'tar', version: '8.2.0', advisories: [], forces: []}]), ['unrecorded skills@1.10.1 gets tar@8.1.9 for ^7.5.22']);
});

test('each unaffected exception names a locked copy inside its advisory range', () => {
    for (const {advisory, package: name, versions} of record.unaffected) {
        assert.equal(record.advisories[advisory].package, name);
        for (const version of versions) {
            assert.ok(locked.some((entry) => entry.name === name && entry.version === version), `${name}@${version} is not locked`);
            assert.ok(record.advisories[advisory].vulnerable.some((range) => semver.satisfies(version, range)), `${name}@${version} is outside ${advisory}`);
        }
    }
});

test('the excepted plist copies parse only XML and ship no binary parser', () => {
    const exception = record.unaffected.find((entry) => entry.advisory === 'GHSA-rwwr-mcmf-whxp');
    const copies = installedPackages().filter(({manifest}) => manifest.name === 'plist');
    assert.deepEqual([...new Set(copies.map(({manifest}) => manifest.version))].sort(), exception!.versions);
    for (const {directory} of copies) {
        assert.deepEqual(Object.keys(rootRequire(directory) as object).sort(), ['build', 'parse']);
        const sources = (fs.readdirSync(directory, {recursive: true}) as string[]).filter((file) => file.endsWith('.js'));
        for (const file of sources) assert.doesNotMatch(fs.readFileSync(path.join(directory, file), 'utf8'), /bplist|parseBinary/, file);
    }
});

test('the installed tree forces exactly the recorded consumers outside their declared ranges', () => {
    const versions = new Map<string, Override[]>();
    for (const override of record.overrides) {
        const {name} = overrideTarget(override.selector);
        versions.set(name, [...(versions.get(name) ?? []), override]);
    }
    const discovered = new Set<string>();
    for (const {directory, manifest} of installedPackages()) {
        for (const section of ['dependencies', 'optionalDependencies'] as const) {
            for (const [name, range] of Object.entries(manifest[section] ?? {})) {
                if (!versions.has(name) || !semver.validRange(range)) continue;
                const version = installedVersion(directory, name);
                if (version === null || semver.satisfies(version, range)) continue;
                const candidates = versions.get(name)!.filter((override) => override.version === version);
                const selector = candidates.find((override) => overrideTarget(override.selector).parent === manifest.name)
                    ?? candidates.find((override) => overrideTarget(override.selector).parent === null);
                discovered.add(selector ? forceKey(selector.selector, manifest.name, manifest.version) : `unrecorded ${manifest.name}@${manifest.version} gets ${name}@${version} for ${range}`);
            }
        }
    }
    assert.deepEqual([...discovered].sort(), [...recordedForces].sort());
    for (const override of record.overrides) {
        const {name, parent} = overrideTarget(override.selector);
        for (const force of override.forces) {
            if (parent !== null) assert.equal(force.consumer, parent, override.selector);
            const directory = packageDirectory(force.consumer);
            const manifest: InstalledManifest = readJson(path.join(directory, 'package.json'));
            assert.equal(manifest.version, force.version, force.consumer);
            assert.equal(manifest.dependencies![name], force.range, `${force.consumer} declares ${name}`);
            assert.equal(installedVersion(directory, name), override.version, `${force.consumer} loads ${name}`);
        }
    }
});

const consumerChecks = new Map<string, ConsumerCheck>();

consumerChecks.set(forceKey('@grpc/grpc-js', '@firebase/firestore', '4.20.0'), async () => {
    const firestoreDirectory = packageDirectory('@firebase/firestore');
    const grpc: typeof import('@grpc/grpc-js') = requireFrom(firestoreDirectory)('@grpc/grpc-js');
    assert.equal(installedVersion(firestoreDirectory, '@grpc/grpc-js'), '1.14.7');
    const {initializeApp, deleteApp}: typeof import('firebase/app') = rootRequire('firebase/app');
    const {getFirestore, connectFirestoreEmulator, doc, getDoc, terminate, setLogLevel}: typeof import('firebase/firestore') = rootRequire('firebase/firestore');
    setLogLevel('silent');
    const server = new grpc.Server();
    const requests: ListenRequest[] = [];
    const identity = (value: Buffer) => value;
    server.register('/google.firestore.v1.Firestore/Listen', (call: ServerDuplexStream<Buffer, Buffer>) => {
        call.on('error', () => {});
        call.on('data', (chunk: Buffer) => {
            requests.push({metadata: call.metadata.getMap(), body: chunk.toString('latin1')});
            call.emit('error', {code: grpc.status.UNAVAILABLE, details: 'test server'});
        });
    }, identity, identity, 'bidi');
    const port = await new Promise<number>((resolve, reject) => {
        server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, bound) => (error ? reject(error) : resolve(bound)));
    });
    const app = initializeApp({projectId: 'demo-yify', apiKey: 'test'}, `security-overrides-${process.pid}`);
    const db = getFirestore(app);
    try {
        connectFirestoreEmulator(db, '127.0.0.1', port);
        await assert.rejects(getDoc(doc(db, 'probes/grpc')), (error: {code: string}) => error.code === 'unavailable');
    } finally {
        await terminate(db);
        await deleteApp(app);
        server.forceShutdown();
    }
    assert.ok(requests.length > 0);
    assert.equal(requests[0].metadata['google-cloud-resource-prefix'], 'projects/demo-yify/databases/(default)');
    assert.match(String(requests[0].metadata['user-agent']), /^grpc-node-js\/1\.14\.7/);
    assert.ok(requests[0].body.includes('projects/demo-yify/databases/(default)/documents/probes/grpc'));
});

consumerChecks.set(forceKey('**/@expo/fingerprint/minimatch', '@expo/fingerprint', '0.22.0'), () => {
    const directory = packageDirectory('@expo/fingerprint');
    assert.equal(installedVersion(directory, 'minimatch'), '11.0.13');
    const {DEFAULT_IGNORE_PATHS}: {DEFAULT_IGNORE_PATHS: string[]} = requireFrom(directory)('@expo/fingerprint');
    const {buildPathMatchObjects, buildDirMatchObjects, isIgnoredPathWithMatchObjects}: FingerprintPaths = rootRequire(path.join(directory, 'build/utils/Path.js'));
    const objects = buildPathMatchObjects([...DEFAULT_IGNORE_PATHS, '!**/android/build/keep.txt']);
    const expected = {
        'android/build/outputs/apk/release/app-release.apk': true,
        'android/build/keep.txt': false,
        'android/app/src/main/AndroidManifest.xml': false,
        'ios/Pods/Headers/x.h': true,
        'ios/Yify.xcworkspace/xcuserdata/me.xcuserdatad/x': true,
        '../../node_modules/foo/build/Release/addon.node': true,
        'assets/.DS_Store': true,
        'app.json': true,
        'src/app.json': false,
        'package.json': false,
        'node_modules/expo-sqlite/ios/sqlite3.c': true,
        'node_modules/expo-sqlite/ios/sqlite3.m': false,
    };
    for (const [file, ignored] of Object.entries(expected)) assert.equal(isIgnoredPathWithMatchObjects(file, objects), ignored, file);
    const directories = (patterns: string[]) => buildDirMatchObjects(buildPathMatchObjects(patterns)).map((object) => object.pattern);
    assert.deepEqual(directories(['**/android/build/**/*', '**/ios/Pods/**/*', 'ios/build/']), ['**/android/build', '**/ios/Pods', 'ios/build']);
    assert.deepEqual(directories(['**/android/build/**/*', '**/ios/Pods/**/*', '!**/android/build/keep.txt']), ['**/ios/Pods']);
});

consumerChecks.set(forceKey('**/@typescript-eslint/typescript-estree/minimatch', '@typescript-eslint/typescript-estree', '8.72.1'), () => {
    const tooling = packageDirectory('@typescript-eslint/typescript-estree', path.join(repository, 'tooling'));
    const root = packageDirectory('@typescript-eslint/typescript-estree');
    assert.notEqual(tooling, root);
    for (const directory of [tooling, root]) assert.equal(installedVersion(directory, 'minimatch'), '11.0.13');
    assert.equal(typeof (requireFrom(root)('typescript') as {createSourceFile?: unknown}).createSourceFile, 'undefined');
    assert.throws(() => rootRequire(path.join(root, 'dist/useProgramFromProjectService.js')));
    const {useProgramFromProjectService: programFromProjectService}: {useProgramFromProjectService: (settings: ProjectServiceSettings, parseSettings: ParseSettings, hasFullTypeInformation: boolean, defaultProjectMatchedFiles: Set<string>) => unknown} = rootRequire(path.join(tooling, 'dist/useProgramFromProjectService.js'));
    const usesDefaultProject = (file: string, allowDefaultProject: string[] | undefined): boolean => {
        const service = {
            host: {getCurrentDirectory: () => repository},
            setHostConfiguration: () => {},
            getScriptInfo: (fileName: string) => ({fileName}),
            openClientFile: () => {
                throw Object.assign(new Error('outside the default project'), {code: 'OUTSIDE'});
            },
            getDefaultProjectForFile: () => ({getLanguageService: () => ({getProgram: () => undefined})}),
        };
        const parseSettings = {filePath: path.join(repository, file), tsconfigRootDir: repository, extraFileExtensions: [], codeFullText: '', singleRun: true};
        try {
            programFromProjectService({service, allowDefaultProject, lastReloadTimestamp: 0}, parseSettings, false, new Set());
            return true;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'OUTSIDE') throw error;
            return false;
        }
    };
    assert.equal(usesDefaultProject('eslint.config.js', ['*.js']), true);
    assert.equal(usesDefaultProject('scripts/check.mjs', ['*.js']), false);
    assert.equal(usesDefaultProject('scripts/check.mjs', ['scripts/*.mjs']), true);
    assert.equal(usesDefaultProject('.github/check.js', ['*/*.js']), true);
    assert.equal(usesDefaultProject('src/a.ts', ['src/{a,b}.ts']), true);
    assert.equal(usesDefaultProject('src/a.ts', undefined), false);
});

const appBuilder = () => packageDirectory('app-builder-lib');

consumerChecks.set(forceKey('**/app-builder-lib/minimatch', 'app-builder-lib', '26.18.0'), () => {
    assert.equal(installedVersion(appBuilder(), 'minimatch'), '11.0.13');
    const {FileMatcher}: {FileMatcher: new (from: string, to: string, macroExpander: (pattern: string) => string, patterns: string[]) => {createFilter: () => (file: string, stat: FileStat) => boolean}} = rootRequire(path.join(appBuilder(), 'out/fileMatcher.js'));
    const config: ElectronBuilderConfig = rootRequire(path.join(repository, 'electron-builder.ts')).default;
    const filter = new FileMatcher(repository, path.join(repository, 'app'), (value) => value, config.files).createFilter();
    const file: FileStat = {isDirectory: () => false};
    const directory: FileStat = {isDirectory: () => true};
    const expected: [string, FileStat, boolean][] = [
        ['desktop', directory, true],
        ['desktop/main.cts', file, true],
        ['desktop/assets/icon.png', file, true],
        ['desktop/app.test.mts', file, false],
        ['desktop/screenshot.cts', file, false],
        ['config', directory, true],
        ['config/brand.json', file, true],
        ['config/webHeaders.cjs', file, true],
        ['config/other.json', file, false],
        ['package.json', file, true],
        ['src', directory, false],
        ['src/app.ts', file, false],
        ['.env', file, false],
    ];
    for (const [relative, stat, included] of expected) assert.equal(filter(path.join(repository, relative), stat), included, relative);
});

consumerChecks.set(forceKey('**/app-builder-lib/@electron/asar', 'app-builder-lib', '26.18.0'), async (t) => {
    assert.equal(installedVersion(appBuilder(), '@electron/asar'), '4.3.4');
    const scratch = temporaryDirectory(t);
    const source = path.join(scratch, 'app');
    fs.mkdirSync(path.join(source, 'lib'), {recursive: true});
    fs.writeFileSync(path.join(source, 'main.js'), 'require("./lib/util.js");\n');
    fs.writeFileSync(path.join(source, 'package.json'), '{"name":"probe","main":"main.js"}\n');
    fs.writeFileSync(path.join(source, 'lib/util.js'), 'module.exports = 1;\n');
    fs.symlinkSync('util.js', path.join(source, 'lib/alias.js'));
    const files = ['lib', 'lib/alias.js', 'lib/util.js', 'main.js', 'package.json'].map((file) => path.join(source, file));
    const resources = path.join(scratch, 'resources');
    fs.mkdirSync(resources);
    const {AsarPackager}: {AsarPackager: new (packager: {info: {getWorkspaceRoot: () => Promise<string>}}, options: AsarPackagerOptions) => {pack: (fileSets: AsarFileSet[]) => Promise<void>}} = rootRequire(path.join(appBuilder(), 'out/asar/asarUtil.js'));
    const packager = new AsarPackager({info: {getWorkspaceRoot: async () => scratch}}, {resourcePath: resources, defaultDestination: path.join(resources, 'app'), options: {smartUnpack: false}});
    await packager.pack([{src: source, destination: path.join(resources, 'app'), files, metadata: new Map(files.map((file) => [file, fs.lstatSync(file)]))}]);
    const archive = path.join(resources, 'app.asar');
    const {checkFileInArchive}: {checkFileInArchive: (archive: string, file: string, messagePrefix: string) => Promise<{size: number}>} = rootRequire(path.join(appBuilder(), 'out/asar/asarFileChecker.js'));
    assert.equal((await checkFileInArchive(archive, 'main.js', 'Application entry file')).size, 26);
    await assert.rejects(checkFileInArchive(archive, 'missing.js', 'Application entry file'), /Application entry file "missing\.js"/);
    const asar = await importFrom<Asar>(appBuilder(), '@electron/asar');
    assert.deepEqual(asar.listPackage(archive, {isPack: false}), ['/lib', '/lib/alias.js', '/lib/util.js', '/main.js', '/package.json']);
    assert.equal(asar.extractFile(archive, 'lib/util.js').toString(), 'module.exports = 1;\n');
    assert.deepEqual(asar.statFile(archive, 'lib/alias.js', false), {link: 'lib/util.js'});
});

consumerChecks.set(forceKey('**/app-builder-lib/@electron/universal', 'app-builder-lib', '26.18.0'), async () => {
    assert.equal(installedVersion(appBuilder(), '@electron/universal'), '3.0.6');
    const config: ElectronBuilderConfig = rootRequire(path.join(repository, 'electron-builder.ts')).default;
    assert.deepEqual(config.mac.target, ['dmg', 'zip']);
    assert.equal(JSON.stringify(config).includes('universal'), false);
    const macPackager = fs.readFileSync(path.join(appBuilder(), 'out/macPackager.js'), 'utf8');
    assert.match(macPackager, /if \(arch === builder_util_1\.Arch\.universal\)/);
    assert.equal(typeof (await importFrom<{makeUniversalApp: unknown}>(appBuilder(), '@electron/universal')).makeUniversalApp, 'function');
});

consumerChecks.set(forceKey('**/app-builder-lib/tar', 'app-builder-lib', '26.18.0'), async (t) => {
    const tar: Tar = requireFrom(appBuilder())('tar');
    assert.equal(installedVersion(appBuilder(), 'tar'), '8.1.9');
    const scratch = temporaryDirectory(t);
    const source = path.join(scratch, 'toolset');
    fs.mkdirSync(path.join(source, 'top/bin'), {recursive: true});
    fs.writeFileSync(path.join(source, 'top/bin/tool'), '#!/bin/sh\necho ok\n', {mode: 0o755});
    fs.writeFileSync(path.join(source, 'top/readme.txt'), 'toolset');
    const archive = path.join(scratch, 'toolset.tar.gz');
    await tar.create({file: archive, gzip: true, cwd: source}, ['top']);
    const {extractArchive}: {extractArchive: (file: string, output: string) => Promise<void>} = rootRequire(path.join(appBuilder(), 'out/util/electronGet.js'));
    const output = path.join(scratch, 'extracted');
    await extractArchive(archive, output);
    assert.deepEqual(fs.readdirSync(output).sort(), ['bin', 'readme.txt']);
    assert.equal(fs.readFileSync(path.join(output, 'readme.txt'), 'utf8'), 'toolset');
    assert.equal(fs.statSync(path.join(output, 'bin/tool')).mode & 0o777, 0o755);
});

consumerChecks.set(forceKey('**/app-builder-lib/semver', 'app-builder-lib', '26.18.0'), async () => {
    assert.equal(installedVersion(appBuilder(), 'semver'), '7.8.6');
    const {normalizePackageData}: {normalizePackageData: (data: {name: string; version: string}) => void} = rootRequire(path.join(appBuilder(), 'out/util/normalizePackageData.js'));
    const data = {name: 'yify', version: 'v2.0.0'};
    normalizePackageData(data);
    assert.equal(data.version, '2.0.0');
    assert.throws(() => normalizePackageData({name: 'yify', version: 'next'}), /Invalid version: "next"/);
    const {ModuleManager}: {ModuleManager: new () => {semverSatisfies: (found: string, range: string) => boolean}} = rootRequire(path.join(appBuilder(), 'out/node-module-collector/moduleManager.js'));
    const modules = new ModuleManager();
    const ranges: [string, string, boolean][] = [['1.2.3', '^1.0.0', true], ['2.0.0', '^1.0.0', false], ['1.0.0', 'file:../local', true], ['7.8.6', '~7.7.3', false],
        ['1.0.0-beta.1', '>=1.0.0-0', true], ['3.0.0', '*', true], ['45.8.2', '45.8.2', true], ['4.2.0', '>=4.0.0', true]];
    for (const [found, range, satisfied] of ranges) assert.equal(modules.semverSatisfies(found, range), satisfied, `${found} ${range}`);
    const {getElectronVersionFromInstalled}: {getElectronVersionFromInstalled: (projectDir: string) => Promise<string | null>} = rootRequire(path.join(appBuilder(), 'out/electron/electronVersion.js'));
    assert.equal(await getElectronVersionFromInstalled(repository), pkg.devDependencies.electron);
});

consumerChecks.set(forceKey('**/@electron/rebuild/node-gyp', '@electron/rebuild', '4.2.1'), async () => {
    const rebuild = packageDirectory('@electron/rebuild');
    assert.equal(installedVersion(rebuild, 'node-gyp'), '13.2.0');
    const entry = requireFrom(rebuild).resolve('node-gyp');
    assert.match(fs.readFileSync(path.join(rebuild, 'lib/module-type/node-gyp/worker.js'), 'utf8'), /^import NodeGypRunner from 'node-gyp';/);
    const {default: NodeGypRunner}: {default: () => NodeGyp} = await import(pathToFileURL(entry).href);
    const nodeGyp = NodeGypRunner();
    nodeGyp.parseArgv(['node', 'node-gyp', 'rebuild', '--target=45.8.2', '--arch=arm64', '--dist-url=https://electronjs.org/headers', '--build-from-source']);
    assert.deepEqual(nodeGyp.todo, [{name: 'rebuild', args: []}]);
    assert.equal(typeof nodeGyp.commands.rebuild, 'function');
    assert.equal(nodeGyp.opts.target, '45.8.2');
    assert.equal(nodeGyp.opts.arch, 'arm64');
    const config: ElectronBuilderConfig = rootRequire(path.join(repository, 'electron-builder.ts')).default;
    assert.equal(await config.beforeBuild({}), false);
    assert.match(fs.readFileSync(path.join(appBuilder(), 'out/packager.js'), 'utf8'), /if \(!performDependenciesInstallOrRebuild\) {\s+return;/);
});

consumerChecks.set(forceKey('**/@sentry/bundler-plugins/glob', '@sentry/bundler-plugins', '10.78.2'), async (t) => {
    const directory = packageDirectory('@sentry/bundler-plugins');
    assert.equal(installedVersion(directory, 'glob'), '14.0.6');
    const {globFiles}: {globFiles: (patterns: string[], options: {cwd?: string; ignore?: string[]}) => Promise<string[]>} = requireFrom(directory)('@sentry/bundler-plugins/core');
    const scratch = temporaryDirectory(t);
    for (const file of ['dist/a.js', 'dist/a.js.map', 'dist/nested/b.js.map', 'dist/.hidden/c.js.map', 'dist/skip/d.js.map']) {
        fs.mkdirSync(path.dirname(path.join(scratch, file)), {recursive: true});
        fs.writeFileSync(path.join(scratch, file), '{}');
    }
    const relative = (files: string[]) => files.map((file) => path.relative(scratch, file)).sort();
    assert.deepEqual(relative(await globFiles(['**/*.map'], {cwd: scratch, ignore: ['dist/skip/**']})), ['dist/a.js.map', 'dist/nested/b.js.map']);
    assert.deepEqual(relative(await globFiles([path.join(scratch, 'dist/**/*.js')], {})), ['dist/a.js']);
    assert.deepEqual(relative(await globFiles(['dist/**/*.map'], {cwd: scratch, ignore: [path.join(scratch, 'dist/nested/**')]})), ['dist/a.js.map', 'dist/skip/d.js.map']);
    const babelPlugin = spawnSync(process.execPath, ['-e', 'require("@sentry/bundler-plugins/babel-plugin"); console.log(Object.keys(require.cache).filter((file) => /[\\\\/]glob[\\\\/]/.test(file)).length);'], {cwd: repository, encoding: 'utf8'});
    assert.equal(babelPlugin.status, 0, babelPlugin.stderr);
    assert.equal(babelPlugin.stdout.trim(), '0');
});

test('every forced consumer has a runtime check', () => {
    assert.deepEqual([...consumerChecks.keys()].sort(), [...recordedForces].sort());
});

for (const [key, check] of consumerChecks) test(key, check);
