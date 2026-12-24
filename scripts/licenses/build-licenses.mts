import {existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import type {BrandConfig} from '@/core/config/brand';
import {escapeHtml, stampHtml} from '../brand/stamp-public.mts';

export interface LicenseObject {
    type?: unknown;
}

export type LicenseValue = string | LicenseObject | (string | LicenseObject | null)[] | null;

export interface PackageManifest {
    name: string;
    version: string;
    license?: LicenseValue;
    licenses?: LicenseValue;
    dependencies?: Readonly<Record<string, string>>;
}

export interface LicensedPackage {
    name: string;
    version: string;
    license: string;
    text: string | null;
    desktop: boolean;
}

interface DescribedPackage extends LicensedPackage {
    dependencies: string[];
}

export interface LicenseGroup {
    id: string;
    text: string;
    packages: LicensedPackage[];
}

export interface BuildOptions {
    root?: string;
    check?: boolean;
}

export interface BuildResult {
    packages: LicensedPackage[];
    stale: boolean;
    bytes: number;
}

type PageBrand = Pick<BrandConfig, 'appName' | 'colors'>;

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUTPUT = 'public/licenses.html';
export const CANONICAL_URL = 'https://yify.expo.app/licenses.html';
export const DESKTOP_PACKAGES = Object.freeze(['electron']);
const LICENSE_FILE = /^(?:licen[cs]e|copying|notice)(?:[.-][^/]*)?$/i;
const USAGE = 'usage: node scripts/licenses/build-licenses.mts [--check]';

function readJson<Value>(file: string): Value {
    return JSON.parse(readFileSync(file, 'utf8'));
}

export function findPackage(root: string, from: string, name: string): string | null {
    let directory = from;
    for (;;) {
        const candidate = join(directory, 'node_modules', name, 'package.json');
        if (existsSync(candidate)) return realpathSync(candidate);
        const parent = dirname(directory);
        if (directory === root || parent === directory || !directory.startsWith(root)) return null;
        directory = parent;
    }
}

export function licenseField(manifest: Pick<PackageManifest, 'license' | 'licenses'>): string {
    const value = manifest.license ?? manifest.licenses;
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.type === 'string') return value.type;
    if (Array.isArray(value)) {
        const types = value.map((entry) => (typeof entry === 'string' ? entry : entry?.type)).filter((type): type is string => typeof type === 'string' && type !== '');
        if (types.length > 0) return types.length === 1 ? types[0] : `(${types.join(' OR ')})`;
    }
    return 'UNKNOWN';
}

export function normalizeText(text: string): string {
    return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(/\s+$/, '')).join('\n').trim();
}

export function licenseText(directory: string): string | null {
    const files = readdirSync(directory)
        .filter((name) => LICENSE_FILE.test(name) && statSync(join(directory, name)).isFile())
        .sort((a, b) => a.localeCompare(b, 'en'));
    const texts = files.map((name) => normalizeText(readFileSync(join(directory, name), 'utf8'))).filter((text) => text !== '');
    return texts.length === 0 ? null : texts.join('\n\n');
}

function describe(manifestFile: string, desktop: boolean): DescribedPackage {
    const manifest = readJson<PackageManifest>(manifestFile);
    const directory = dirname(manifestFile);
    return {
        name: manifest.name,
        version: manifest.version,
        license: licenseField(manifest),
        text: licenseText(directory),
        desktop,
        dependencies: Object.keys(manifest.dependencies ?? {}),
    };
}

function compare(a: Pick<LicensedPackage, 'name' | 'version'>, b: Pick<LicensedPackage, 'name' | 'version'>): number {
    return a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en', {numeric: true});
}

export function productionPackages(directory: string = repository): LicensedPackage[] {
    const root = realpathSync(directory);
    const manifest = readJson<PackageManifest>(join(root, 'package.json'));
    const found = new Map<string, DescribedPackage>();
    const visited = new Set<string>();
    const queue = Object.keys(manifest.dependencies ?? {}).map((name) => ({from: root, name, parent: 'package.json'}));
    while (queue.length > 0) {
        const {from, name, parent} = queue.shift()!;
        const file = findPackage(root, from, name);
        if (file === null) throw new Error(`${name}, required by ${parent}, is not installed; run yarn install.`);
        if (visited.has(file)) continue;
        visited.add(file);
        const entry = describe(file, false);
        const key = packageLabel(entry);
        if (!found.has(key)) found.set(key, entry);
        for (const dependency of entry.dependencies) queue.push({from: dirname(file), name: dependency, parent: key});
    }
    for (const name of DESKTOP_PACKAGES) {
        const file = findPackage(root, root, name);
        if (file === null) throw new Error(`${name}, which the desktop app ships, is not installed; run yarn install.`);
        const entry = describe(file, true);
        if (!found.has(packageLabel(entry))) found.set(packageLabel(entry), entry);
    }
    return [...found.values()].map(({dependencies: _dependencies, ...entry}) => entry).sort(compare);
}

export function groupLicenseTexts(packages: readonly LicensedPackage[]): LicenseGroup[] {
    const groups = new Map<string, Omit<LicenseGroup, 'id'>>();
    for (const entry of packages) {
        if (entry.text === null) continue;
        const group: Omit<LicenseGroup, 'id'> = groups.get(entry.text) ?? {text: entry.text, packages: []};
        group.packages.push(entry);
        groups.set(entry.text, group);
    }
    return [...groups.values()]
        .map((group) => ({...group, packages: [...group.packages].sort(compare)}))
        .sort((a, b) => compare(a.packages[0], b.packages[0]))
        .map((group, index) => ({...group, id: `license-${index + 1}`}));
}

export function licenseSummary(packages: readonly LicensedPackage[]): [string, number][] {
    const counts = new Map<string, number>();
    for (const entry of packages) counts.set(entry.license, (counts.get(entry.license) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'));
}

function packageLabel(entry: Pick<LicensedPackage, 'name' | 'version'>): string {
    return `${entry.name}@${entry.version}`;
}

function packageRow(entry: LicensedPackage, groupId: string | null): string {
    const license = escapeHtml(entry.license);
    const cell = groupId === null ? license : `<a href="#${groupId}">${license}</a>`;
    return `        <tr><td>${escapeHtml(entry.name)}</td><td>${escapeHtml(entry.version)}</td><td>${cell}</td></tr>`;
}

function packageTable(entries: readonly LicensedPackage[], groupOf: ReadonlyMap<LicensedPackage, string>): string[] {
    return [
        '    <table class="table">',
        '      <thead><tr><th scope="col">Package</th><th scope="col">Version</th><th scope="col">License</th></tr></thead>',
        '      <tbody>',
        ...entries.map((entry) => packageRow(entry, groupOf.get(entry) ?? null)),
        '      </tbody>',
        '    </table>',
    ];
}

function textBlock(group: LicenseGroup): string[] {
    const [first] = group.packages;
    const others = group.packages.length - 1;
    const licenses = [...new Set(group.packages.map((entry) => entry.license))].join(', ');
    const summary = `${licenses} · ${first.name}${others > 0 ? ` and ${others} more` : ''}`;
    return [
        `    <details class="license" id="${group.id}">`,
        `      <summary>${escapeHtml(summary)}</summary>`,
        `      <p>${group.packages.map((entry) => escapeHtml(packageLabel(entry))).join(', ')}</p>`,
        `      <pre>${escapeHtml(group.text)}</pre>`,
        '    </details>',
    ];
}

export function renderLicensesPage(packages: readonly LicensedPackage[], brand: PageBrand): string {
    const groups = groupLicenseTexts(packages);
    const groupOf = new Map(groups.flatMap((group) => group.packages.map((entry) => [entry, group.id])));
    const app = packages.filter((entry) => !entry.desktop);
    const desktop = packages.filter((entry) => entry.desktop);
    const withoutText = packages.filter((entry) => entry.text === null).length;
    const lines = [
        '<!doctype html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="utf-8">',
        '  <meta name="viewport" content="width=device-width, initial-scale=1">',
        '  <meta name="description" content="The open-source packages in the production dependency tree, with the license each declares and the license texts they ship.">',
        `  <meta name="theme-color" content="${brand.colors.light.surface}" media="(prefers-color-scheme: light)">`,
        `  <meta name="theme-color" content="${brand.colors.dark.surface}" media="(prefers-color-scheme: dark)">`,
        `  <link rel="canonical" href="${CANONICAL_URL}">`,
        '  <link rel="icon" href="/favicon.ico" sizes="any">',
        '  <link rel="stylesheet" href="/brand.css">',
        '  <link rel="stylesheet" href="/legal.css">',
        '  <title>Open-source licenses · App</title>',
        '</head>',
        '<body>',
        '  <a class="skip" href="#main">Skip to content</a>',
        '  <header class="site-header">',
        '    <a class="brand" href="/"><img src="/icons/icon-192.png" alt="" width="32" height="32"><span class="app-name">App</span></a>',
        '    <nav aria-label="Legal pages">',
        '      <a href="/privacy.html">Privacy</a>',
        '      <a href="/terms.html">Terms</a>',
        '      <a href="/support.html">Plus and support</a>',
        '      <a href="/delete-account.html">Delete account</a>',
        '    </nav>',
        '  </header>',
        '  <main id="main">',
        '    <p class="tag">Legal</p>',
        '    <h1>Open-source licenses</h1>',
        '    <p class="intro"><span class="app-name">App</span> is built with open-source software. This page lists every package in its production dependency tree, the license each package declares, and the license and notice files the packages ship.</p>',
        `    <p class="note">${app.length} packages in the app and ${desktop.length} more in the desktop app; ${groups.length} distinct license texts. ${withoutText} packages ship no license file, so only their declared license is listed. Generated from the installed packages by <code>node scripts/licenses/build-licenses.mts</code>.</p>`,
        '    <nav class="box contents" aria-labelledby="contents">',
        '      <h2 id="contents">On this page</h2>',
        '      <ol>',
        '        <li><a href="#summary">Licenses at a glance</a></li>',
        '        <li><a href="#packages">Packages in the app</a></li>',
        '        <li><a href="#desktop">Desktop app</a></li>',
        '        <li><a href="#texts">License texts</a></li>',
        '      </ol>',
        '    </nav>',
        '    <h2 id="summary">Licenses at a glance</h2>',
        '    <table class="table">',
        '      <thead><tr><th scope="col">License</th><th scope="col">Packages</th></tr></thead>',
        '      <tbody>',
        ...licenseSummary(packages).map(([license, count]) => `        <tr><td>${escapeHtml(license)}</td><td>${count}</td></tr>`),
        '      </tbody>',
        '    </table>',
        '    <h2 id="packages">Packages in the app</h2>',
        ...packageTable(app, groupOf),
        '    <h2 id="desktop">Desktop app</h2>',
        '    <p>The desktop app runs the same web app inside Electron and adds these packages.</p>',
        ...packageTable(desktop, groupOf),
        '    <h2 id="texts">License texts</h2>',
        ...groups.flatMap(textBlock),
        '  </main>',
        '  <footer class="site-footer">',
        '    <nav aria-label="Footer">',
        '      <a href="/">Back to <span class="app-name">App</span></a>',
        '      <a href="/privacy.html">Privacy</a>',
        '      <a href="/terms.html">Terms</a>',
        '      <a href="/support.html">Plus and support</a>',
        '    </nav>',
        '    <p><span class="app-name">App</span> · Kudos Labs</p>',
        '  </footer>',
        '</body>',
        '</html>',
        '',
    ];
    return stampHtml(lines.join('\n'), brand.appName, brand.colors);
}

export function buildLicenses({root = repository, check = false}: BuildOptions = {}): BuildResult {
    const brand = readJson<BrandConfig>(join(root, 'config/brand.json'));
    const packages = productionPackages(root);
    const html = renderLicensesPage(packages, brand);
    const output = join(root, OUTPUT);
    const current = existsSync(output) ? readFileSync(output, 'utf8') : null;
    const stale = current !== html;
    if (stale && !check) writeFileSync(output, html);
    return {packages, stale, bytes: Buffer.byteLength(html)};
}

function main(args: readonly string[]): void {
    if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) throw new Error(USAGE);
    const check = args[0] === '--check';
    const {packages, stale, bytes} = buildLicenses({check});
    if (check && stale) {
        console.error(`${OUTPUT} does not match the installed production dependencies; run node scripts/licenses/build-licenses.mts.`);
        process.exitCode = 1;
        return;
    }
    const verb = check ? 'matches' : stale ? 'written for' : 'already matches';
    console.log(`${OUTPUT} ${verb} ${packages.length} packages (${bytes} bytes).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        main(process.argv.slice(2));
    } catch (error) {
        console.error((error as Error).message);
        process.exitCode = 1;
    }
}
