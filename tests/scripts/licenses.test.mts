import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import type {BrandConfig} from '@/core/config/brand';
import {
    buildLicenses, CANONICAL_URL, DESKTOP_PACKAGES, groupLicenseTexts, licenseField, licenseSummary, normalizeText, OUTPUT, productionPackages, renderLicensesPage,
} from '../../scripts/licenses/build-licenses.mts';
import type {PackageManifest} from '../../scripts/licenses/build-licenses.mts';

type FixtureManifest = PackageManifest & {devDependencies?: Readonly<Record<string, string>>};

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const brand: BrandConfig = JSON.parse(readFileSync(join(root, 'config/brand.json'), 'utf8'));
const MIT = 'MIT License\n\nCopyright (c) Example\n\nPermission is hereby granted, free of charge.';

function writePackage(directory: string, manifest: FixtureManifest, files: Readonly<Record<string, string>> = {}): void {
    mkdirSync(directory, {recursive: true});
    writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, name), text);
}

function fixture(): string {
    const directory = mkdtempSync(join(tmpdir(), 'licenses-'));
    writePackage(directory, {name: 'app', version: '1.0.0', dependencies: {alpha: '1.0.0', beta: '2.0.0'}, devDependencies: {tooling: '1.0.0'}});
    const modules = join(directory, 'node_modules');
    writePackage(join(modules, 'alpha'), {name: 'alpha', version: '1.0.0', license: 'MIT', dependencies: {shared: '1.0.0'}}, {LICENSE: `﻿${MIT.replaceAll('\n', '\r\n')}  \r\n`});
    writePackage(join(modules, 'beta'), {name: 'beta', version: '2.0.0', licenses: [{type: 'MIT'}, {type: 'Apache-2.0'}], dependencies: {shared: '2.0.0', alpha: '1.0.0'}}, {'LICENSE.md': MIT, NOTICE: 'Beta notice <b>'});
    writePackage(join(modules, 'beta', 'node_modules', 'shared'), {name: 'shared', version: '2.0.0', license: {type: 'ISC'}});
    writePackage(join(modules, 'shared'), {name: 'shared', version: '1.0.0'});
    writePackage(join(modules, 'tooling'), {name: 'tooling', version: '1.0.0', license: 'MIT'}, {LICENSE: MIT});
    writePackage(join(modules, 'electron'), {name: 'electron', version: '45.5.0', license: 'MIT'}, {LICENSE: MIT});
    return directory;
}

test('licenseField reads strings, objects and arrays, and reports a missing field', () => {
    assert.equal(licenseField({license: ' MIT '}), 'MIT');
    assert.equal(licenseField({license: {type: 'ISC'}}), 'ISC');
    assert.equal(licenseField({licenses: [{type: 'MIT'}, 'Apache-2.0']}), '(MIT OR Apache-2.0)');
    assert.equal(licenseField({licenses: [{type: 'BSD-3-Clause'}]}), 'BSD-3-Clause');
    assert.equal(licenseField({}), 'UNKNOWN');
    assert.equal(licenseField({license: ''}), 'UNKNOWN');
});

test('normalizeText drops a byte-order mark, carriage returns and trailing spaces', () => {
    assert.equal(normalizeText('﻿a  \r\nb\rc\n\n'), 'a\nb\nc');
});

test('the production tree follows dependencies from package.json, nested copies first, and adds the desktop runtime', () => {
    const directory = fixture();
    try {
        const packages = productionPackages(directory);
        assert.deepEqual(packages.map(({name, version, license, desktop}) => [name, version, license, desktop]), [
            ['alpha', '1.0.0', 'MIT', false],
            ['beta', '2.0.0', '(MIT OR Apache-2.0)', false],
            ['electron', '45.5.0', 'MIT', true],
            ['shared', '1.0.0', 'UNKNOWN', false],
            ['shared', '2.0.0', 'ISC', false],
        ]);
        const byName = Object.fromEntries(packages.map((entry) => [`${entry.name}@${entry.version}`, entry]));
        assert.equal(byName['alpha@1.0.0'].text, MIT);
        assert.equal(byName['beta@2.0.0'].text, `${MIT}\n\nBeta notice <b>`);
        assert.equal(byName['shared@1.0.0'].text, null);
        assert.deepEqual(DESKTOP_PACKAGES, ['electron']);
    } finally {
        rmSync(directory, {recursive: true, force: true});
    }
});

test('a dependency that is not installed names the package that requires it', () => {
    const directory = fixture();
    try {
        rmSync(join(directory, 'node_modules', 'beta', 'node_modules'), {recursive: true});
        rmSync(join(directory, 'node_modules', 'shared'), {recursive: true});
        assert.throws(() => productionPackages(directory), {message: 'shared, required by alpha@1.0.0, is not installed; run yarn install.'});
    } finally {
        rmSync(directory, {recursive: true, force: true});
    }
});

test('identical license texts are printed once and every package links to its text', () => {
    const directory = fixture();
    try {
        const packages = productionPackages(directory);
        const groups = groupLicenseTexts(packages);
        assert.deepEqual(groups.map((group) => [group.id, group.packages.map((entry) => entry.name)]), [
            ['license-1', ['alpha', 'electron']],
            ['license-2', ['beta']],
        ]);
        assert.deepEqual(licenseSummary(packages), [['MIT', 2], ['(MIT OR Apache-2.0)', 1], ['ISC', 1], ['UNKNOWN', 1]]);
        const html = renderLicensesPage(packages, brand);
        assert.match(html, new RegExp(`<link rel="canonical" href="${CANONICAL_URL.replaceAll('.', '\\.')}">`));
        assert.match(html, new RegExp(`<title>Open-source licenses · ${brand.appName}</title>`));
        assert.doesNotMatch(html, /<span class="app-name">App<\/span>/);
        assert.ok(html.includes('<tr><td>alpha</td><td>1.0.0</td><td><a href="#license-1">MIT</a></td></tr>'));
        assert.ok(html.includes('<tr><td>shared</td><td>1.0.0</td><td>UNKNOWN</td></tr>'));
        assert.ok(html.includes('Beta notice &lt;b&gt;'), 'license texts are escaped');
        assert.match(html, /4 packages in the app and 1 more in the desktop app; 2 distinct license texts\. 2 packages ship no license file/);
        const desktop = html.slice(html.indexOf('<h2 id="desktop">'), html.indexOf('<h2 id="texts">'));
        assert.ok(desktop.includes('<td>electron</td>'));
        assert.doesNotMatch(html, /tooling/, 'devDependencies are not part of the production tree');
    } finally {
        rmSync(directory, {recursive: true, force: true});
    }
});

test('buildLicenses writes the page, and check mode reports a stale page without writing', () => {
    const directory = fixture();
    try {
        mkdirSync(join(directory, 'config'));
        mkdirSync(join(directory, 'public'));
        writeFileSync(join(directory, 'config/brand.json'), JSON.stringify(brand));
        assert.equal(buildLicenses({root: directory, check: true}).stale, true);
        assert.throws(() => readFileSync(join(directory, OUTPUT)), {code: 'ENOENT'});
        assert.equal(buildLicenses({root: directory}).stale, true);
        assert.equal(buildLicenses({root: directory, check: true}).stale, false);
    } finally {
        rmSync(directory, {recursive: true, force: true});
    }
});

test('public/licenses.html matches the installed production dependencies', () => {
    const {stale, packages} = buildLicenses({check: true});
    assert.equal(stale, false, `${OUTPUT} is out of date: run node scripts/licenses/build-licenses.mts after changing dependencies`);
    const manifest: {dependencies: Readonly<Record<string, string>>} = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const listed = new Set(packages.map((entry) => entry.name));
    for (const name of Object.keys(manifest.dependencies)) assert.ok(listed.has(name), `${name} is missing from ${OUTPUT}`);
    assert.ok(packages.some((entry) => entry.name === 'electron' && entry.desktop));
});
