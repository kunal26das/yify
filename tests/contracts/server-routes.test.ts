import assert from 'node:assert/strict';
import {existsSync, readdirSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {LEGACY_REDIRECT_PATTERNS} from '@/server/middleware/legacyRedirects';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const V2 = join(ROOT, 'app/api/v2');
const POST_ROUTES = new Set(['availability+api.ts', 'resolve+api.ts']);
const OTHER_METHODS = ['PUT', 'PATCH', 'DELETE'];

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

test('the legacy catalog route keeps every v1 method on one handler and the auth proxy routes keep theirs', async () => {
  const catalog = await load(join(ROOT, 'app/api/catalog/[operation]+api.ts'));
  for (const method of ['HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(catalog[method], catalog.GET, method);
  const auth = await load(join(ROOT, 'app/__/auth/[...path]+api.ts'));
  assert.equal(auth.POST, auth.GET);
  const firebase = await load(join(ROOT, 'app/__/firebase/[...path]+api.ts'));
  assert.equal(typeof firebase.GET, 'function');
  assert.equal(firebase.POST, undefined);
});

test('the middleware matcher covers GET and HEAD on every legacy pattern', async () => {
  const middleware = await load(join(ROOT, 'app/+middleware.ts'));
  assert.deepEqual(middleware.unstable_settings, {matcher: {methods: ['GET', 'HEAD'], patterns: [...LEGACY_REDIRECT_PATTERNS]}});
  assert.equal(typeof middleware.default, 'function');
});

test('the deleted v1 subscriber and availability routes stay deleted', () => {
  for (const path of ['app/api/subscriber-catalog', 'app/api/native-subscriber-catalog', 'app/api/availability-alerts']) {
    assert.equal(existsSync(join(ROOT, path)), false, path);
    assert.equal(existsSync(join(ROOT, `${path}+api.ts`)), false, path);
  }
  assert.deepEqual(readdirSync(join(ROOT, 'app/api')).sort(), ['catalog', 'v2']);
});
