import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {fileURLToPath} from 'node:url';
import type {RawManifest} from 'expo-server/private';
import {
  BUILD_FILE, buildIdentifier, derivePreviewExport, EVERY_PATH, exportIdentifier, finalizeWebExport, groupFreePage, hydratedCopies, parseFinalizeArguments, perRequestRenderFailures, prerenderedFile,
  PREVIEW_ROBOTS, previewHtml, previewManifest,
} from '../../scripts/finalize-web-export.mts';
import type {ManifestRoute} from '../../scripts/finalize-web-export.mts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(root, 'scripts/finalize-web-export.mts');
const SHOWS = './(tabs)/(home,search,library,you)/shows.tsx';

interface ExportFixtureOptions {
  htmlRoutes: ManifestRoute[];
  notFoundRoutes?: ManifestRoute[];
  files: string[];
  extra?: Partial<RawManifest>;
}

interface ExportFixture {
  dist: string;
  server: string;
  manifest: () => RawManifest;
}

function route(file: string, page: string): ManifestRoute {
  return {file, page, namedRegex: `^${groupFreePage(page).replace(/\//g, '\\/')}(?:/)?$`, routeKeys: {}};
}

const COPY_FILES = ['(tabs)/(home)/shows.html', '(tabs)/(library)/shows.html', '(tabs)/(search)/shows.html', '(tabs)/(you)/shows.html'];

const COPIES_AS_EXPORTED = [
  route(SHOWS, '/(tabs)/(you)/shows'),
  route(SHOWS, '/(tabs)/(search)/shows'),
  route(SHOWS, '/(tabs)/(library)/shows'),
  route(SHOWS, '/(tabs)/(home)/shows'),
];

function put(file: string, contents: string): void {
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, contents);
}

function exportFixture(t: TestContext, {htmlRoutes, notFoundRoutes = [route('./+not-found.tsx', '/+not-found')], files, extra = {}}: ExportFixtureOptions): ExportFixture {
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
  assert.equal(buildIdentifier(readFileSync(join(dist, BUILD_FILE), 'utf8')), result.build);
  assert.deepEqual(finalizeWebExport(dist), {failures: [], dropped: [], removed: [], build: result.build});
});

test('finalizing names the build in client/build.json, a hash of every client and server file but the source maps, so a server-only change names a new build', (t) => {
  const files = [...COPY_FILES, '+not-found.html'];
  const [first, second] = [0, 1].map(() => exportFixture(t, {htmlRoutes: COPIES_AS_EXPORTED, files}));
  for (const {dist} of [first, second]) {
    put(join(dist, 'client/_expo/static/js/web/entry-0123.js'), 'console.log(1);');
    put(join(dist, 'client/_expo/static/js/web/entry-0123.js.map'), '{}');
    put(join(dist, 'server/_expo/functions/api/v2/health+api.js'), 'module.exports = 1;');
  }
  const {build} = finalizeWebExport(first.dist);
  assert.match(build!, /^[0-9a-f]{64}$/);
  assert.equal(readFileSync(join(first.dist, BUILD_FILE), 'utf8'), `{"build":"${build}"}\n`);
  assert.equal(exportIdentifier(first.dist), build);
  assert.equal(finalizeWebExport(second.dist).build, build);
  put(join(second.dist, 'client/_expo/static/js/web/entry-0123.js.map'), '{"version":3}');
  put(join(second.dist, 'server/_expo/functions/api/v2/health+api.js.map'), '{}');
  put(join(second.dist, 'metadata.json'), '{}');
  assert.equal(exportIdentifier(second.dist), build);
  put(join(second.dist, 'server/_expo/functions/api/v2/health+api.js'), 'module.exports = 2;');
  const redeployed = finalizeWebExport(second.dist).build;
  assert.notEqual(redeployed, build);
  assert.equal(readFileSync(join(second.dist, 'client/_expo/static/js/web/entry-0123.js'), 'utf8'), readFileSync(join(first.dist, 'client/_expo/static/js/web/entry-0123.js'), 'utf8'));
  put(join(first.dist, 'client/_expo/static/js/web/entry-0123.js'), 'console.log(2);');
  assert.notEqual(exportIdentifier(first.dist), build);
  assert.equal(buildIdentifier(readFileSync(join(first.dist, BUILD_FILE), 'utf8')), build);
});

test('only a JSON object naming a 64-digit lowercase hex build is a build file', () => {
  const build = 'f'.repeat(64);
  assert.equal(buildIdentifier(`{"build":"${build}"}\n`), build);
  for (const text of ['', 'null', '[]', `"${build}"`, '<!DOCTYPE html><html></html>', `{"build":"${build.toUpperCase()}"}`, `{"build":"${build}0"}`, '{"build":"0123"}', '{"build":7}', '{}']) {
    assert.equal(buildIdentifier(text), null, text);
  }
});

test('a guarded export is reported and left untouched', (t) => {
  const files = [...COPY_FILES, '+not-found.html'];
  const {dist, server, manifest} = exportFixture(t, {htmlRoutes: COPIES_AS_EXPORTED, files, extra: {rendering: {mode: 'ssr', file: '_expo/server/render.js'}}});
  const before = readFileSync(join(server, '_expo/routes.json'), 'utf8');
  assert.deepEqual(finalizeWebExport(dist), {failures: ['routes.json renders pages per request (rendering mode ssr)'], dropped: [], removed: [], build: null});
  assert.equal(readFileSync(join(server, '_expo/routes.json'), 'utf8'), before);
  assert.equal(existsSync(join(dist, BUILD_FILE)), false);
  assert.equal(existsSync(join(server, '(tabs)/(you)/shows.html')), true);
  assert.equal(manifest().htmlRoutes.length, 4);
});

test('the command fails the export on a per-request page and rejects a missing directory argument', (t) => {
  const files = [...COPY_FILES, '+not-found.html'];
  const good = exportFixture(t, {htmlRoutes: COPIES_AS_EXPORTED, files});
  const passed = spawnSync(process.execPath, [SCRIPT, good.dist], {encoding: 'utf8'});
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /every page is prerendered; dropped 3 grouped copies the client never hydrates and 3 unserved HTML files\. client\/build\.json names build [0-9a-f]{64}\.$/m);
  const bad = exportFixture(t, {htmlRoutes: [{...COPIES_AS_EXPORTED[3], loader: '_expo/loaders/shows.js'}], files});
  const failed = spawnSync(process.execPath, [SCRIPT, bad.dist], {encoding: 'utf8'});
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /FAIL \/\(tabs\)\/\(home\)\/shows has a loader, which runs per request/);
  const usage = spawnSync(process.execPath, [SCRIPT], {encoding: 'utf8'});
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /^usage: node scripts\/finalize-web-export\.mts <export-dir>/);
});

test('a preview page carries exactly one noindex,nofollow robots meta in its head, whatever robots it had', () => {
  assert.equal(PREVIEW_ROBOTS, 'noindex, nofollow');
  assert.equal(previewHtml('<html><head><title>Home</title></head><body></body></html>'), '<html><head><title>Home</title><meta name="robots" content="noindex, nofollow"></head><body></body></html>');
  assert.equal(
    previewHtml('<html><head><title>Shows</title><meta name="robots" content="noindex, follow"/></head><body><p>&lt;meta name="robots"&gt;</p></body></html>'),
    '<html><head><title>Shows</title><meta name="robots" content="noindex, nofollow"></head><body><p>&lt;meta name="robots"&gt;</p></body></html>',
  );
  assert.equal(previewHtml('<HEAD><meta name="robots" content="index"><meta name="robots" content="noindex"></HEAD>'), '<HEAD><meta name="robots" content="noindex, nofollow"></HEAD>');
  assert.throws(() => previewHtml('<title>no head</title>'), /no <\/head>/);
});

test('the preview routes make every page and the not-found page noindex,nofollow, and leave the global headers that reach API responses alone', () => {
  const manifest: Required<Pick<RawManifest, 'headers' | 'htmlRoutes' | 'pageHeaders'>> = {
    headers: {'X-Content-Type-Options': 'nosniff'},
    htmlRoutes: [],
    pageHeaders: [
      {headers: {'Cache-Control': 'public, max-age=0'}, namedRegex: EVERY_PATH},
      {headers: {'X-Robots-Tag': 'noindex'}, namedRegex: '^/shows(?:/)?$'},
      {headers: {'x-robots-tag': 'noindex', 'Cache-Control': 'no-cache'}, namedRegex: '^/anime(?:/)?$'},
    ],
  };
  const preview = previewManifest(manifest);
  assert.deepEqual(preview.headers, manifest.headers);
  assert.deepEqual(preview.pageHeaders, [
    {headers: {'Cache-Control': 'public, max-age=0'}, namedRegex: EVERY_PATH},
    {headers: {'X-Robots-Tag': 'noindex, nofollow'}, namedRegex: '^/shows(?:/)?$'},
    {headers: {'x-robots-tag': 'noindex, nofollow', 'Cache-Control': 'no-cache'}, namedRegex: '^/anime(?:/)?$'},
    {headers: {'X-Robots-Tag': 'noindex, nofollow'}, namedRegex: EVERY_PATH},
  ]);
  assert.deepEqual(manifest.pageHeaders[1].headers, {'X-Robots-Tag': 'noindex'});
  for (const path of ['/', '/shows', '/no-such-page', '/_expo/loaders/x']) assert.equal(new RegExp(EVERY_PATH).test(path), true, path);
  assert.deepEqual(previewManifest({htmlRoutes: []}).pageHeaders, [{headers: {'X-Robots-Tag': 'noindex, nofollow'}, namedRegex: EVERY_PATH}]);
});

test('the preview is derived only from a finalized export, into a directory of its own', (t) => {
  const files = [...COPY_FILES, '+not-found.html'];
  const unfinalized = exportFixture(t, {htmlRoutes: COPIES_AS_EXPORTED, files});
  const target = join(unfinalized.dist, '..', `${unfinalized.dist.split('/').pop()}-preview`);
  t.after(() => rmSync(target, {recursive: true, force: true}));
  assert.match(derivePreviewExport(unfinalized.dist, target).failures[0], /is not finalized: run node scripts\/finalize-web-export\.mts/);
  assert.equal(existsSync(target), false);
  finalizeWebExport(unfinalized.dist);
  const derived = derivePreviewExport(unfinalized.dist, target);
  assert.deepEqual(derived.failures, []);
  assert.deepEqual(derived.rewritten, ['server/(tabs)/(home)/shows.html', 'server/+not-found.html', 'server/_expo/routes.json']);
  assert.equal(readFileSync(join(target, BUILD_FILE), 'utf8'), readFileSync(join(unfinalized.dist, BUILD_FILE), 'utf8'));
  assert.match(readFileSync(join(target, 'server/+not-found.html'), 'utf8'), /<meta name="robots" content="noindex, nofollow"><\/head>/);
  assert.doesNotMatch(readFileSync(join(unfinalized.dist, 'server/+not-found.html'), 'utf8'), /robots/);
  const again = derivePreviewExport(unfinalized.dist, target);
  assert.deepEqual(again.failures, []);
  assert.equal((readFileSync(join(target, 'server/+not-found.html'), 'utf8').match(/name="robots"/g) ?? []).length, 1);
  assert.match(derivePreviewExport(unfinalized.dist, join(unfinalized.dist, 'server')).failures[0], /must be a directory of its own/);
  const missing = join(unfinalized.dist, '..', 'no-export');
  assert.match(derivePreviewExport(missing, target).failures[0], /no-export is not a web export \(no server\/_expo\/routes\.json\); run yarn export:web first/);
  assert.equal(existsSync(join(target, 'server/+not-found.html')), true);
});

test('the command takes an export and, with --preview, the directory to derive the preview into', (t) => {
  assert.deepEqual(parseFinalizeArguments(['dist']), {distDirectory: 'dist', previewDirectory: null});
  assert.deepEqual(parseFinalizeArguments(['dist', '--preview', 'dist-preview']), {distDirectory: 'dist', previewDirectory: 'dist-preview'});
  for (const argv of [[], ['--preview', 'dist-preview'], ['dist', '--preview'], ['dist', '--preview', '--x'], ['dist', 'extra'], ['dist', '--other', 'x']]) {
    assert.equal(parseFinalizeArguments(argv), null, argv.join(' '));
  }
  const files = [...COPY_FILES, '+not-found.html'];
  const fixture = exportFixture(t, {htmlRoutes: COPIES_AS_EXPORTED, files});
  assert.equal(spawnSync(process.execPath, [SCRIPT, fixture.dist], {encoding: 'utf8'}).status, 0);
  const target = `${fixture.dist}-preview`;
  t.after(() => rmSync(target, {recursive: true, force: true}));
  const derived = spawnSync(process.execPath, [SCRIPT, fixture.dist, '--preview', target], {encoding: 'utf8'});
  assert.equal(derived.status, 0, derived.stderr);
  assert.match(derived.stdout, /copied from .* with every page noindex, nofollow \(2 HTML files and routes\.json rewritten\)/);
  const refused = spawnSync(process.execPath, [SCRIPT, fixture.dist, '--preview', fixture.dist], {encoding: 'utf8'});
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /FAIL the preview export .* must be a directory of its own/);
});
