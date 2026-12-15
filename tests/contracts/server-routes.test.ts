import assert from 'node:assert/strict';
import {existsSync, readdirSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {APP_REDIRECTS, LEGACY_REDIRECT_PATTERNS} from '@/server/middleware/legacyRedirects';
import {stubFetch} from '@/server/testing/fetchStub';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORIGIN = 'https://yify.expo.app';
const V2 = join(ROOT, 'app/api/v2');
const POST_ROUTES = new Set(['availability+api.ts', 'resolve+api.ts']);
const OTHER_METHODS = ['PUT', 'PATCH', 'DELETE'];
const ALL_METHODS = ['HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'];

type Handler = (request?: Request, params?: Record<string, string>) => Response | Promise<Response>;

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

async function load(path: string): Promise<Record<string, unknown>> {
  return await import(pathToFileURL(path).href) as Record<string, unknown>;
}

test('every v2 route answers OPTIONS, aliases HEAD to GET and returns the 405 envelope for other methods', async () => {
  const routes = files(V2).filter((path) => path.endsWith('+api.ts'));
  assert.equal(routes.length, 16);
  for (const path of routes) {
    const name = relative(V2, path);
    const module = await load(path);
    const post = POST_ROUTES.has(name);
    const own = post ? 'POST' : 'GET';
    const wrong = post ? ['GET', 'HEAD', ...OTHER_METHODS] : ['POST', ...OTHER_METHODS];
    assert.equal(typeof module[own], 'function', name);
    if (!post) assert.equal(module.HEAD, module.GET, name);
    const options = await (module.OPTIONS as Handler)();
    assert.equal(options.status, 204, name);
    assert.equal(options.headers.get('allow'), post ? 'POST, OPTIONS' : 'GET, HEAD, OPTIONS', name);
    assert.equal(options.headers.get('access-control-allow-origin'), null, name);
    for (const method of wrong) {
      const response = await (module[method] as Handler)();
      assert.equal(response.status, 405, `${name} ${method}`);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('allow'), options.headers.get('allow'));
      assert.deepEqual(await response.json(), {error: {code: 'method_not_allowed', message: 'The method is not allowed.'}});
    }
  }
});

test('the legacy catalog route keeps every v1 method on one handler and answers HEAD with the v1 405', async () => {
  const catalog = await load(join(ROOT, 'app/api/catalog/[operation]+api.ts'));
  for (const method of ALL_METHODS) assert.equal(catalog[method], catalog.GET, method);
  const head = await (catalog.HEAD as Handler)(new Request(`${ORIGIN}/api/catalog/movies?v=2`, {method: 'HEAD'}), {operation: 'movies'});
  assert.equal(head.status, 405);
  assert.equal(head.headers.get('allow'), 'GET, OPTIONS');
  assert.equal(head.headers.get('cache-control'), 'no-store');
});

test('both auth proxy routes hand every method to the proxy, which relays GET, HEAD and POST and answers the rest itself', async () => {
  const seen: string[] = [];
  const stub = stubFetch((request) => {
    seen.push(`${request.method} ${new URL(request.url).pathname}`);
    return new Response(request.method === 'HEAD' ? null : '{}', {status: 200, headers: {'Content-Type': 'application/json', 'Content-Length': '2'}});
  });
  try {
    for (const [area, allowed] of [['auth', ['GET', 'HEAD', 'POST']], ['firebase', ['GET', 'HEAD']]] as const) {
      const module = await load(join(ROOT, `app/__/${area}/[...path]+api.ts`));
      for (const method of ['GET', ...ALL_METHODS]) {
        if (method !== 'GET') assert.equal(module[method], module.GET, `${area} ${method}`);
        const body = method === 'POST' || method === 'PUT' || method === 'PATCH' ? '{}' : undefined;
        const response = await (module[method] as Handler)(new Request(`${ORIGIN}/__/${area}/init.json`, {method, body}), {path: 'init.json'});
        const relayed = (allowed as readonly string[]).includes(method);
        assert.equal(response.status, relayed ? 200 : 405, `${area} ${method}`);
        assert.equal(response.headers.get('cache-control'), 'no-store', `${area} ${method}`);
        assert.equal(response.headers.get('content-security-policy'), "frame-ancestors 'self'", `${area} ${method}`);
        assert.equal(response.headers.get('content-security-policy-report-only'), "frame-ancestors 'self'", `${area} ${method}`);
        if (!relayed) assert.equal(response.headers.get('allow'), allowed.join(', '), `${area} ${method}`);
        if (method === 'HEAD') assert.equal(response.body, null, `${area} HEAD`);
      }
    }
    assert.deepEqual(seen, ['GET /__/auth/init.json', 'HEAD /__/auth/init.json', 'POST /__/auth/init.json', 'GET /__/firebase/init.json', 'HEAD /__/firebase/init.json']);
  } finally {
    stub.restore();
  }
});

test('the middleware matcher covers GET and HEAD on every legacy pattern, with and without a trailing slash', async () => {
  const middleware = await load(join(ROOT, 'app/+middleware.ts'));
  assert.deepEqual(middleware.unstable_settings, {matcher: {methods: ['GET', 'HEAD'], patterns: [...LEGACY_REDIRECT_PATTERNS]}});
  assert.equal(typeof middleware.default, 'function');
  for (const path of ['/movies', '/shows', ...Object.keys(APP_REDIRECTS)]) {
    assert.ok(LEGACY_REDIRECT_PATTERNS.includes(path), path);
    assert.ok(LEGACY_REDIRECT_PATTERNS.includes(`${path}/`), `${path}/`);
  }
  assert.ok(LEGACY_REDIRECT_PATTERNS.includes('/movie/[id]') && LEGACY_REDIRECT_PATTERNS.includes('/show/[imdbId]'));
});

test('the deleted v1 subscriber and availability routes stay deleted', () => {
  for (const path of ['app/api/subscriber-catalog', 'app/api/native-subscriber-catalog', 'app/api/availability-alerts']) {
    assert.equal(existsSync(join(ROOT, path)), false, path);
    assert.equal(existsSync(join(ROOT, `${path}+api.ts`)), false, path);
  }
  assert.deepEqual(readdirSync(join(ROOT, 'app/api')).sort(), ['catalog', 'v2']);
});
