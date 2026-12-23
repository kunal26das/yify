import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {finalizeWebExport, groupFreePage, hydratedCopies, perRequestRenderFailures, prerenderedFile} from '../../scripts/finalize-web-export.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(root, 'scripts/finalize-web-export.mjs');
const SHOWS = './(tabs)/(home,search,library,you)/shows.tsx';

function route(file, page) {
  return {file, page, namedRegex: `^${groupFreePage(page).replace(/\//g, '\\/')}(?:/)?$`, routeKeys: {}};
}

const COPY_FILES = ['(tabs)/(home)/shows.html', '(tabs)/(library)/shows.html', '(tabs)/(search)/shows.html', '(tabs)/(you)/shows.html'];

const COPIES_AS_EXPORTED = [
  route(SHOWS, '/(tabs)/(you)/shows'),
  route(SHOWS, '/(tabs)/(search)/shows'),
  route(SHOWS, '/(tabs)/(library)/shows'),
  route(SHOWS, '/(tabs)/(home)/shows'),
];

function exportFixture(t, {htmlRoutes, notFoundRoutes = [route('./+not-found.tsx', '/+not-found')], files, extra = {}}) {
  const dist = mkdtempSync(join(tmpdir(), 'finalize-web-export-'));
  t.after(() => rmSync(dist, {recursive: true, force: true}));
  const server = join(dist, 'server');
  mkdirSync(join(server, '_expo'), {recursive: true});
  for (const file of files) {
    mkdirSync(dirname(join(server, file)), {recursive: true});
    writeFileSync(join(server, file), `<!DOCTYPE html><html><head><title>${file}</title></head><body></body></html>`);
  }
  const manifest = {apiRoutes: [], htmlRoutes, notFoundRoutes, redirects: [], rewrites: [], headers: {}, pageHeaders: [], ...extra};
  writeFileSync(join(server, '_expo/routes.json'), JSON.stringify(manifest));
  return {dist, server, manifest: () => JSON.parse(readFileSync(join(server, '_expo/routes.json'), 'utf8'))};
}

test('a grouped page is matched by its group-free path, and the root stays the root', () => {
  assert.equal(groupFreePage('/(tabs)/(home)/shows'), '/shows');
  assert.equal(groupFreePage('/(tabs)/(home,search,library,you)/title/movie/[id]'), '/title/movie/[id]');
  assert.equal(groupFreePage('/(tabs)/(home)/index'), '/index');
  assert.equal(groupFreePage('/(tabs)'), '/');
  assert.equal(groupFreePage('/movies'), '/movies');
});

test('of the grouped copies the server lists, only the one the client hydrates is kept, whatever order the export wrote', () => {
  assert.deepEqual(hydratedCopies(COPIES_AS_EXPORTED).map((entry) => entry.page), ['/(tabs)/(home)/shows']);
  assert.deepEqual(hydratedCopies([...COPIES_AS_EXPORTED].reverse()).map((entry) => entry.page), ['/(tabs)/(home)/shows']);
  const distinct = [route('./(tabs)/(you)/plus.tsx', '/(tabs)/(you)/plus'), route('./movies.tsx', '/movies'), ...COPIES_AS_EXPORTED];
  assert.deepEqual(hydratedCopies(distinct).map((entry) => entry.page), ['/(tabs)/(you)/plus', '/movies', '/(tabs)/(home)/shows']);
  const sameFileOtherPath = [route('./a.tsx', '/(x)/one'), route('./a.tsx', '/(x)/two')];
  assert.deepEqual(hydratedCopies(sameFileOtherPath), sameFileOtherPath);
});

test('a prerendered page is found at its own path or, for a nested index, at the hoisted file', (t) => {
  const {server} = exportFixture(t, {htmlRoutes: [], files: ['(tabs)/(home)/index.html', '(tabs)/(home)/title/tv/[id].html', 'movies.html']});
  assert.equal(prerenderedFile(server, '/(tabs)/(home)/index'), '(tabs)/(home)/index.html');
  assert.equal(prerenderedFile(server, '/(tabs)/(home)/title/tv/[id]/index'), '(tabs)/(home)/title/tv/[id].html');
  assert.equal(prerenderedFile(server, '/movies'), 'movies.html');
  assert.equal(prerenderedFile(server, '/missing'), null);
  assert.equal(prerenderedFile(server, '/index'), null);
});

test('the export fails when any page would render per request: a rendering mode, a loader, or a page with no prerendered file', (t) => {
  const files = [...COPY_FILES, '+not-found.html'];
  const {server, manifest} = exportFixture(t, {htmlRoutes: COPIES_AS_EXPORTED, files});
  assert.deepEqual(perRequestRenderFailures(manifest(), server), []);
  assert.deepEqual(perRequestRenderFailures({...manifest(), rendering: {mode: 'ssr', file: '_expo/server/render.js'}}, server), ['routes.json renders pages per request (rendering mode ssr)']);
  const loader = {...manifest(), htmlRoutes: [{...COPIES_AS_EXPORTED[3], loader: '_expo/loaders/(tabs)/(home)/shows.js'}]};
  assert.deepEqual(perRequestRenderFailures(loader, server), ['/(tabs)/(home)/shows has a loader, which runs per request']);
  const unrendered = {...manifest(), notFoundRoutes: [route('./+not-found.tsx', '/+not-found'), route('./(tabs)/+not-found.tsx', '/(tabs)/+not-found')]};
  assert.deepEqual(perRequestRenderFailures(unrendered, server), ['/(tabs)/+not-found has no prerendered HTML file']);
});

test('finalizing keeps the hydrated copy in routes.json and deletes the HTML no route serves', (t) => {
  const files = [...COPY_FILES, '+not-found.html', 'movies.html', 'stray/page.html'];
  const htmlRoutes = [...COPIES_AS_EXPORTED, route('./movies.tsx', '/movies')];
  const {dist, server, manifest} = exportFixture(t, {htmlRoutes, files, extra: {middleware: {file: '_expo/functions/+middleware.js'}}});
  const result = finalizeWebExport(dist);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.dropped, ['/(tabs)/(you)/shows', '/(tabs)/(search)/shows', '/(tabs)/(library)/shows']);
  assert.deepEqual(result.removed.sort(), ['(tabs)/(library)/shows.html', '(tabs)/(search)/shows.html', '(tabs)/(you)/shows.html', 'stray/page.html']);
  assert.deepEqual(manifest().htmlRoutes.map((entry) => entry.page), ['/(tabs)/(home)/shows', '/movies']);
  assert.deepEqual(manifest().middleware, {file: '_expo/functions/+middleware.js'});
  for (const file of ['(tabs)/(home)/shows.html', '+not-found.html', 'movies.html']) assert.equal(existsSync(join(server, file)), true, file);
  assert.deepEqual(finalizeWebExport(dist), {failures: [], dropped: [], removed: []});
});

test('a guarded export is reported and left untouched', (t) => {
  const files = [...COPY_FILES, '+not-found.html'];
  const {dist, server, manifest} = exportFixture(t, {htmlRoutes: COPIES_AS_EXPORTED, files, extra: {rendering: {mode: 'ssr', file: '_expo/server/render.js'}}});
  const before = readFileSync(join(server, '_expo/routes.json'), 'utf8');
  assert.deepEqual(finalizeWebExport(dist), {failures: ['routes.json renders pages per request (rendering mode ssr)'], dropped: [], removed: []});
  assert.equal(readFileSync(join(server, '_expo/routes.json'), 'utf8'), before);
  assert.equal(existsSync(join(server, '(tabs)/(you)/shows.html')), true);
  assert.equal(manifest().htmlRoutes.length, 4);
});

test('the command fails the export on a per-request page and rejects a missing directory argument', (t) => {
  const files = [...COPY_FILES, '+not-found.html'];
  const good = exportFixture(t, {htmlRoutes: COPIES_AS_EXPORTED, files});
  const passed = spawnSync(process.execPath, [SCRIPT, good.dist], {encoding: 'utf8'});
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /every page is prerendered; dropped 3 grouped copies the client never hydrates and 3 unserved HTML files/);
  const bad = exportFixture(t, {htmlRoutes: [{...COPIES_AS_EXPORTED[3], loader: '_expo/loaders/shows.js'}], files});
  const failed = spawnSync(process.execPath, [SCRIPT, bad.dist], {encoding: 'utf8'});
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /FAIL \/\(tabs\)\/\(home\)\/shows has a loader, which runs per request/);
  const usage = spawnSync(process.execPath, [SCRIPT], {encoding: 'utf8'});
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /^usage: node scripts\/finalize-web-export\.mjs <export-dir>/);
});
