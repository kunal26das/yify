import assert from 'node:assert/strict';
import {join} from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {exportJWK, generateKeyPair, SignJWT} from 'jose';
import {createCatalogHandler} from '@/server/catalog/handler';
import {createCatalogRepositories} from '@/server/catalog/repositories';
import {createSubscriberAuthorizer} from '@/server/catalog/subscribers/authorizer';
import {apiLines, captureLogs} from '@/server/testing/capture';
import {createLoaderFetch} from '@/server/testing/loaderRecordings';
import {metadataViolations} from '@/server/testing/metadataOnly';
import {resetServerState, stubFetch} from '@/server/testing/fetchStub';
import {animeParams, createAnimeRoutes} from './anime';
import {createAnimeAccessRoute} from './animeAccess';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const ORIGIN = 'https://yify.expo.app';
const NOW = Date.UTC(2026, 11, 22, 12);
const PROJECT = 'demo-yify';
const UID = 'anime-subscriber';
const PRODUCT = 'prodanimemonthly';
const API_KEY = 'sk_animeroutetestcredential00000';
const GOOGLE_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const SUBSCRIPTIONS = `https://api.revenuecat.com/v2/projects/8b6ff243/customers/${UID}/subscriptions`;
const ENV = {
  YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID: PROJECT,
  YIFY_SUBSCRIBER_REVENUECAT_API_KEY: API_KEY,
  YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS: PRODUCT,
};
const PRIVATE_HEADERS = {
  'cache-control': 'private, no-store',
  'cdn-cache-control': 'no-store',
  'vary': 'Authorization',
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'Retry-After',
};

type Mode = 'active' | 'none' | 'outage' | 'keys';
type Handler = (request: Request, params?: Record<string, string>) => Promise<Response>;

const keys = await generateKeyPair('RS256');
const jwk = {...await exportJWK(keys.publicKey), kid: 'anime-key', alg: 'RS256', use: 'sig'};
const SIGNED_AT = Math.floor(Date.now() / 1000);
const ISSUED_AT = Math.min(NOW / 1000, SIGNED_AT);
const EXPIRES_AT = Math.max(NOW / 1000, SIGNED_AT) + 86_400;
const token = await new SignJWT({sub: UID, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, iat: ISSUED_AT - 60, auth_time: ISSUED_AT - 120, exp: EXPIRES_AT})
  .setProtectedHeader({alg: 'RS256', kid: jwk.kid}).sign(keys.privateKey);

const originalLog = console.log;
const originalNow = Date.now;

beforeEach(() => {
  console.log = () => undefined;
  Date.now = () => NOW;
  resetServerState();
});

afterEach(() => {
  console.log = originalLog;
  Date.now = originalNow;
});

function subscription(projectId = 'proj8b6ff243') {
  return {
    object: 'subscription', id: 'sub1ab2c3d4e5', customer_id: UID, original_customer_id: UID, product_id: PRODUCT,
    starts_at: NOW - 20 * 86_400_000, current_period_starts_at: NOW - 86_400_000, current_period_ends_at: NOW + 29 * 86_400_000,
    ends_at: NOW + 29 * 86_400_000, gives_access: true, pending_payment: false, auto_renewal_status: 'will_renew', status: 'active',
    entitlements: {object: 'list', items: [{object: 'entitlement', project_id: projectId, id: 'entl2b0b9c6396', lookup_key: 'remove_ads', display_name: 'Supporter', state: 'active'}], next_page: null},
    environment: 'production', store: 'play_store', ownership: 'purchased', country: 'IN',
  };
}

function identityResponse(url: string, mode: Mode): Response | null {
  if (url === GOOGLE_KEYS && mode === 'keys') return new Response('unavailable', {status: 503});
  if (url === GOOGLE_KEYS) return Response.json({keys: [jwk]}, {headers: {'Cache-Control': 'public, max-age=60'}});
  if (url.startsWith(SUBSCRIPTIONS)) {
    if (mode === 'outage') return Response.json({type: 'server_error'}, {status: 500});
    return Response.json({object: 'list', items: mode === 'active' ? [subscription()] : [], next_page: null});
  }
  return null;
}

function authorizer(mode: Mode, options: {firebaseProjectId?: string} = {}) {
  const urls: string[] = [];
  const authorize = createSubscriberAuthorizer({
    firebaseProjectId: options.firebaseProjectId ?? PROJECT, ownerUid: '', revenueCatApiKey: API_KEY, revenueCatProductIds: [PRODUCT], now: () => NOW,
    keys: new Map(),
    fetch: (async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      const response = identityResponse(url, mode);
      if (response === null) throw new TypeError('fetch failed');
      return response;
    }) as typeof fetch,
  });
  return {authorize, urls};
}

function routes(mode: Mode, options: {firebaseProjectId?: string} = {}) {
  const upstream = createLoaderFetch();
  const identity = authorizer(mode, options);
  return {...createAnimeRoutes({authorize: identity.authorize, fetch: () => upstream.fetch}), upstream, identity};
}

function get(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}/api/v2${path}`, {headers: {Accept: 'application/json', ...headers}});
}

function signedIn(path: string): Request {
  return get(path, {Authorization: `Bearer ${token}`});
}

function assertPrivate(response: Response, label: string) {
  for (const [name, value] of Object.entries(PRIVATE_HEADERS)) assert.equal(response.headers.get(name), value, `${label} ${name}`);
}

test('both anime routes answer 401 without a valid token, 403 without a qualifying subscription and 503 without configuration, all private and no-store', async () => {
  for (const path of ['/anime', '/anime/access']) {
    const pick = (handlers: {list: Handler; access: Handler}) => path === '/anime' ? handlers.list : handlers.access;
    const missing = routes('active');
    const unsigned = await pick(missing)(get(path));
    assert.equal(unsigned.status, 401, path);
    assert.deepEqual(await unsigned.json(), {error: {code: 'unauthorized', message: 'Sign in to continue.'}});
    assertPrivate(unsigned, `${path} 401`);
    const malformed = await pick(missing)(get(path, {Authorization: 'Bearer not-a-token'}));
    assert.equal(malformed.status, 401, path);
    assertPrivate(malformed, `${path} malformed 401`);
    const forged = await pick(missing)(get(path, {Authorization: `Bearer ${token.slice(0, -4)}AAAA`}));
    assert.equal(forged.status, 401, path);
    assert.deepEqual(missing.identity.urls, [GOOGLE_KEYS], path);
    assert.deepEqual(missing.upstream.urls, [], path);

    const unsubscribed = routes('none');
    const refused = await pick(unsubscribed)(signedIn(path));
    assert.equal(refused.status, 403, path);
    assert.deepEqual(await refused.json(), {error: {code: 'subscription_required', message: 'An active subscription is required.'}});
    assertPrivate(refused, `${path} 403`);
    assert.deepEqual(unsubscribed.upstream.urls, [], path);

    const unconfigured = routes('active', {firebaseProjectId: ''});
    const unavailable = await pick(unconfigured)(signedIn(path));
    assert.equal(unavailable.status, 503, path);
    assert.equal(unavailable.headers.get('retry-after'), '30');
    assert.deepEqual(await unavailable.json(), {error: {code: 'verification_unavailable', message: 'Subscription verification is temporarily unavailable.', retryAfterSeconds: 30}});
    assertPrivate(unavailable, `${path} 503`);
    assert.deepEqual(unconfigured.identity.urls, [], path);

    const outage = routes('outage');
    assert.equal((await pick(outage)(signedIn(path))).status, 503, path);
  }
});

test('a paying subscriber gets the access answer and metadata-only anime releases, private and no-store', async () => {
  const {list, access, upstream, identity} = routes('active');
  const allowed = await access(signedIn('/anime/access'));
  assert.equal(allowed.status, 200);
  assertPrivate(allowed, 'access 200');
  assert.deepEqual(await allowed.json(), {v: 2, allowed: true});
  assert.deepEqual(identity.urls.map((url) => new URL(url).pathname), [new URL(GOOGLE_KEYS).pathname, new URL(SUBSCRIPTIONS).pathname]);
  const response = await list(signedIn('/anime?category=english'));
  assert.equal(response.status, 200);
  assertPrivate(response, 'anime 200');
  const body = await response.json();
  assert.equal(body.v, 2);
  assert.ok(body.releases.length > 0);
  assert.ok(body.releases.every((release: {id: number; category: string}) => Number.isSafeInteger(release.id) && release.category === 'english'));
  assert.deepEqual(Object.keys(body.releases[0]).sort(), ['category', 'downloadCount', 'id', 'peers', 'seeds', 'size', 'title', 'uploadedAt']);
  assert.deepEqual(metadataViolations(body), []);
  assert.deepEqual(upstream.urls, ['https://nyaa.si/?page=rss&c=1_2']);
});

test('anime parameters are validated before authorization or any upstream request', async () => {
  const {list, access, upstream, identity} = routes('active');
  for (const path of ['/anime?category=all', '/anime?category=movies', `/anime?query=${'a'.repeat(201)}`, '/anime?query=a%00b', '/anime?page=2', '/anime?query=a&query=b']) {
    const response = await list(signedIn(path));
    assert.equal(response.status, 400, path);
    assert.equal((await response.json()).error.code, 'invalid_request', path);
    assertPrivate(response, path);
  }
  const extra = await access(signedIn('/anime/access?uid=other'));
  assert.equal(extra.status, 400);
  assertPrivate(extra, 'access 400');
  assert.deepEqual(identity.urls, []);
  assert.deepEqual(upstream.urls, []);
  assert.deepEqual(animeParams(new URL(`${ORIGIN}/api/v2/anime`)), {});
  assert.deepEqual(animeParams(new URL(`${ORIGIN}/api/v2/anime?category=raw&query=%20moonlight%20`)), {category: 'raw', query: 'moonlight'});
  assert.deepEqual(animeParams(new URL(`${ORIGIN}/api/v2/anime?query=%20%20`)), {});
});

test('an upstream rate limit answers 503 with Retry-After and a failed feed 502, both private', async () => {
  const limited = createLoaderFetch(() => new Response('slow down', {status: 429, headers: {'Retry-After': '45'}}));
  const {list} = createAnimeRoutes({authorize: authorizer('active').authorize, fetch: () => limited.fetch});
  const response = await list(signedIn('/anime'));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '45');
  assert.deepEqual(await response.json(), {error: {code: 'upstream_rate_limited', message: 'The catalog is rate limited.', retryAfterSeconds: 45}});
  assertPrivate(response, 'anime 503');
  const broken = createLoaderFetch(() => new Response('<html></html>', {status: 200, headers: {'Content-Type': 'text/html'}}));
  const failed = await createAnimeRoutes({authorize: authorizer('active').authorize, fetch: () => broken.fetch}).list(signedIn('/anime?category=raw'));
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).error.code, 'upstream_unavailable');
  assertPrivate(failed, 'anime 502');
});

test('the anime log line tells a Nyaa rate limit, the cooldown after it and each failed subscriber check apart', async () => {
  const logs = captureLogs();
  try {
    const limited = createLoaderFetch(() => new Response('slow down', {status: 429, headers: {'Retry-After': '45'}}));
    const {list} = createAnimeRoutes({authorize: authorizer('active').authorize, fetch: () => limited.fetch});
    assert.equal((await list(signedIn('/anime'))).status, 503);
    const cooling = await list(signedIn('/anime?category=raw'));
    assert.equal(cooling.status, 503);
    assert.equal(cooling.headers.get('retry-after'), '45');
    assert.equal(limited.urls.length, 1);
    for (const mode of ['outage', 'keys'] as const) {
      const failing = createAnimeRoutes({authorize: authorizer(mode).authorize, fetch: () => createLoaderFetch().fetch});
      assert.equal((await failing.list(signedIn('/anime'))).status, 503, mode);
    }
    assert.equal((await routes('active').access(signedIn('/anime/access'))).status, 200);
    const keys = {host: 'firebase', status: 200, ms: 0};
    const subscription = {host: 'revenuecat', status: 200, ms: 0};
    const failure = (code: string, upstream: unknown[]) => ({t: 'api', route: 'anime', status: 503, code, ms: 0, source: null, colo: null, upstream});
    assert.deepEqual(apiLines(logs).map((line) => ({...line, ms: 0})), [
      failure('upstream_rate_limited', [keys, subscription, {host: 'anime', status: 429, ms: 0}]),
      failure('upstream_rate_limited', [subscription]),
      failure('verification_unavailable', [keys, {host: 'revenuecat', status: 500, ms: 0}]),
      failure('verification_unavailable', [{host: 'firebase', status: 503, ms: 0}]),
      {t: 'api', route: 'anime-access', status: 200, ms: 0, source: 'upstream', colo: null, upstream: [keys, subscription]},
    ]);
  } finally {
    logs.restore();
  }
});

test('an anime request its caller closes logs 499 without a code, while the answer it would have sent stays 504', async () => {
  const logs = captureLogs();
  let fetching: () => void = () => undefined;
  const started = new Promise<void>((resolve) => {
    fetching = resolve;
  });
  const hanging = createLoaderFetch(() => {
    fetching();
    return new Promise<Response>(() => undefined);
  });
  const {list} = createAnimeRoutes({authorize: authorizer('active').authorize, fetch: () => hanging.fetch});
  const caller = new AbortController();
  try {
    const pending = list(new Request(`${ORIGIN}/api/v2/anime`, {headers: {Accept: 'application/json', Authorization: `Bearer ${token}`}, signal: caller.signal}));
    await started;
    caller.abort();
    const response = await pending;
    assert.equal(response.status, 504);
    assert.equal((await response.json()).error.code, 'upstream_timeout');
    assertPrivate(response, 'closed anime');
    const [line, ...rest] = apiLines(logs);
    assert.deepEqual(rest, []);
    assert.equal(line.route, 'anime');
    assert.equal(line.status, 499);
    assert.equal('code' in line, false);
    assert.deepEqual((line.upstream as unknown[]).slice(0, 2), [{host: 'firebase', status: 200, ms: 0}, {host: 'revenuecat', status: 200, ms: 0}]);
  } finally {
    logs.restore();
  }
});

test('with the default stable fetch, the v2 anime route and the v1 native subscriber route share one feed request', async () => {
  for (const [key, value] of Object.entries(ENV)) process.env[key] = value;
  const recorded = createLoaderFetch();
  let subscriptionLookups = 0;
  let bothAuthorized: () => void = () => undefined;
  const authorized = new Promise<void>((resolve) => {
    bothAuthorized = resolve;
  });
  const stub = stubFetch(async (request) => {
    const identity = identityResponse(request.url, 'active');
    if (identity !== null) {
      if (request.url.startsWith(SUBSCRIPTIONS) && ++subscriptionLookups === 2) setTimeout(bothAuthorized, 100);
      return identity;
    }
    await authorized;
    return recorded.fetch(request.url);
  });
  try {
    const v2 = await import(pathToFileURL(join(ROOT, 'app/api/v2/anime+api.ts')).href) as {GET: Handler};
    const v1 = await import(pathToFileURL(join(ROOT, 'app/api/native-subscriber-catalog/[operation]+api.ts')).href) as {GET: Handler};
    const [modern, native] = await Promise.all([
      v2.GET(signedIn('/anime?category=music-video'), {}),
      v1.GET(new Request(`${ORIGIN}/api/native-subscriber-catalog/anime?category=music-video&v=2`, {headers: {Authorization: `Bearer ${token}`}}), {operation: 'anime'}),
    ]);
    assert.equal(modern.status, 200);
    assert.equal(native.status, 200);
    assertPrivate(modern, 'v2 anime');
    const modernBody = await modern.json();
    const nativeBody = await native.json();
    assert.equal(modernBody.releases.length, nativeBody.metadata.releases.length);
    assert.ok(modernBody.releases.length > 0);
    assert.deepEqual(stub.urls.filter((url) => url.startsWith('https://nyaa.si/')), ['https://nyaa.si/?page=rss&c=1_1']);
    assert.equal(subscriptionLookups, 2);
  } finally {
    stub.restore();
    for (const key of Object.keys(ENV)) Reflect.deleteProperty(process.env, key);
  }
});

test('the access check fetches the signing keys once for the isolate, and the list route and the v1 native route reuse them', async () => {
  for (const [key, value] of Object.entries(ENV)) process.env[key] = value;
  const logs = captureLogs();
  const feed = createLoaderFetch();
  const stub = stubFetch(async (request) => identityResponse(request.url, 'active') ?? new Response('unexpected', {status: 500}));
  try {
    const access = createAnimeAccessRoute();
    const {list} = createAnimeRoutes({fetch: () => feed.fetch});
    const native = await import(pathToFileURL(join(ROOT, 'app/api/native-subscriber-catalog/[operation]+api.ts')).href) as {GET: Handler};
    assert.equal((await access(signedIn('/anime/access'))).status, 200);
    assert.equal((await list(signedIn('/anime?category=english'))).status, 200);
    const nativeAccess = await native.GET(new Request(`${ORIGIN}/api/native-subscriber-catalog/access?v=2`, {headers: {Authorization: `Bearer ${token}`}}), {operation: 'access'});
    assert.equal(nativeAccess.status, 200);
    assert.deepEqual(stub.urls.filter((url) => url === GOOGLE_KEYS), [GOOGLE_KEYS]);
    assert.equal(stub.urls.filter((url) => url.startsWith(SUBSCRIPTIONS)).length, 3);
    assert.deepEqual(apiLines(logs).map((line) => [line.route, (line.upstream as {host: string}[]).map(({host}) => host)]), [
      ['anime-access', ['firebase', 'revenuecat']],
      ['anime', ['revenuecat', 'anime']],
    ]);
    Date.now = () => NOW + 60_000;
    assert.equal((await list(signedIn('/anime?category=english'))).status, 200);
    assert.equal(stub.urls.filter((url) => url === GOOGLE_KEYS).length, 2);
  } finally {
    logs.restore();
    stub.restore();
    for (const key of Object.keys(ENV)) Reflect.deleteProperty(process.env, key);
  }
});

test('a Nyaa rate limit holds the v2 anime route back for the whole Retry-After and says how long is left, while the v1 native route answers exactly as before', async () => {
  let limited = true;
  const feed = createLoaderFetch(() => limited ? new Response('slow down', {status: 429, headers: {'Retry-After': '3600'}}) : null);
  const {authorize} = authorizer('active');
  const {list} = createAnimeRoutes({authorize, fetch: () => feed.fetch});
  const native = createCatalogHandler((signal) => createCatalogRepositories(undefined, {signal, fetch: feed.fetch}),
    {subscriber: {authorize}, nativeMetadataOnly: true});
  const at = (seconds: number) => {
    Date.now = () => NOW + seconds * 1000;
  };
  const modern = async (path: string) => {
    const response = await list(signedIn(path));
    assertPrivate(response, path);
    return [response.status, response.headers.get('retry-after'), await response.json()];
  };
  const legacy = async () => {
    const response = await native(new Request(`${ORIGIN}/api/native-subscriber-catalog/anime?category=raw&v=2`, {headers: {Authorization: `Bearer ${token}`}}), 'anime');
    return {status: response.status, headers: [...response.headers], body: await response.text()};
  };
  const cooling = (retryAfter: string) => ({
    status: 429,
    headers: [
      ['access-control-allow-origin', '*'], ['allow', 'GET, OPTIONS'], ['cache-control', 'private, no-store'], ['cdn-cache-control', 'no-store'],
      ['content-type', 'application/json; charset=utf-8'], ['retry-after', retryAfter], ['vary', 'Authorization'],
      ['x-catalog-error-code', 'anime_rate_limited'], ['x-catalog-upstream-status', '429'], ['x-content-type-options', 'nosniff'],
    ],
    body: '{"error":"Anime uploads are temporarily unavailable. Please try again later."}',
  });
  const rateLimited = (seconds: number) => [503, String(seconds), {error: {code: 'upstream_rate_limited', message: 'The catalog is rate limited.', retryAfterSeconds: seconds}}];
  assert.deepEqual(await modern('/anime'), rateLimited(3600));
  at(10);
  assert.deepEqual(await modern('/anime?category=english'), rateLimited(3590));
  assert.deepEqual(await legacy(), cooling('3590'));
  at(3599.5);
  assert.deepEqual(await modern('/anime?category=english'), rateLimited(1));
  assert.deepEqual(await legacy(), cooling('1'));
  assert.equal(feed.urls.length, 1);
  at(3600);
  limited = false;
  const [status, , body] = await modern('/anime?category=english');
  assert.equal(status, 200);
  assert.ok((body as {releases: unknown[]}).releases.length > 0);
  assert.equal((await legacy()).status, 200);
  assert.deepEqual(feed.urls, ['https://nyaa.si/?page=rss&c=1_0', 'https://nyaa.si/?page=rss&c=1_2', 'https://nyaa.si/?page=rss&c=1_4']);
});
