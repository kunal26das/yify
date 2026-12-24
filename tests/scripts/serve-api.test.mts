import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {RouteInfo} from 'expo-server/private';
import {API_PREFIX, DEFAULT_BUILD, DEFAULT_FIXTURE_BUILD, DEFAULT_PORT, createApiHandler, loadHttpAdapter, parseArguments, startApiServer} from '../../scripts/dev/serve-api.mts';
import type {ApiServer, ApiServerOptions} from '../../scripts/dev/serve-api.mts';

const ROUTE_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept, Content-Type, X-Yify-Client',
  'Access-Control-Max-Age': '600',
};

function apiRoute(page: string): RouteInfo<string> {
  return {file: `_expo/functions${page}+api.js`, page, namedRegex: `^${page}(?:/)?$`, routeKeys: {}};
}

function serverBuild(t: TestContext): string {
  const build = mkdtempSync(join(tmpdir(), 'yify-serve-api-'));
  t.after(() => rmSync(build, {recursive: true, force: true}));
  mkdirSync(join(build, '_expo', 'functions', 'api', 'v2'), {recursive: true});
  writeFileSync(join(build, '_expo', 'routes.json'), JSON.stringify({
    apiRoutes: [apiRoute('/api/v2/discover'), apiRoute('/api/v2/broken')],
    htmlRoutes: [{file: 'index.tsx', page: '/index', namedRegex: '^/(?:/)?$', routeKeys: {}}],
    notFoundRoutes: [],
    redirects: [],
    rewrites: [],
  }));
  writeFileSync(join(build, 'index.html'), '<!DOCTYPE html><title>page</title>');
  writeFileSync(join(build, '_expo', 'functions', 'api', 'v2', 'discover+api.js'), [
    `const headers = ${JSON.stringify(ROUTE_HEADERS)};`,
    'exports.OPTIONS = async () => new Response(null, {status: 204, headers});',
    'exports.GET = async (request) => Response.json({v: 2, fixtures: process.env.YIFY_API_FIXTURES === "1", query: new URL(request.url).search, client: request.headers.get("x-yify-client")}, {headers: {"Access-Control-Allow-Origin": "*"}});',
  ].join('\n'));
  writeFileSync(join(build, '_expo', 'functions', 'api', 'v2', 'broken+api.js'), 'exports.GET = async () => { throw new Error("route failed"); };');
  return build;
}

async function serve(t: TestContext, options: ApiServerOptions): Promise<ApiServer> {
  const server = await startApiServer({port: 0, ...options});
  t.after(() => server.close());
  return server;
}

test('a route answers its own preflight, so the desktop client header is allowed exactly as on EAS Hosting', async (t) => {
  const lines: string[] = [];
  const server = await serve(t, {build: serverBuild(t), log: (line) => lines.push(line)});
  const preflight = await fetch(`${server.origin}/api/v2/discover?order=desc&page=1&sort=date_added`, {
    method: 'OPTIONS',
    headers: {'Origin': 'http://127.0.0.1:41783', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-yify-client'},
  });
  assert.equal(preflight.status, 204);
  for (const [name, value] of Object.entries(ROUTE_HEADERS)) assert.equal(preflight.headers.get(name), value, name);
  const response = await fetch(`${server.origin}/api/v2/discover?order=desc&page=1&sort=date_added`, {headers: {'X-Yify-Client': 'web/2.0.0'}});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(await response.json(), {v: 2, fixtures: process.env.YIFY_API_FIXTURES === '1', query: '?order=desc&page=1&sort=date_added', client: 'web/2.0.0'});
  assert.deepEqual(lines, ['OPTIONS /api/v2/discover?order=desc&page=1&sort=date_added 204', 'GET /api/v2/discover?order=desc&page=1&sort=date_added 200']);
});

test('only API routes are served, and a failing route becomes a plain server error', async (t) => {
  const server = await serve(t, {build: serverBuild(t)});
  for (const path of ['/', '/title/movie/38698', '/_expo/static/js/web/entry.js', '/apiv2/discover']) {
    const response = await fetch(`${server.origin}${path}`);
    assert.equal(response.status, 404, path);
    assert.equal(await response.text(), 'Not found');
  }
  const missing = await fetch(`${server.origin}/api/v2/nothing-here`);
  assert.equal(missing.status, 404);
  const broken = await fetch(`${server.origin}/api/v2/broken`);
  assert.equal(broken.status, 500);
  assert.equal(await broken.text(), 'Server error');
  assert.equal((await fetch(`${server.origin}/api/v2/discover`, {method: 'DELETE'})).status, 405);
});

test('fixture mode is switched on for the route modules in the same process', async (t) => {
  const previous = process.env.YIFY_API_FIXTURES;
  t.after(() => {
    if (previous === undefined) delete process.env.YIFY_API_FIXTURES;
    else process.env.YIFY_API_FIXTURES = previous;
  });
  delete process.env.YIFY_API_FIXTURES;
  const server = await serve(t, {build: serverBuild(t), fixtures: true});
  const body: {fixtures: boolean} = await (await fetch(`${server.origin}/api/v2/discover`)).json();
  assert.equal(body.fixtures, true);
});

test('a missing server export is refused with the command that builds it', () => {
  assert.throws(() => createApiHandler({build: join(tmpdir(), 'yify-no-such-build')}), /holds no server routes\. Run yarn export:web first\./);
});

test('arguments choose the port, the server build and fixture mode, and anything else prints the usage', () => {
  assert.deepEqual(parseArguments([]), {port: DEFAULT_PORT, build: DEFAULT_BUILD, fixtures: false});
  assert.deepEqual(parseArguments(['--fixtures']), {port: DEFAULT_PORT, build: DEFAULT_FIXTURE_BUILD, fixtures: true});
  assert.match(DEFAULT_BUILD, /[\\/]dist[\\/]server$/);
  assert.match(DEFAULT_FIXTURE_BUILD, /[\\/]dist-fixtures[\\/]server$/);
  assert.deepEqual(parseArguments(['--port', '0', '--build', 'dist/server', '--fixtures']), {port: 0, build: resolve('dist/server'), fixtures: true});
  for (const argv of [['--port'], ['--port', '70000'], ['--port', 'x'], ['--build'], ['--live']]) {
    assert.throws(() => parseArguments(argv), /usage: node scripts\/dev\/serve-api\.mts/, argv.join(' '));
  }
  assert.equal(DEFAULT_PORT, 18790);
  assert.equal(API_PREFIX, '/api/');
  assert.equal(typeof loadHttpAdapter().createRequestHandler, 'function');
});

test('the app pins expo-server exactly, at the copy expo-router resolves', () => {
  const rootRequire = createRequire(import.meta.url);
  const manifest: {dependencies: Record<string, string>} = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const routerRequire = createRequire(rootRequire.resolve('expo-router/package.json'));
  assert.equal(rootRequire.resolve('expo-server/package.json'), routerRequire.resolve('expo-server/package.json'));
  const installed: {version: string} = rootRequire('expo-server/package.json');
  assert.equal(manifest.dependencies['expo-server'], installed.version);
});
