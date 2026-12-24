import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {IncomingMessage} from 'node:http';
import type {AddressInfo} from 'node:net';
import {join} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {PreviewResult} from '../../scripts/check-web-preview.mts';

interface Answer {
  status?: number;
  type?: string;
  body?: string;
  headers?: Record<string, string>;
}

type Routes = Record<string, (request: IncomingMessage) => Answer>;

interface Served {
  url: string;
  requests: string[];
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

const checker = import('../../scripts/check-web-preview.mts');
const SCRIPT = join(import.meta.dirname, '../../scripts/check-web-preview.mts');

const HOME = '<!DOCTYPE html><html><head><title>Yify — find where to watch movies and TV</title></head><body><div id="root"></div></body></html>';
const TITLE = '<!DOCTYPE html><html><head><title>Movie | Yify</title><meta name="robots" content="noindex, nofollow"/></head><body><div id="root"></div></body></html>';
const NOT_FOUND = '<!DOCTYPE html><html><head><title>Yify</title></head><body><div id="root"></div></body></html>';

function serverExport(overrides: Routes = {}): Routes {
  return {
    '/api/v2/health': () => ({type: 'application/json', body: JSON.stringify({v: 2, ok: true, upstream: 'ok'})}),
    '/': () => ({type: 'text/html; charset=utf-8', body: HOME}),
    '/title/movie/38698-the-matrix-resurrections': () => ({type: 'text/html', body: TITLE, headers: {'x-robots-tag': 'noindex'}}),
    '/api/v2/title/movie/38698': () => ({type: 'application/json', body: JSON.stringify({v: 2, title: {key: 'movie:38698'}})}),
    '/_expo/loaders/title/movie/38698': () => ({status: 404, type: 'text/html', body: NOT_FOUND}),
    ...overrides,
  };
}

async function serve(t: TestContext, routes: Routes): Promise<Served> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url!);
    const route = routes[new URL(request.url!, 'http://127.0.0.1').pathname] ?? routes['*'];
    if (route === undefined) {
      response.writeHead(404, {'content-type': 'text/plain'});
      response.end('Not Found');
      return;
    }
    const {status = 200, type, body = '', headers = {}} = route(request);
    response.writeHead(status, type === undefined ? headers : {'content-type': type, ...headers});
    response.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((done) => {
    server.closeAllConnections();
    server.close(done);
  }));
  return {url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, requests};
}

async function run(args: readonly string[]): Promise<RunResult> {
  const child = spawn(process.execPath, [SCRIPT, ...args], {stdio: ['ignore', 'pipe', 'pipe']});
  const output = {stdout: '', stderr: ''};
  child.stdout.on('data', (chunk: Buffer) => {
    output.stdout += chunk;
  });
  child.stderr.on('data', (chunk: Buffer) => {
    output.stderr += chunk;
  });
  const [code] = await once(child, 'exit') as [number | null, NodeJS.Signals | null];
  return {code, ...output};
}

test('a server export at the origin root passes every preview check', async (t) => {
  const {checkWebPreview} = await checker;
  const server = await serve(t, serverExport());
  const result = await checkWebPreview(server.url);
  assert.equal(result.baseUrl, server.url);
  assert.equal('tmdbKey' in result, false);
  assert.deepEqual(result.checks.map((check) => check.path), ['/api/v2/health', '/', '/title/movie/38698-the-matrix-resurrections', '/api/v2/title/movie/38698', '/_expo/loaders/title/movie/38698']);
  assert.ok(server.requests.includes('/api/v2/title/movie/38698'));
  assert.ok(server.requests.every((path) => !path.includes('region=')));
});

test('a static server with an SPA fallback fails before any browser navigation', async (t) => {
  const {checkWebPreview} = await checker;
  const server = await serve(t, {'*': () => ({type: 'text/html', body: HOME})});
  await assert.rejects(checkWebPreview(server.url), /\/api\/v2\/health: expected application\/json; a static server cannot run the API routes/);
  assert.deepEqual(server.requests, ['/api/v2/health']);
});

test('a static server without API routes reports the missing health route', async (t) => {
  const {checkWebPreview} = await checker;
  const server = await serve(t, {'/': () => ({type: 'text/html', body: HOME})});
  await assert.rejects(checkWebPreview(server.url), /\/api\/v2\/health: expected HTTP 200, received 404/);
});

test('the movie page must be the prerendered template, without per-title JSON-LD or a canonical link', async (t) => {
  const {checkWebPreview} = await checker;
  const fallback = await serve(t, serverExport({'/title/movie/38698-the-matrix-resurrections': () => ({type: 'text/html', body: HOME, headers: {'x-robots-tag': 'noindex'}})}));
  await assert.rejects(checkWebPreview(fallback.url), /expected the prerendered movie template "Movie \| Yify"; serve the web export with its API routes/);
  const rendered = TITLE.replace('</head>', '<link rel="canonical" href="https://yify.expo.app/title/movie/38698-the-matrix-resurrections"/></head>').replace('</body>', '<script type="application/ld+json">{"@type":"Movie"}</script></body>');
  const server = await serve(t, serverExport({'/title/movie/38698-the-matrix-resurrections': () => ({type: 'text/html', body: rendered, headers: {'x-robots-tag': 'noindex'}})}));
  await assert.rejects(checkWebPreview(server.url), /the template carries JSON-LD or a canonical link/);
});

test('an indexable movie page fails: movie pages are noindex in the meta and the header', async (t) => {
  const {checkWebPreview} = await checker;
  const header = await serve(t, serverExport({'/title/movie/38698-the-matrix-resurrections': () => ({type: 'text/html', body: TITLE})}));
  await assert.rejects(checkWebPreview(header.url), /movie pages must be noindex in the robots meta and the X-Robots-Tag header/);
  const meta = await serve(t, serverExport({'/title/movie/38698-the-matrix-resurrections': () => ({type: 'text/html', body: TITLE.replace('noindex, nofollow', 'index, follow'), headers: {'x-robots-tag': 'noindex'}})}));
  await assert.rejects(checkWebPreview(meta.url), /movie pages must be noindex/);
});

test('health and title data keep their v2 shapes, and a loader path is the not-found page', async (t) => {
  const {checkWebPreview} = await checker;
  const legacy = await serve(t, serverExport({'/api/v2/health': () => ({type: 'application/json', body: '{"ok":true}'})}));
  await assert.rejects(checkWebPreview(legacy.url), /\/api\/v2\/health: expected \{v: 2, ok: true, upstream: "ok"\}/);
  const tmdbEra = await serve(t, serverExport({'/api/v2/health': () => ({type: 'application/json', body: '{"v":2,"ok":true,"tmdbKey":"fixtures"}'})}));
  await assert.rejects(checkWebPreview(tmdbEra.url), /\/api\/v2\/health: expected \{v: 2, ok: true, upstream: "ok"\}/);
  const title = await serve(t, serverExport({'/api/v2/title/movie/38698': () => ({type: 'application/json', body: '{"v":2,"title":{"key":"movie:603"}}'})}));
  await assert.rejects(checkWebPreview(title.url), /invalid title response shape/);
  const loader = await serve(t, serverExport({'/_expo/loaders/title/movie/38698': () => ({type: 'application/json', body: 'null'})}));
  await assert.rejects(checkWebPreview(loader.url), /expected the 404 not-found page, received 200; no page has a loader/);
  const broken = await serve(t, serverExport({'/api/v2/health': () => ({type: 'application/json', body: '{'})}));
  await assert.rejects(checkWebPreview(broken.url), /\/api\/v2\/health: invalid JSON/);
  const untitled = await serve(t, serverExport({'/': () => ({type: 'text/html', body: '<html><head><title>Other</title></head><body><div id="root"></div></body></html>'})}));
  await assert.rejects(checkWebPreview(untitled.url), /\/: the page title does not start with Yify/);
});

test('a redirect, even to another origin, is never followed', async (t) => {
  const {checkWebPreview} = await checker;
  const server = await serve(t, serverExport({'/api/v2/health': () => ({status: 302, headers: {location: 'https://example.com/api/v2/health'}})}));
  await assert.rejects(checkWebPreview(server.url), /\/api\/v2\/health: preview request failed, timed out or redirected/);
});

test('the preview URL must be a bare HTTP origin root', async () => {
  const {checkWebPreview} = await checker;
  await assert.rejects(checkWebPreview('not a url'), /absolute HTTP URL/);
  await assert.rejects(checkWebPreview('ftp://127.0.0.1/'), /HTTP origin without credentials/);
  await assert.rejects(checkWebPreview('http://user:secret@127.0.0.1/'), /HTTP origin without credentials/);
  await assert.rejects(checkWebPreview('http://127.0.0.1/?q=1'), /HTTP origin without credentials, query/);
  await assert.rejects(checkWebPreview('http://127.0.0.1/yify/'), /origin root: the v2 web build has no base path/);
});

test('browser requests stay on the preview origin and named asset origins', async () => {
  const {isPreviewRequestAllowed} = await checker;
  const preview = 'http://127.0.0.1:8858/';
  assert.equal(isPreviewRequestAllowed('http://127.0.0.1:8858/_expo/static/js/web/entry.js', preview), true);
  assert.equal(isPreviewRequestAllowed('https://image.tmdb.org/t/p/w780/a.jpg', preview, ['https://image.tmdb.org']), true);
  assert.equal(isPreviewRequestAllowed('https://image.tmdb.org/t/p/w780/a.jpg', preview), false);
  assert.equal(isPreviewRequestAllowed('https://o1.ingest.us.sentry.io/api/1/envelope/', preview), false);
  assert.equal(isPreviewRequestAllowed('https://www.google-analytics.com/g/collect', preview), false);
  assert.equal(isPreviewRequestAllowed('http://127.0.0.1:8859/', preview), false);
  assert.equal(isPreviewRequestAllowed('http://user:secret@127.0.0.1:8858/', preview), false);
  assert.equal(isPreviewRequestAllowed('javascript:alert(1)', preview), false);
  assert.equal(isPreviewRequestAllowed('not a url', preview), false);
});

test('the command line prints usage, the readiness error and the telemetry hosts to block', async (t) => {
  const usage = await run([]);
  assert.equal(usage.code, 2);
  assert.match(usage.stderr, /usage: node scripts\/check-web-preview\.mts <preview-origin>/);
  const closed = createServer();
  closed.listen(0, '127.0.0.1');
  await once(closed, 'listening');
  const port = (closed.address() as AddressInfo).port;
  await new Promise((done) => closed.close(done));
  const refused = await run([`http://127.0.0.1:${port}/`]);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /^Preview is not ready: \/api\/v2\/health: preview request failed, timed out or redirected\. Serve the fixture export with YIFY_API_FIXTURES=1 npx expo serve dist-fixtures --port <port> before browser navigation\.\n$/);
  assert.doesNotMatch(refused.stderr, /\n\s+at /);
  const server = await serve(t, serverExport());
  const ready = await run([server.url]);
  assert.equal(ready.code, 0);
  assert.equal((JSON.parse(ready.stdout.slice(0, ready.stdout.lastIndexOf('}') + 1)) as PreviewResult).checks.length, 5);
  assert.match(ready.stdout, /Block \*\.ingest\.us\.sentry\.io, \*\.google-analytics\.com, \*\.analytics\.google\.com, www\.googletagmanager\.com in the browser before navigating\./);
});
