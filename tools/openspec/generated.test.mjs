import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const directory = dirname(fileURLToPath(import.meta.url));
const repository = resolve(directory, '../..');
const cli = join(directory, 'node_modules/.bin/openspec');
const pinned = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).devDependencies['@fission-ai/openspec'];
const GENERATED = ['openspec', 'openspec-apply-change', 'openspec-archive-change', 'openspec-explore', 'openspec-propose', 'openspec-sync-specs', 'openspec-update-change'];
const PASSED = ['PATH', 'TMPDIR'];
const OWN_SETTINGS = /^(?:\.config|\.local\/share|\.local\/state)\/openspec\//;

function environment(home) {
    const passed = Object.fromEntries(PASSED.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]));
    return {...passed, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local/share'), XDG_STATE_HOME: join(home, '.local/state'), OPENSPEC_TELEMETRY: '0', CI: '1', NO_COLOR: '1'};
}

function openspec(t, args) {
    const home = mkdtempSync(join(tmpdir(), 'yify-openspec-home-'));
    t.after(() => rmSync(home, {recursive: true, force: true}));
    return {home, ...spawnSync(cli, args, {cwd: repository, env: environment(home), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000})};
}

function files(folder) {
    return readdirSync(folder, {recursive: true, withFileTypes: true}).filter((entry) => !entry.isDirectory()).map((entry) => join(entry.parentPath, entry.name));
}

function fingerprint(file) {
    const stat = lstatSync(file, {throwIfNoEntry: false});
    if (!stat) return 'missing';
    if (stat.isSymbolicLink()) return `link ${readlinkSync(file)}`;
    return stat.isFile() ? createHash('sha256').update(readFileSync(file)).digest('hex') : 'other';
}

function tree() {
    const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {cwd: repository, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
    assert.equal(listed.status, 0, listed.stderr);
    const names = [...new Set(listed.stdout.split('\0').filter((name) => name !== ''))].sort();
    assert.ok(names.includes('openspec/config.yaml') && names.includes('.agents/skills/openspec/SKILL.md'), 'git lists the working tree');
    return Object.fromEntries(names.map((name) => [name, fingerprint(join(repository, name))]));
}

function changed(before, after) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => before[name] !== after[name]).sort();
}

test('the OpenSpec CLI is handed a bare environment, and a changed, added or removed file is reported', () => {
    const given = environment('/home');
    assert.deepEqual(Object.keys(given).filter((name) => !PASSED.includes(name)).sort(), ['CI', 'HOME', 'NO_COLOR', 'OPENSPEC_TELEMETRY', 'USERPROFILE', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME']);
    assert.equal(given.OPENSPEC_TELEMETRY, '0');
    assert.deepEqual(changed({a: '1', b: '2'}, {a: '1', b: '3', c: '4'}), ['b', 'c']);
    assert.deepEqual(changed({a: '1', b: '2'}, {a: '1'}), ['b']);
});

test('the locked OpenSpec CLI is the pinned version', (t) => {
    const result = openspec(t, ['--version']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), pinned);
});

test('every OpenSpec spec and change validates strictly', (t) => {
    const result = openspec(t, ['validate', '--all', '--strict', '--no-interactive']);
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
});

test('the pinned OpenSpec CLI regenerates its skills unchanged, changes no other file here and writes only its own settings outside', (t) => {
    const skills = join(repository, '.agents/skills');
    assert.equal(readFileSync(join(skills, '.openspec-target'), 'utf8').trim(), 'codex');
    assert.match(readFileSync(join(repository, 'openspec/config.yaml'), 'utf8'), /^skillsScope: project$/m);
    for (const name of GENERATED) assert.match(readFileSync(join(skills, name, 'SKILL.md'), 'utf8'), new RegExp(`^---\\nname: ${name}\\n`), name);
    const before = tree();
    const result = openspec(t, ['update', '--force']);
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    assert.deepEqual(changed(before, tree()), [], `OpenSpec ${pinned} writes other files than the committed ones. Commit what yarn -s openspec update --force just wrote.`);
    const outside = files(result.home).map((file) => relative(result.home, file).split('\\').join('/')).sort();
    assert.deepEqual(outside.filter((file) => !OWN_SETTINGS.test(file)), [], 'the CLI wrote outside its own settings folders');
    assert.deepEqual(outside.filter((file) => /skill/i.test(file)), []);
});
