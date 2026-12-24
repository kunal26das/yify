import {existsSync, readFileSync} from 'node:fs';
import {dirname, join, normalize, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {brotliCompressSync, constants} from 'node:zlib';
import {describeError, fixtureExportDirectory, MOVIE_PATH, request, serveExport} from './check-web-export.mts';

export interface BudgetPage {
  route: string;
  status: number;
  html: string;
}

export interface BudgetRow {
  route: string;
  kind: 'script' | 'total' | 'font' | 'fonts';
  file: string;
  brotli: number;
}

export interface BudgetResult {
  failures: string[];
  report: BudgetRow[];
}

export interface BudgetOptions {
  fixtures?: string | null;
}

export interface BudgetArguments {
  distDirectory: string;
  fixtures: string | null;
}

type Attributes = Record<string, string>;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const BUDGET_ROUTES = ['/', '/search', MOVIE_PATH];
export const ROUTE_BUDGET_BYTES = 750_000;
export const FONT_BUDGET_BYTES = 120_000;

function attributes(tag: string): Attributes {
  const values: Attributes = {};
  for (const match of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    values[match[1].toLowerCase()] = match[3] ?? match[4] ?? match[5];
  }
  return values;
}

function tags(html: string, name: string): Attributes[] {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((match) => attributes(match[0]));
}

export function initialScripts(html: string): string[] {
  const scripts = tags(html, 'script').map((tag) => tag.src).filter(Boolean);
  const links = tags(html, 'link').filter((tag) => {
    const rel = (tag.rel ?? '').toLowerCase().split(/\s+/);
    return rel.includes('modulepreload') || (rel.includes('preload') && (tag.as ?? '').toLowerCase() === 'script');
  }).map((tag) => tag.href).filter(Boolean);
  return [...new Set([...scripts, ...links])];
}

export function fontSources(html: string, readStylesheet: (url: string) => string | null): string[] {
  const preloads = tags(html, 'link')
    .filter((tag) => (tag.rel ?? '').toLowerCase().split(/\s+/).includes('preload') && (tag.as ?? '').toLowerCase() === 'font')
    .map((tag) => tag.href)
    .filter(Boolean);
  const inline = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]);
  const linked = tags(html, 'link')
    .filter((tag) => (tag.rel ?? '').toLowerCase().split(/\s+/).includes('stylesheet') && tag.href)
    .map((tag) => readStylesheet(tag.href) ?? '');
  const faces = [...inline, ...linked].flatMap((css) => [...css.matchAll(/@font-face\s*\{([^}]*)\}/gi)].map((match) => match[1]));
  const urls = faces.flatMap((face) => [...face.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)].map((match) => match[1]));
  return [...new Set([...preloads, ...urls])];
}

function clientFile(client: string, url: string): string | null {
  if (/^[a-z][a-z\d+.-]*:/i.test(url) || url.startsWith('//')) return null;
  const path = decodeURIComponent(url.split(/[?#]/)[0]);
  const file = normalize(join(client, path));
  return file.startsWith(client + sep) && existsSync(file) ? file : null;
}

export function brotliSize(buffer: Buffer): number {
  return brotliCompressSync(buffer, {params: {[constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: buffer.length}}).length;
}

export async function fetchPages(origin: string, routes: readonly string[]): Promise<BudgetPage[]> {
  const pages: BudgetPage[] = [];
  for (const route of routes) {
    try {
      const response = await request(origin, route);
      pages.push({route, status: response.status, html: await response.text()});
    } catch (error) {
      throw new Error(`${route} could not be fetched`, {cause: error});
    }
  }
  return pages;
}

export async function checkWebBudget(distDirectory: string, {fixtures = null}: BudgetOptions = {}): Promise<BudgetResult> {
  const failures: string[] = [];
  const report: BudgetRow[] = [];
  const client = join(resolve(ROOT, distDirectory), 'client');
  if (!existsSync(client)) throw new Error(`${distDirectory}/client is missing. Run yarn export:web first.`);
  const fixtureDirectory = fixtureExportDirectory as (dist: string, fixtures: string | null) => string;
  const server = await serveExport(fixtureDirectory(distDirectory, fixtures));
  let pages: BudgetPage[];
  try {
    pages = await fetchPages(server.origin, BUDGET_ROUTES);
  } finally {
    await server.stop();
  }
  const compressed = new Map<string, number>();
  const sizeOf = (file: string): number => {
    if (!compressed.has(file)) compressed.set(file, brotliSize(readFileSync(file)));
    return compressed.get(file)!;
  };
  const readStylesheet = (url: string): string | null => {
    const file = clientFile(client, url);
    return file === null ? null : readFileSync(file, 'utf8');
  };
  for (const {route, status, html} of pages) {
    if (status !== 200) {
      failures.push(`${route}: expected HTTP 200, received ${status}`);
      continue;
    }
    const scripts = initialScripts(html);
    if (scripts.length === 0) failures.push(`${route}: the HTML references no initial scripts`);
    let total = 0;
    for (const url of scripts) {
      const file = clientFile(client, url);
      if (file === null) {
        failures.push(`${route}: ${url} is not a file in ${distDirectory}/client`);
        continue;
      }
      const bytes = sizeOf(file);
      total += bytes;
      report.push({route, kind: 'script', file: relative(client, file).split(sep).join('/'), brotli: bytes});
    }
    report.push({route, kind: 'total', file: `${scripts.length} files`, brotli: total});
    if (total > ROUTE_BUDGET_BYTES) failures.push(`${route}: initial JavaScript is ${total} bytes brotli, over the ${ROUTE_BUDGET_BYTES} byte budget`);
    let fonts = 0;
    for (const url of fontSources(html, readStylesheet)) {
      const file = clientFile(client, url);
      if (file === null) {
        failures.push(`${route}: font ${url} is not a file in ${distDirectory}/client`);
        continue;
      }
      const bytes = readFileSync(file).length;
      fonts += bytes;
      report.push({route, kind: 'font', file: relative(client, file).split(sep).join('/'), brotli: bytes});
    }
    report.push({route, kind: 'fonts', file: 'preloads and @font-face sources', brotli: fonts});
    if (fonts > FONT_BUDGET_BYTES) failures.push(`${route}: fonts total ${fonts} bytes, over the ${FONT_BUDGET_BYTES} byte budget`);
  }
  return {failures, report};
}

export function parseArguments(argv: readonly string[]): BudgetArguments | null {
  const [distDirectory, ...rest] = argv;
  if (!distDirectory || distDirectory.startsWith('--')) return null;
  if (rest.length === 0) return {distDirectory, fixtures: null};
  if (rest.length === 2 && rest[0] === '--fixtures' && !rest[1].startsWith('--')) return {distDirectory, fixtures: rest[1]};
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseArguments(process.argv.slice(2));
  if (parsed === null) {
    console.error('usage: node scripts/check-web-budget.mts <export-dir> [--fixtures <fixture-export-dir>]');
    process.exit(2);
  }
  const {distDirectory} = parsed;
  try {
    const {failures, report} = await checkWebBudget(distDirectory, parsed);
    console.table(report);
    if (failures.length > 0) {
      for (const failure of failures) console.error(`FAIL ${failure}`);
      process.exitCode = 1;
    } else {
      console.log(`Web budget check passed: every route is within ${ROUTE_BUDGET_BYTES} bytes of brotli JavaScript and ${FONT_BUDGET_BYTES} bytes of fonts, measured in ${distDirectory}/client.`);
    }
  } catch (error) {
    console.error(`FAIL ${describeError(error)}`);
    process.exitCode = 1;
  }
}
