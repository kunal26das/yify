import {cpSync, existsSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import type {Environment, GoogleConfigModule} from '../desktop/google-config.cts';
import {request, serveExport} from './check-web-export.mts';

interface ExportDesktopOptions {
  env?: Environment;
  configDirectory?: string;
}

const {CLIENT_ID_ENV, CLIENT_SECRET_ENV, writeGoogleClient}: GoogleConfigModule = createRequire(import.meta.url)('../desktop/google-config.cts');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DESKTOP = join(ROOT, 'desktop');
const HYDRATE_FLAG = '<script id="_R_">globalThis.__EXPO_ROUTER_HYDRATE__=true;</script>';
const ROOT_OPEN = '<div id="root">';
const IMAGE_PRELOAD = /<link\b[^>]*\bas="image"[^>]*>/g;

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

export function desktopShell(html: string): string {
  if (html.includes('__EXPO_ROUTER_LOADER_DATA__')) throw new Error('The prerendered page embeds loader data, which the desktop shell must not ship.');
  if (occurrences(html, HYDRATE_FLAG) !== 1) throw new Error('Expected exactly one hydration flag in the prerendered page.');
  if (occurrences(html, ROOT_OPEN) !== 1) throw new Error('Expected exactly one root element in the prerendered page.');
  const start = html.indexOf(ROOT_OPEN) + ROOT_OPEN.length;
  const scripts = html.indexOf('<script', start);
  if (scripts === -1) throw new Error('Expected the bundle scripts after the root element.');
  if (!html.slice(start, scripts).endsWith('</div>')) throw new Error('Expected the root element to close right before the bundle scripts.');
  const shell = `${html.slice(0, start)}</div>${html.slice(scripts)}`.replace(HYDRATE_FLAG, '').replace(IMAGE_PRELOAD, '');
  if (!shell.includes('<script defer=""')) throw new Error('Expected deferred bundle scripts in the desktop shell.');
  return shell;
}

function assertOutput(dist: string, out: string): void {
  const inside = (parent: string, child: string) => {
    const path = relative(parent, child);
    return path === '' || (!path.startsWith('..') && !isAbsolute(path));
  };
  if (!inside(ROOT, out) || out === ROOT) throw new Error(`Refusing to write the desktop export to ${out}.`);
  if (inside(dist, out) || inside(out, dist)) throw new Error('The desktop export must not overlap the web export.');
}

export async function exportDesktop(distDirectory: string, outDirectory: string, {env = process.env, configDirectory = DESKTOP}: ExportDesktopOptions = {}) {
  const dist = resolve(ROOT, distDirectory);
  const out = resolve(ROOT, outDirectory);
  const client = join(dist, 'client');
  assertOutput(dist, out);
  const signIn = writeGoogleClient(configDirectory, env);
  if (!existsSync(client)) throw new Error(`${relative(ROOT, client)} is missing. Run yarn export:web first.`);
  const server = await serveExport(distDirectory);
  let html: string;
  try {
    const response = await request(server.origin, '/');
    if (response.status !== 200) throw new Error(`The prerendered / answered ${response.status}.`);
    html = desktopShell(await response.text());
  } finally {
    await server.stop();
  }
  rmSync(out, {recursive: true, force: true});
  cpSync(client, out, {recursive: true, filter: (source) => !source.endsWith('.map')});
  writeFileSync(join(out, 'index.html'), html);
  return {out, bytes: Buffer.byteLength(html), signIn};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [distDirectory, outDirectory, ...rest] = process.argv.slice(2);
  if (!distDirectory || !outDirectory || rest.length > 0) {
    console.error('usage: node scripts/export-desktop.mts <web-export-dir> <desktop-output-dir>');
    process.exit(2);
  }
  try {
    const {out, bytes, signIn} = await exportDesktop(distDirectory, outDirectory);
    console.log(`Desktop export written to ${relative(ROOT, out)} (index.html ${bytes} bytes, client-rendered).`);
    console.log(signIn ? 'Desktop Google sign-in: configured.' : `Desktop Google sign-in: not configured, so it stays hidden. Set ${CLIENT_ID_ENV} and ${CLIENT_SECRET_ENV} to offer it.`);
  } catch (error) {
    console.error(`FAIL ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
