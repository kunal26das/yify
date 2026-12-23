import assert from 'node:assert/strict';
import {chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const easRequire = createRequire(require.resolve('eas-cli/package.json'));

test('EAS project archives keep the project prefix, links, writable directories and metadata through its installed tar dependency', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'eas-archive-'));
    const source = join(root, 'source');
    const assets = join(source, 'assets');
    mkdirSync(assets, {recursive: true});
    t.after(() => {
        chmodSync(assets, 0o755);
        rmSync(root, {recursive: true, force: true});
    });
    mkdirSync(join(source, 'src'));
    mkdirSync(join(source, '.git'));
    writeFileSync(join(source, 'app.json'), '{}');
    writeFileSync(join(source, 'src/index.ts'), 'export {};\n');
    writeFileSync(join(source, '.git/HEAD'), 'ref: refs/heads/main\n');
    symlinkSync('src/index.ts', join(source, 'entry.ts'));
    chmodSync(assets, 0o555);
    const {makeProjectTarballAsync, makeProjectMetadataFileAsync} = easRequire('eas-cli/build/build/utils/repository');
    const copiedModes = [];
    const tarball = await makeProjectTarballAsync({makeShallowCopyAsync: async (destination) => {
        cpSync(source, destination, {recursive: true, verbatimSymlinks: true});
        copiedModes.push(statSync(join(destination, 'assets')).mode & 0o777);
    }});
    t.after(() => rmSync(tarball.path, {force: true}));
    assert.deepEqual(copiedModes, [0o555]);
    assert.equal(statSync(tarball.path).size, tarball.size);
    const metadata = await makeProjectMetadataFileAsync(tarball.path);
    t.after(() => rmSync(metadata.path, {force: true}));
    assert.deepEqual(JSON.parse(readFileSync(metadata.path, 'utf8')).archiveContent.sort(), ['project/app.json', 'project/src/index.ts']);
    const tar = easRequire('tar');
    const entries = new Map();
    await tar.list({file: tarball.path, onentry: (entry) => { entries.set(entry.path, {type: entry.type, mode: entry.mode, linkpath: entry.linkpath}); }});
    assert.deepEqual(entries.get('project/src/'), {type: 'Directory', mode: 0o755, linkpath: undefined});
    assert.deepEqual(entries.get('project/assets/'), {type: 'Directory', mode: 0o755, linkpath: undefined});
    assert.equal(entries.get('project/entry.ts')?.type, 'SymbolicLink');
    assert.equal(entries.get('project/entry.ts')?.linkpath, 'src/index.ts');
    assert.equal(entries.get('project/.git/HEAD')?.type, 'File');
});
