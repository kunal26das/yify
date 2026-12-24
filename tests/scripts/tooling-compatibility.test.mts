import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {transpileTs} from '../helpers/loadTs.mts';
import type {ToolingPatch} from '../../scripts/apply-tooling-compatibility.mts';
import type {Manifest} from '../../scripts/check-dependency-pins.mts';

interface CompiledModule<Exports> {
    exports: Partial<Exports>;
}

type ModuleFactory<Exports> = (exports: Partial<Exports>, require: (specifier: string) => unknown, module: CompiledModule<Exports>) => void;

interface FixtureExports {
    value: number;
    State: {Idle: number; Ready: number};
    view: {type: string; props: Record<string, unknown>};
}

interface GenericExports {
    identity: <Value,>(value: Value) => Value;
}

interface DynamicImportExports {
    load: () => Promise<{value: number}>;
}

interface WorkletExports {
    square: ((value: number) => number) & {__workletHash: number; __initData: {code: string}};
}

interface Versioned {
    version: string;
}

interface PackageManifest extends Versioned {
    name: string;
}

interface Babel7 {
    version: string;
    transformSync(code: string, options: {filename: string; babelrc: boolean; configFile: boolean; plugins: string[]}): {code?: string | null} | null;
}

interface LegacyTypeScript {
    version: string;
    ScriptTarget: {Latest: number};
    SyntaxKind: {VariableStatement: number};
    createSourceFile(fileName: string, sourceText: string, languageVersion: number): {parseDiagnostics: unknown[]; statements: {kind: number}[]};
}

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '../..');

test('Babel 8 preserves TypeScript values, CommonJS mocks and automatic JSX in test modules', () => {
    const source = `
        import type {MissingType} from './type-only';
        import dependency from './dependency';
        export enum State {Idle, Ready}
        export class Example {
            constructor(public state: State = State.Ready) {}
        }
        export const value: number = dependency(new Example().state);
        export const view = <span data-value={value} />;
    `;
    const code = transpileTs(source, path.join(root, 'tests/fixture.tsx'));
    const result: CompiledModule<FixtureExports> = {exports: {}};
    const imports: string[] = [];
    const mockRequire = (specifier: string): unknown => {
        imports.push(specifier);
        if (specifier === './dependency') return (value: number) => value + 4;
        return require(specifier);
    };
    (vm.runInThisContext(`(function(exports, require, module) {${code}\n})`) as ModuleFactory<FixtureExports>)(result.exports, mockRequire, result);
    assert.equal(result.exports.value, 5);
    assert.equal(result.exports.State!.Ready, 1);
    assert.equal(result.exports.view!.type, 'span');
    assert.equal(result.exports.view!.props['data-value'], 5);
    assert.equal(imports.includes('./type-only'), false);
});

test('test transforms reject invalid TypeScript instead of silently stripping it', () => {
    assert.throws(() => transpileTs('export const value: = 1;', path.join(root, 'tests/invalid.ts')));
});

test('plain TypeScript generic functions are not parsed as JSX', () => {
    const code = transpileTs('export const identity = <T>(value: T): T => value;', path.join(root, 'tests/generic.ts'));
    const result: CompiledModule<GenericExports> = {exports: {}};
    (vm.runInThisContext(`(function(exports, require, module) {${code}\n})`) as ModuleFactory<GenericExports>)(result.exports, require, result);
    assert.equal(result.exports.identity!(42), 42);
});

test('dynamic imports remain deferred and use the test loader mock boundary', async () => {
    const code = transpileTs('export const load = () => import("./native-sdk");', path.join(root, 'tests/dynamic.ts'));
    const result: CompiledModule<DynamicImportExports> = {exports: {}};
    const calls: string[] = [];
    const mockRequire = (specifier: string): unknown => {
        calls.push(specifier);
        return {value: 42};
    };
    (vm.runInThisContext(`(function(exports, require, module) {${code}\n})`) as ModuleFactory<DynamicImportExports>)(result.exports, mockRequire, result);
    assert.deepEqual(calls, []);
    const loaded = result.exports.load!();
    assert.deepEqual(calls, []);
    assert.equal((await loaded).value, 42);
    assert.deepEqual(calls, ['./native-sdk']);
});

test('native Worklets transform stays on Babel 7 while root tools use the requested majors', async t => {
    assert.match((require('@babel/core') as Versioned).version, /^8\./);
    assert.match((require('typescript/package.json') as Versioned).version, /^7\./);
    assert.match((require('eslint/package.json') as Versioned).version, /^10\./);
    const plugin: string = require('../../tooling/babel.cts');
    const babel: Babel7 = require('@yify/tooling/babel');
    assert.match(babel.version, /^7\./);
    assert.equal(plugin, require.resolve('react-native-worklets/plugin'));
    const temporary = await fs.mkdtemp(path.join(tmpdir(), 'yify-worklet-'));
    t.after(() => fs.rm(temporary, {recursive: true, force: true}));
    const filename = path.join(temporary, 'fixture.js');
    const source = 'export const square = (value) => { "worklet"; return value * value; };';
    await fs.writeFile(filename, source);
    const transformed = babel.transformSync(source, {
        filename,
        babelrc: false,
        configFile: false,
        plugins: [plugin],
    });
    const code = transpileTs(transformed!.code!, path.join(temporary, 'compiled.ts'));
    const result: CompiledModule<WorkletExports> = {exports: {}};
    (vm.runInThisContext(`(function(exports, require, module) {${code}\n})`) as ModuleFactory<WorkletExports>)(result.exports, require, result);
    assert.equal(result.exports.square!(6), 36);
    assert.equal(typeof result.exports.square!.__workletHash, 'number');
    assert.equal((vm.runInThisContext(result.exports.square!.__initData.code) as (value: number) => number)(7), 49);
});

test('tooling retains the current compilers alongside explicit legacy API adapters', () => {
    const toolingRequire = createRequire(path.join(root, 'tooling/package.json'));
    const pins: Record<string, string> = toolingRequire('./package.json').devDependencies;
    assert.equal((toolingRequire('@babel/core') as Versioned).version, pins['@babel/core']);
    assert.equal((toolingRequire('typescript7') as Versioned).version, pins.typescript7.split('@').at(-1));
    assert.match((toolingRequire('typescript7') as Versioned).version, /^7\./);
    assert.equal((toolingRequire('typescript/package.json') as PackageManifest).name, '@typescript/typescript6');
    assert.equal((toolingRequire('typescript/package.json') as PackageManifest).version, pins.typescript.split('@').at(-1));
    assert.equal(require('@yify/tooling/babel'), toolingRequire('babel7'));
    assert.equal((toolingRequire('babel7') as Versioned).version, pins.babel7.split('@').at(-1));
    assert.match((toolingRequire('babel7') as Versioned).version, /^7\./);
    const typescript: LegacyTypeScript = require('@yify/tooling/typescript');
    assert.equal(typescript, toolingRequire('typescript'));
    assert.match(typescript.version, /^6\./);
    const parsed = typescript.createSourceFile('fixture.ts', 'export const value: number = 42;', typescript.ScriptTarget.Latest);
    assert.equal(parsed.parseDiagnostics.length, 0);
    assert.equal(parsed.statements[0].kind, typescript.SyntaxKind.VariableStatement);
});

test('ESLint 10 still rejects architecture violations, invalid React lists and comments', async () => {
    const {ESLint}: typeof import('eslint') = require('eslint');
    const eslint = new ESLint({cwd: root});
    const [architecture] = await eslint.lintText(
        "import {APP_NAME} from '../config/app';\nexport const value = APP_NAME;\n",
        {filePath: 'src/core/domain/tooling-probe.ts'},
    );
    assert.ok(architecture.messages.some(message => message.ruleId === 'import/no-restricted-paths'));
    const [react] = await eslint.lintText('export const nodes = [<span />];\n', {
        filePath: 'src/features/home/tooling-probe.tsx',
    });
    assert.ok(react.messages.some(message => message.ruleId === 'react/jsx-key'));
    const [comment] = await eslint.lintText('export const value = 1;\n// explanation\n', {
        filePath: 'src/core/domain/tooling-probe.ts',
    });
    assert.ok(comment.messages.some(message => message.ruleId === 'yify/no-comments'));
    assert.equal(architecture.fatalErrorCount, 0);
    assert.equal(react.fatalErrorCount, 0);
    assert.equal(comment.fatalErrorCount, 0);
});

test('isolated tooling dependencies retain exact version enforcement', async () => {
    const {checkPins} = await import('../../scripts/check-dependency-pins.mts');
    const manifest: Manifest = require('../../tooling/package.json');
    assert.doesNotThrow(() => checkPins(manifest, 'tooling/package.json'));
    assert.throws(() => checkPins({devDependencies: {typescript: '^6.0.3'}}, 'tooling/package.json'), /must use an exact version/);
    for (const version of ['npm:@babel/core@7.29.7', 'npm:typescript@7.0.2', 'npm:@typescript/typescript6@6.0.2']) {
        assert.doesNotThrow(() => checkPins({devDependencies: {compiler: version}}, 'tooling/package.json'));
    }
    for (const version of ['npm:@babel/core@^7.29.7', 'npm:@babel/core@~7.29.7', 'npm:typescript@latest',
        'npm:typescript@7', 'npm:typescript', 'npm:@typescript/typescript6@>=6.0.2', 'npm:../compiler@1.0.0',
        'npm:typescript@7.0.2\n', 'file:./typescript', 'https://registry.npmjs.org/typescript/-/typescript-7.0.2.tgz']) {
        assert.throws(() => checkPins({devDependencies: {compiler: version}}, 'tooling/package.json'), /must use an exact version/);
    }
});

test('tooling import patches are idempotent and reject unreviewed source or anchors', async () => {
    const {preparePatch} = await import('../../scripts/apply-tooling-compatibility.mts');
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    const source = "const compiler = require('compiler');";
    const updated = "const compiler = require('@yify/tooling/compiler');";
    const patch = {
        package: 'test', file: 'index.js', before: hash(source), after: hash(updated),
        find: "require('compiler')", replace: "require('@yify/tooling/compiler')", count: 1,
    };
    assert.equal(preparePatch(source, patch), updated);
    assert.equal(preparePatch(updated, patch), updated);
    assert.throws(() => preparePatch(`${source}\n`, patch), /source hash changed/);
    assert.throws(() => preparePatch(source, {...patch, count: 2}), /anchor count changed/);
    assert.throws(() => preparePatch(source, {...patch, replace: 'different'}), /output hash changed/);
});

test('tooling patches verify every package version before writing any source', async t => {
    const {applyToolingCompatibility} = await import('../../scripts/apply-tooling-compatibility.mts');
    const temporary = await fs.mkdtemp(path.join(tmpdir(), 'yify-tooling-patch-'));
    t.after(() => fs.rm(temporary, {recursive: true, force: true}));
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    const source = 'before';
    const updated = 'after';
    const patches: ToolingPatch[] = ['first', 'second'].map(name => ({
        package: `node_modules/${name}`, version: '1.0.0', file: 'index.js',
        before: hash(source), after: hash(updated), find: source, replace: updated, count: 1,
    }));
    await fs.mkdir(path.join(temporary, 'tooling'), {recursive: true});
    await fs.writeFile(path.join(temporary, 'tooling/compatibility-patches.json'), JSON.stringify(patches));
    for (const patch of patches) {
        const directory = path.join(temporary, patch.package);
        await fs.mkdir(directory, {recursive: true});
        await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify({
            name: patch.package, version: patch.package.endsWith('second') ? '2.0.0' : '1.0.0',
        }));
        await fs.writeFile(path.join(directory, 'index.js'), source);
    }
    await assert.rejects(applyToolingCompatibility(temporary), /expected 1.0.0, installed 2.0.0/);
    assert.equal(await fs.readFile(path.join(temporary, patches[0].package, 'index.js'), 'utf8'), source);
    await fs.writeFile(path.join(temporary, patches[1].package, 'package.json'), JSON.stringify({name: 'second', version: '1.0.0'}));
    assert.equal(await applyToolingCompatibility(temporary), 2);
    assert.equal(await applyToolingCompatibility(temporary), 0);
});
