import assert from 'node:assert/strict';
import {readdirSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {APP_REDIRECTS, LEGACY_REDIRECT_PATTERNS} from '@/server/middleware/legacyRedirects';
import {stubFetch} from '@/server/testing/fetchStub';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORIGIN = 'https://yify.expo.app';
const V2 = join(ROOT, 'app/api/v2');
const POST_ROUTES = new Set(['availability+api.ts']);
const PRIVATE_ROUTES = new Set(['anime+api.ts', 'anime/access+api.ts']);
const OTHER_METHODS = ['PUT', 'PATCH', 'DELETE'];
const ALL_METHODS = ['HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'];
const V1_CATALOG_ROUTES = ['catalog', 'subscriber-catalog', 'native-subscriber-catalog'];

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

test('every v2 route answers OPTIONS with its CORS rules, aliases HEAD to GET and returns the 405 envelope for other methods', async () => {
  const routes = files(V2).filter((path) => path.endsWith('+api.ts'));
  assert.equal(routes.length, 18);
  assert.deepEqual(routes.map((path) => relative(V2, path)).filter((name) => PRIVATE_ROUTES.has(name)).sort(), [...PRIVATE_ROUTES].sort());
  for (const path of routes) {
    const name = relative(V2, path);
    const module = await load(path);
    const post = POST_ROUTES.has(name);
    const visibility = PRIVATE_ROUTES.has(name) ? 'private' : 'public';
    const own = post ? 'POST' : 'GET';
    const wrong = post ? ['GET', 'HEAD', ...OTHER_METHODS] : ['POST', ...OTHER_METHODS];
    assert.equal(typeof module[own], 'function', name);
    if (!post) assert.equal(module.HEAD, module.GET, name);
    const options = await (module.OPTIONS as Handler)();
    assert.equal(options.status, 204, name);
    assert.equal(options.headers.get('allow'), post ? 'POST, OPTIONS' : 'GET, HEAD, OPTIONS', name);
    assert.equal(options.headers.get('access-control-allow-origin'), '*', name);
    assert.equal(options.headers.get('access-control-allow-methods'), options.headers.get('allow'), name);
    assert.equal(options.headers.get('access-control-allow-headers'), visibility === 'private' ? 'Accept, Authorization, Content-Type, X-Yify-Client' : 'Accept, Content-Type, X-Yify-Client', name);
    assert.equal(options.headers.get('access-control-max-age'), '600', name);
    assert.equal(options.headers.get('access-control-allow-credentials'), null, name);
    assert.equal(options.headers.get('cache-control'), visibility === 'private' ? 'private, no-store' : 'no-store', name);
    assert.equal(options.headers.get('vary'), visibility === 'private' ? 'Authorization' : null, name);
    for (const method of wrong) {
      const response = await (module[method] as Handler)();
      assert.equal(response.status, 405, `${name} ${method}`);
      assert.equal(response.headers.get('cache-control'), visibility === 'private' ? 'private, no-store' : 'no-store', `${name} ${method}`);
      assert.equal(response.headers.get('vary'), visibility === 'private' ? 'Authorization' : null, `${name} ${method}`);
      assert.equal(response.headers.get('allow'), options.headers.get('allow'));
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${name} ${method}`);
      assert.equal(response.headers.get('access-control-expose-headers'), 'Retry-After', `${name} ${method}`);
      assert.deepEqual(await response.json(), {error: {code: 'method_not_allowed', message: 'The method is not allowed.'}});
    }
  }
});

test('the private v1 routes keep their own CORS rules: Authorization allowed and varied on, no v2 client header', async () => {
  const preflightHeaders = {'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization, Accept'};
  for (const route of ['subscriber-catalog', 'native-subscriber-catalog']) {
    const module = await load(join(ROOT, `app/api/${route}/[operation]+api.ts`));
    const response = await (module.OPTIONS as Handler)(new Request(`${ORIGIN}/api/${route}/anime?v=2`, {method: 'OPTIONS', headers: preflightHeaders}), {operation: 'anime'});
    assert.equal(response.status, 204, route);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', route);
    assert.equal(response.headers.get('access-control-allow-methods'), 'GET, OPTIONS', route);
    assert.equal(response.headers.get('access-control-allow-headers'), 'Accept, Content-Type, Authorization', route);
    assert.equal(response.headers.get('access-control-max-age'), '600', route);
    assert.equal(response.headers.get('access-control-expose-headers'), null, route);
    assert.equal(response.headers.get('vary'), 'Authorization', route);
    assert.equal(response.headers.get('cache-control'), 'private, no-store', route);
    const refused = await (module.OPTIONS as Handler)(new Request(`${ORIGIN}/api/${route}/anime?v=2`, {method: 'OPTIONS', headers: {...preflightHeaders, 'Access-Control-Request-Headers': 'X-Yify-Client'}}), {operation: 'anime'});
    assert.equal(refused.status, 400, route);
  }
  const status = await load(join(ROOT, 'app/api/availability-alerts/status+api.ts'));
  const response = await (status.OPTIONS as Handler)(new Request(`${ORIGIN}/api/availability-alerts/status`, {method: 'OPTIONS', headers: preflightHeaders}));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-methods'), 'GET, OPTIONS');
  assert.equal(response.headers.get('access-control-allow-headers'), 'Authorization, Accept');
  assert.equal(response.headers.get('access-control-max-age'), null);
  assert.equal(response.headers.get('vary'), 'Authorization');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('the three v1 catalog routes keep every v1 method on one handler and answer HEAD with the v1 405', async () => {
  for (const route of V1_CATALOG_ROUTES) {
    const module = await load(join(ROOT, `app/api/${route}/[operation]+api.ts`));
    assert.deepEqual(Object.keys(module).sort(), ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'], route);
    for (const method of ALL_METHODS) assert.equal(module[method], module.GET, `${route} ${method}`);
    const head = await (module.HEAD as Handler)(new Request(`${ORIGIN}/api/${route}/movies?v=2`, {method: 'HEAD'}), {operation: 'movies'});
    assert.equal(head.status, 405, route);
    assert.equal(head.headers.get('allow'), 'GET, OPTIONS', route);
    assert.equal(head.headers.get('cache-control'), route === 'catalog' ? 'no-store' : 'private, no-store', route);
    assert.deepEqual(await head.json(), {error: 'Method is not allowed'}, route);
  }
});

test('the v1 availability status route exports GET, OPTIONS and POST on one handler and nothing else', async () => {
  const module = await load(join(ROOT, 'app/api/availability-alerts/status+api.ts'));
  assert.deepEqual(Object.keys(module).sort(), ['GET', 'OPTIONS', 'POST']);
  assert.equal(typeof module.GET, 'function');
  assert.equal(module.OPTIONS, module.GET);
  assert.equal(module.POST, module.GET);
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
  for (const path of ['/movies', ...Object.keys(APP_REDIRECTS)]) {
    assert.ok(LEGACY_REDIRECT_PATTERNS.includes(path), path);
    assert.ok(LEGACY_REDIRECT_PATTERNS.includes(`${path}/`), `${path}/`);
  }
  assert.equal(LEGACY_REDIRECT_PATTERNS.some((pattern) => pattern.startsWith('/shows')), false);
  assert.ok(LEGACY_REDIRECT_PATTERNS.includes('/movie/[id]') && LEGACY_REDIRECT_PATTERNS.includes('/show/[imdbId]'));
});

test('app/api serves all four v1 routes beside v2 and nothing else', () => {
  assert.deepEqual(readdirSync(join(ROOT, 'app/api')).sort(), ['availability-alerts', 'catalog', 'native-subscriber-catalog', 'subscriber-catalog', 'v2']);
  for (const route of V1_CATALOG_ROUTES) assert.deepEqual(readdirSync(join(ROOT, `app/api/${route}`)), ['[operation]+api.ts'], route);
  assert.deepEqual(readdirSync(join(ROOT, 'app/api/availability-alerts')), ['status+api.ts']);
});
