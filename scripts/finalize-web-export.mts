import {createHash} from 'node:crypto';
import {cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, relative, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import type {PageHeaderInfo, RawManifest, RouteInfo} from 'expo-server/private';

const GROUP_SEGMENT = /\/\([^/]+\)/g;
const ROBOTS_META = /<meta\s+name="robots"[^>]*>/gi;
const BUILD_ID = /^[0-9a-f]{64}$/;

export const PREVIEW_ROBOTS = 'noindex, nofollow';
export const PREVIEW_ROBOTS_META = `<meta name="robots" content="${PREVIEW_ROBOTS}">`;
export const EVERY_PATH = '^(?:/(?<path>.+?))?(?:/)?$';
export const MANIFEST_FILE = 'server/_expo/routes.json';
export const BUILD_PATH = '/build.json';
export const BUILD_FILE = `client${BUILD_PATH}`;

export type ManifestRoute = RouteInfo<string>;

export interface RenderedRoute {
  page: string;
  loader?: string;
}

export interface RenderedManifest {
  rendering?: {mode?: string; file?: string};
  htmlRoutes: readonly RenderedRoute[];
  notFoundRoutes: readonly RenderedRoute[];
}

export interface FinalizeResult {
  failures: string[];
  dropped: string[];
  removed: string[];
  build: string | null;
}

export interface PreviewResult {
  failures: string[];
  rewritten: string[];
}

export interface FinalizeArguments {
  distDirectory: string;
  previewDirectory: string | null;
}

export function groupFreePage(page: string): string {
  return page.replace(GROUP_SEGMENT, '') || '/';
}

export function hydratedCopies<Route extends {file?: string; page: string}>(routes: readonly Route[]): Route[] {
  const kept = new Map<string, Route>();
  for (const route of routes) {
    const key = `${route.file}\n${groupFreePage(route.page)}`;
    const current = kept.get(key);
    if (current === undefined || route.page < current.page) kept.set(key, route);
  }
  const keep = new Set(kept.values());
  return routes.filter((route) => keep.has(route));
}

export function prerenderedFile(serverDirectory: string, page: string): string | null {
  const candidates = [`${page.slice(1)}.html`];
  if (page.endsWith('/index') && page.length > '/index'.length) candidates.push(`${page.slice(1, -'/index'.length)}.html`);
  return candidates.find((candidate) => existsSync(join(serverDirectory, candidate))) ?? null;
}

export function perRequestRenderFailures(manifest: RenderedManifest, serverDirectory: string): string[] {
  const failures: string[] = [];
  if (manifest.rendering !== undefined) failures.push(`routes.json renders pages per request (rendering mode ${manifest.rendering.mode})`);
  for (const route of [...manifest.htmlRoutes, ...manifest.notFoundRoutes]) {
    if (route.loader) failures.push(`${route.page} has a loader, which runs per request`);
    if (prerenderedFile(serverDirectory, route.page) === null) failures.push(`${route.page} has no prerendered HTML file`);
  }
  return failures;
}

export function htmlFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

export function finalizeWebExport(distDirectory: string): FinalizeResult {
  const server = join(resolve(distDirectory), 'server');
  const manifestPath = join(server, '_expo', 'routes.json');
  const manifest: RawManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const failures = perRequestRenderFailures(manifest, server);
  if (failures.length > 0) return {failures, dropped: [], removed: [], build: null};
  const htmlRoutes = hydratedCopies(manifest.htmlRoutes);
  const dropped = manifest.htmlRoutes.filter((route) => !htmlRoutes.includes(route)).map((route) => route.page);
  const served = new Set([...htmlRoutes, ...manifest.notFoundRoutes].map((route) => prerenderedFile(server, route.page)));
  const removed = htmlFiles(server).map((file) => relative(server, file).split(sep).join('/')).filter((file) => !served.has(file));
  for (const file of removed) rmSync(join(server, file));
  writeFileSync(manifestPath, `${JSON.stringify({...manifest, htmlRoutes}, null, 2)}\n`);
  return {failures, dropped, removed, build: writeBuildFile(distDirectory)};
}

export function exportIdentifier(directory: string): string {
  const root = resolve(directory);
  const hash = createHash('sha256');
  for (const file of exportFiles(root)) {
    if (!/^(?:client|server)\//.test(file) || file === BUILD_FILE || file.endsWith('.map')) continue;
    hash.update(`${file}\0${createHash('sha256').update(readFileSync(join(root, file))).digest('hex')}\n`);
  }
  return hash.digest('hex');
}

export function writeBuildFile(directory: string): string {
  const build = exportIdentifier(directory);
  const file = join(resolve(directory), BUILD_FILE);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, `${JSON.stringify({build})}\n`);
  return build;
}

export function buildIdentifier(text: string): string | null {
  try {
    const {build}: {build?: unknown} = JSON.parse(text);
    return typeof build === 'string' && BUILD_ID.test(build) ? build : null;
  } catch {
    return null;
  }
}

export function previewHtml(html: string): string {
  const bare = html.replace(ROBOTS_META, '');
  const end = bare.search(/<\/head>/i);
  if (end < 0) throw new Error('the page has no </head> to carry the preview robots meta');
  return `${bare.slice(0, end)}${PREVIEW_ROBOTS_META}${bare.slice(end)}`;
}

function previewHeaders(headers: PageHeaderInfo<string>['headers']): PageHeaderInfo<string>['headers'] {
  return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, name.toLowerCase() === 'x-robots-tag' ? PREVIEW_ROBOTS : value]));
}

export function previewManifest<Manifest extends Partial<RawManifest>>(manifest: Manifest): Manifest & {pageHeaders: PageHeaderInfo<string>[]} {
  const rules = (manifest.pageHeaders ?? []).map((rule) => ({...rule, headers: previewHeaders(rule.headers)}));
  return {...manifest, pageHeaders: [...rules, {headers: {'X-Robots-Tag': PREVIEW_ROBOTS}, namedRegex: EVERY_PATH}]};
}

export function exportFiles(directory: string): string[] {
  return existsSync(directory) ? filesUnder(directory).map((file) => relative(directory, file).split(sep).join('/')).sort() : [];
}

function filesUnder(directory: string): string[] {
  return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

export function previewRewrites(files: readonly string[]): string[] {
  return files.filter((file) => file === MANIFEST_FILE || (/^(?:server|client)\//.test(file) && file.endsWith('.html')));
}

export function derivePreviewExport(distDirectory: string, previewDirectory: string): PreviewResult {
  const dist = resolve(distDirectory);
  const preview = resolve(previewDirectory);
  if (preview === dist || preview.startsWith(`${dist}${sep}`) || dist.startsWith(`${preview}${sep}`)) {
    return {failures: [`the preview export ${previewDirectory} must be a directory of its own, outside ${distDirectory}`], rewritten: []};
  }
  if (existsSync(preview) && !existsSync(join(preview, MANIFEST_FILE))) {
    return {failures: [`${previewDirectory} exists and is not a web export; remove it or choose another directory`], rewritten: []};
  }
  if (!existsSync(join(dist, MANIFEST_FILE))) return {failures: [`${distDirectory} is not a web export (no ${MANIFEST_FILE}); run yarn export:web first`], rewritten: []};
  const server = join(dist, 'server');
  const manifest: RawManifest = JSON.parse(readFileSync(join(dist, MANIFEST_FILE), 'utf8'));
  const failures = perRequestRenderFailures(manifest, server);
  if (hydratedCopies(manifest.htmlRoutes).length !== manifest.htmlRoutes.length) failures.push(`${distDirectory} is not finalized: run node scripts/finalize-web-export.mts ${distDirectory} first`);
  if (failures.length > 0) return {failures, rewritten: []};
  rmSync(preview, {recursive: true, force: true});
  cpSync(dist, preview, {recursive: true});
  const rewritten = previewRewrites(exportFiles(preview));
  for (const file of rewritten) {
    const path = join(preview, file);
    const text = readFileSync(path, 'utf8');
    writeFileSync(path, file === MANIFEST_FILE ? `${JSON.stringify(previewManifest(JSON.parse(text)), null, 2)}\n` : previewHtml(text));
  }
  return {failures, rewritten};
}

export function parseFinalizeArguments(argv: readonly string[]): FinalizeArguments | null {
  const [distDirectory, ...rest] = argv;
  if (!distDirectory || distDirectory.startsWith('--')) return null;
  if (rest.length === 0) return {distDirectory, previewDirectory: null};
  if (rest.length === 2 && rest[0] === '--preview' && !rest[1].startsWith('--')) return {distDirectory, previewDirectory: rest[1]};
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseFinalizeArguments(process.argv.slice(2));
  if (parsed === null) {
    console.error('usage: node scripts/finalize-web-export.mts <export-dir> [--preview <preview-dir>]');
    process.exit(2);
  }
  if (parsed.previewDirectory === null) {
    const {failures, dropped, removed, build} = finalizeWebExport(parsed.distDirectory);
    for (const failure of failures) console.error(`FAIL ${failure}`);
    if (failures.length > 0) process.exitCode = 1;
    else console.log(`${parsed.distDirectory}: every page is prerendered; dropped ${dropped.length} grouped copies the client never hydrates and ${removed.length} unserved HTML files. ${BUILD_FILE} names build ${build}.`);
  } else {
    const {failures, rewritten} = derivePreviewExport(parsed.distDirectory, parsed.previewDirectory);
    for (const failure of failures) console.error(`FAIL ${failure}`);
    if (failures.length > 0) process.exitCode = 1;
    else console.log(`${parsed.previewDirectory}: copied from ${parsed.distDirectory} with every page noindex, nofollow (${rewritten.length - 1} HTML files and routes.json rewritten).`);
  }
}
