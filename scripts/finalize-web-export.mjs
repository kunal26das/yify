import {existsSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, relative, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const GROUP_SEGMENT = /\/\([^/]+\)/g;

export function groupFreePage(page) {
  return page.replace(GROUP_SEGMENT, '') || '/';
}

export function hydratedCopies(routes) {
  const kept = new Map();
  for (const route of routes) {
    const key = `${route.file}\n${groupFreePage(route.page)}`;
    const current = kept.get(key);
    if (current === undefined || route.page < current.page) kept.set(key, route);
  }
  const keep = new Set(kept.values());
  return routes.filter((route) => keep.has(route));
}

export function prerenderedFile(serverDirectory, page) {
  const candidates = [`${page.slice(1)}.html`];
  if (page.endsWith('/index') && page.length > '/index'.length) candidates.push(`${page.slice(1, -'/index'.length)}.html`);
  return candidates.find((candidate) => existsSync(join(serverDirectory, candidate))) ?? null;
}

export function perRequestRenderFailures(manifest, serverDirectory) {
  const failures = [];
  if (manifest.rendering !== undefined) failures.push(`routes.json renders pages per request (rendering mode ${manifest.rendering.mode})`);
  for (const route of [...manifest.htmlRoutes, ...manifest.notFoundRoutes]) {
    if (route.loader) failures.push(`${route.page} has a loader, which runs per request`);
    if (prerenderedFile(serverDirectory, route.page) === null) failures.push(`${route.page} has no prerendered HTML file`);
  }
  return failures;
}

function htmlFiles(directory) {
  return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

export function finalizeWebExport(distDirectory) {
  const server = join(resolve(distDirectory), 'server');
  const manifestPath = join(server, '_expo', 'routes.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const failures = perRequestRenderFailures(manifest, server);
  if (failures.length > 0) return {failures, dropped: [], removed: []};
  const htmlRoutes = hydratedCopies(manifest.htmlRoutes);
  const dropped = manifest.htmlRoutes.filter((route) => !htmlRoutes.includes(route)).map((route) => route.page);
  const served = new Set([...htmlRoutes, ...manifest.notFoundRoutes].map((route) => prerenderedFile(server, route.page)));
  const removed = htmlFiles(server).map((file) => relative(server, file).split(sep).join('/')).filter((file) => !served.has(file));
  for (const file of removed) rmSync(join(server, file));
  writeFileSync(manifestPath, `${JSON.stringify({...manifest, htmlRoutes}, null, 2)}\n`);
  return {failures, dropped, removed};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [distDirectory, ...rest] = process.argv.slice(2);
  if (!distDirectory || rest.length > 0) {
    console.error('usage: node scripts/finalize-web-export.mjs <export-dir>');
    process.exit(2);
  }
  const {failures, dropped, removed} = finalizeWebExport(distDirectory);
  for (const failure of failures) console.error(`FAIL ${failure}`);
  if (failures.length > 0) process.exitCode = 1;
  else console.log(`${distDirectory}: every page is prerendered; dropped ${dropped.length} grouped copies the client never hydrates and ${removed.length} unserved HTML files.`);
}
