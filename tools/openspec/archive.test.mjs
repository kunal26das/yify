import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import test from 'node:test';

const directory = dirname(fileURLToPath(import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const skills = join(directory, 'node_modules/skills');
const fromSkills = createRequire(join(skills, 'package.json'));

function downloadChunk() {
    const chunks = join(skills, 'dist/_chunks');
    const found = readdirSync(chunks).filter((name) => name.endsWith('.mjs') && /^export \{[^}]*\bdownloadSource\b/m.test(readFileSync(join(chunks, name), 'utf8')));
    assert.equal(found.length, 1, `one chunk of skills exports downloadSource, found ${found.join(', ') || 'none'}`);
    return join(chunks, found[0]);
}

async function serve(t, file) {
    const server = createServer((request, response) => {
        response.writeHead(200, {'content-type': 'application/gzip'});
        response.end(readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    return `http://127.0.0.1:${server.address().port}/demo-skill.tar.gz`;
}

test('the skills package downloads and extracts a skill archive through its installed tar dependency', async (t) => {
    const pinned = readJson(join(directory, 'package.json')).resolutions.tar;
    const installed = dirname(fromSkills.resolve('tar/package.json'));
    assert.equal(realpathSync(installed), realpathSync(join(directory, 'node_modules/tar')));
    assert.equal(readJson(join(installed, 'package.json')).version, pinned);
    assert.match(readFileSync(downloadChunk(), 'utf8'), /^import \* as tar from "tar";$/m);

    const tar = await import(pathToFileURL(fromSkills.resolve('tar')).href);
    const {downloadSource} = await import(pathToFileURL(downloadChunk()).href);
    const work = mkdtempSync(join(tmpdir(), 'yify-openspec-archive-'));
    t.after(() => rmSync(work, {recursive: true, force: true}));
    const source = join(work, 'source');
    mkdirSync(join(source, 'demo-skill/references'), {recursive: true});
    const skill = '---\nname: demo-skill\ndescription: Checks archive extraction.\n---\n\nRead references/notes.md.\n';
    writeFileSync(join(source, 'demo-skill/SKILL.md'), skill);
    writeFileSync(join(source, 'demo-skill/references/notes.md'), 'Notes.\n');
    symlinkSync('SKILL.md', join(source, 'demo-skill/LINK.md'));
    const archive = join(work, 'demo-skill.tar.gz');
    await tar.c({gzip: true, file: archive, cwd: source}, ['demo-skill']);
    const url = await serve(t, archive);

    const downloaded = await downloadSource(url);
    t.after(() => rmSync(downloaded.tempDir, {recursive: true, force: true}));
    assert.equal(downloaded.kind, 'archive');
    assert.equal(readFileSync(join(downloaded.rootDir, 'SKILL.md'), 'utf8'), skill);
    assert.equal(readFileSync(join(downloaded.rootDir, 'references/notes.md'), 'utf8'), 'Notes.\n');
    assert.equal(existsSync(join(downloaded.rootDir, 'LINK.md')), false);
    assert.deepEqual(readdirSync(downloaded.rootDir).sort(), ['SKILL.md', 'references']);

    await assert.rejects(downloadSource(url, {extractMaxFiles: 2}), {code: 'SKILLS_ARCHIVE_TOO_MANY_FILES'});
    await assert.rejects(downloadSource(url, {extractMaxBytes: 8}), {code: 'SKILLS_ARCHIVE_TOO_LARGE'});
});
