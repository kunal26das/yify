import {exportJWK, generateKeyPair, SignJWT} from 'jose';
import type {CryptoKey, JWK} from 'jose';
import type {CatalogRecording} from '@/server/sources/fixtures/fixtureFetch';

export type RouteName = 'catalog' | 'subscriber' | 'native' | 'status';
export type AuthName = 'subscriber' | 'stranger' | 'unknownKey';
export type RevenueCatMode = 'active' | 'none' | 'missing' | 'outage';

export interface UpstreamOverride {
  status?: number;
  headers?: Record<string, string>;
  text?: string;
  json?: unknown;
  recording?: string;
  reject?: 'timeout';
}

export interface GoldenCase {
  name: string;
  route: RouteName;
  path: string;
  method?: string;
  auth?: AuthName;
  headers?: Record<string, string>;
  env?: Record<string, string>;
  revenueCat?: RevenueCatMode;
  upstream?: Record<string, UpstreamOverride>;
  before?: number;
  offsetMs?: number;
  aborted?: boolean;
}

export interface Identity {
  publicJwk: JWK;
  tokens: Record<AuthName, string>;
}

export interface Clock {
  set: (value: number) => void;
  get: () => number;
  restore: () => void;
}

export interface UpstreamOptions {
  recordings: {responses: readonly CatalogRecording[]};
  identity: Pick<Identity, 'publicJwk'>;
  entitlementProjectId?: string;
}

export interface Upstream {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  misses: string[];
  calls: string[];
  subscribed: Set<string | undefined>;
  use(testCase: GoldenCase): void;
}

export interface SerializedResponse {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
}

export interface CaseResult {
  name: string;
  exported?: false;
  request?: {method: string; path: string};
  response?: SerializedResponse;
}

export type RouteHandler = (request: Request, params: Record<string, string>) => Response | Promise<Response>;

export type RouteModule = Readonly<Partial<Record<string, RouteHandler>>>;

export interface RunOptions {
  upstream: Pick<Upstream, 'use'>;
  clock: Clock;
  identity: {tokens: Partial<Record<AuthName, string>>};
  cases?: readonly GoldenCase[];
  environment?: Readonly<Record<string, string>>;
}

export const ORIGIN = 'https://yify.expo.app';
export const T0 = Date.UTC(2026, 11, 22, 12, 0, 0);
export const STEP_MS = 3_600_000;
export const PROJECT = 'demo-yify';
export const SUBSCRIBER_UID = 'golden-subscriber';
export const STRANGER_UID = 'golden-stranger';
export const REVENUECAT_KEY = 'sk_goldentestcredential0000000';
export const PRODUCT = 'prodgoldenmonthly';
export const KEY_ID = 'golden-key';
export const GOOGLE_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
export const REVENUECAT_CUSTOMERS = 'https://api.revenuecat.com/v2/projects/8b6ff243/customers/';
export const ENTITLEMENT_PROJECT_IDS = {documented: 'proj8b6ff243', legacy: '8b6ff243'};

const DAY_MS = 86_400_000;

export const ENV_KEYS = [
  'YIFY_API_FIXTURES', 'YIFY_CATALOG_YTS_BASE_URL', 'YIFY_CATALOG_EZTV_BASE_URL',
  'YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID', 'YIFY_SUBSCRIBER_OWNER_UID', 'YIFY_SUBSCRIBER_REVENUECAT_API_KEY',
  'YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS', 'AVAILABILITY_ALERTS_PILOT_ENABLED', 'TMDB_COMMERCIAL_LICENSE_CONFIRMED',
  'AVAILABILITY_ALERTS_PILOT_UIDS',
];

const SUBSCRIBER_ENV = {
  YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID: PROJECT,
  YIFY_SUBSCRIBER_REVENUECAT_API_KEY: REVENUECAT_KEY,
  YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS: PRODUCT,
};

const PILOT_ENV = {
  ...SUBSCRIBER_ENV,
  AVAILABILITY_ALERTS_PILOT_ENABLED: 'true',
  TMDB_COMMERCIAL_LICENSE_CONFIRMED: 'true',
  AVAILABILITY_ALERTS_PILOT_UIDS: `${SUBSCRIBER_UID},golden-pilot`,
};

export const ROUTES: Readonly<Record<RouteName, {prefix: string; file: string}>> = {
  catalog: {prefix: '/api/catalog/', file: 'app/api/catalog/[operation]+api.ts'},
  subscriber: {prefix: '/api/subscriber-catalog/', file: 'app/api/subscriber-catalog/[operation]+api.ts'},
  native: {prefix: '/api/native-subscriber-catalog/', file: 'app/api/native-subscriber-catalog/[operation]+api.ts'},
  status: {prefix: '/api/availability-alerts/', file: 'app/api/availability-alerts/status+api.ts'},
};

const OPERATIONS = {
  movies: 'limit=4',
  movie: 'id=38698',
  suggestions: 'id=38698',
  'parental-guides': 'id=38698',
  shows: 'limit=10',
  episodes: 'imdbId=tt9100001',
  anime: '',
  access: '',
};

function withVersion(query: string, version: string | null): string {
  const params = new URLSearchParams(query);
  if (version !== null) params.set('v', version);
  const search = params.toString();
  return search ? `?${search}` : '';
}

function matrix(): GoldenCase[] {
  const cases: GoldenCase[] = [];
  for (const route of ['catalog', 'subscriber', 'native'] as const) {
    for (const [operation, query] of Object.entries(OPERATIONS)) {
      for (const version of [null, '1', '2']) {
        cases.push({
          name: `${route} ${operation} v=${version ?? 'absent'}`,
          route,
          path: `${ROUTES[route].prefix}${operation}${withVersion(query, version)}`,
          auth: route === 'catalog' ? undefined : 'subscriber',
        });
      }
    }
  }
  return cases;
}

const LONG_QUERY = 'a'.repeat(2050);
const YTS = 'https://movies-api.accel.li/api/v2';
const EZTV = 'https://eztvx.to/api/get-torrents';
const MALFORMED_FEED = '<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><item><title>Broken</title></item></channel></rss>';

function variants(): GoldenCase[] {
  const both = (name: string, path: string, extra: Partial<GoldenCase> = {}): GoldenCase[] => [
    {name: `catalog ${name}`, route: 'catalog', path: `/api/catalog/${path}`, ...extra},
    {name: `subscriber ${name}`, route: 'subscriber', path: `/api/subscriber-catalog/${path}`, auth: 'subscriber', ...extra},
  ];
  const anime = (name: string, path: string, extra: Partial<GoldenCase> = {}): GoldenCase[] => [
    {name: `subscriber ${name}`, route: 'subscriber', path: `/api/subscriber-catalog/${path}`, auth: 'subscriber', ...extra},
    {name: `native ${name}`, route: 'native', path: `/api/native-subscriber-catalog/${path}`, auth: 'subscriber', ...extra},
  ];
  return [
    ...both('movies with a query', 'movies?limit=4&query=matrix&v=2'),
    ...both('movies with a query, v absent', 'movies?limit=4&query=matrix'),
    ...both('movies with every filter', 'movies?page=2&limit=4&quality=1080p&minimum_rating=7&genre=action&sort_by=seeds&order_by=asc&v=2'),
    ...both('movies past the last page', 'movies?page=10000&limit=50&v=2'),
    ...both('movies with no results', 'movies?limit=4&query=zxqvbnmlkjhg&v=2'),
    ...both('missing movie', 'movie?id=999999&v=2'),
    ...both('missing movie, v absent', 'movie?id=999999'),
    ...both('suggestions for a missing movie', 'suggestions?id=999999&v=2'),
    ...both('parental guides for a missing movie', 'parental-guides?id=999999&v=2'),
    ...both('shows page 2', 'shows?page=2&limit=10&v=2'),
    ...both('shows by IMDb id', 'shows?imdbId=9100001&v=2'),
    ...both('episodes for an unknown show', 'episodes?imdbId=9999999&v=2'),
    ...anime('anime english', 'anime?category=english&v=2'),
    ...anime('anime non-english', 'anime?category=non-english&v=2'),
    ...anime('anime raw', 'anime?category=raw&v=2'),
    ...anime('anime music-video', 'anime?category=music-video&v=2'),
    ...anime('anime query', 'anime?query=moonlight&v=2'),
    ...anime('anime empty feed', 'anime?query=zxqvbnmlkjhg&v=2'),
  ];
}

function failures(): GoldenCase[] {
  return [
    {name: 'catalog unknown parameter 400', route: 'catalog', path: '/api/catalog/movies?foo=1&v=2'},
    {name: 'catalog duplicate parameter 400', route: 'catalog', path: '/api/catalog/movies?page=1&page=2&v=2'},
    {name: 'catalog bad v 400', route: 'catalog', path: '/api/catalog/movies?v=3'},
    {name: 'catalog bad id 400', route: 'catalog', path: '/api/catalog/movie?id=0&v=2'},
    {name: 'catalog unknown operation 400', route: 'catalog', path: '/api/catalog/trending?v=2'},
    {name: 'catalog query over 2048 characters 400', route: 'catalog', path: `/api/catalog/movies?query=${LONG_QUERY}&v=2`},
    {name: 'subscriber query over 2048 characters 400', route: 'subscriber', path: `/api/subscriber-catalog/anime?query=${LONG_QUERY}`, auth: 'subscriber'},
    {name: 'native movies 400', route: 'native', path: '/api/native-subscriber-catalog/movies?v=2', auth: 'subscriber'},
    {name: 'subscriber without authorization 401', route: 'subscriber', path: '/api/subscriber-catalog/movies?limit=4&v=2'},
    {name: 'subscriber malformed bearer 401', route: 'subscriber', path: '/api/subscriber-catalog/movies?limit=4&v=2', headers: {Authorization: 'Bearer not-a-token'}},
    {name: 'native without authorization 401', route: 'native', path: '/api/native-subscriber-catalog/access?v=2'},
    {name: 'subscriber unknown signing key 401', route: 'subscriber', path: '/api/subscriber-catalog/access?v=2', auth: 'unknownKey'},
    {name: 'subscriber without a subscription 403', route: 'subscriber', path: '/api/subscriber-catalog/access?v=2', auth: 'subscriber', revenueCat: 'none'},
    {name: 'native unknown customer 403', route: 'native', path: '/api/native-subscriber-catalog/access?v=2', auth: 'subscriber', revenueCat: 'missing'},
    {name: 'subscriber owner without a purchase', route: 'subscriber', path: '/api/subscriber-catalog/access?v=2', auth: 'subscriber', revenueCat: 'missing', env: {YIFY_SUBSCRIBER_OWNER_UID: SUBSCRIBER_UID}},
    {name: 'catalog POST 405', route: 'catalog', method: 'POST', path: '/api/catalog/movies?v=2'},
    {name: 'catalog HEAD 405', route: 'catalog', method: 'HEAD', path: '/api/catalog/movies?v=2'},
    {name: 'catalog PUT 405', route: 'catalog', method: 'PUT', path: '/api/catalog/movies?v=2'},
    {name: 'subscriber POST 405', route: 'subscriber', method: 'POST', path: '/api/subscriber-catalog/movies?v=2', auth: 'subscriber'},
    {name: 'subscriber HEAD 405', route: 'subscriber', method: 'HEAD', path: '/api/subscriber-catalog/movies?v=2', auth: 'subscriber'},
    {name: 'native POST 405', route: 'native', method: 'POST', path: '/api/native-subscriber-catalog/access?v=2', auth: 'subscriber'},
    {name: 'native HEAD 405', route: 'native', method: 'HEAD', path: '/api/native-subscriber-catalog/access?v=2', auth: 'subscriber'},
    {name: 'catalog OPTIONS allowed headers', route: 'catalog', method: 'OPTIONS', path: '/api/catalog/movies?v=2', headers: {'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'accept, content-type'}},
    {name: 'catalog OPTIONS refused header', route: 'catalog', method: 'OPTIONS', path: '/api/catalog/movies?v=2', headers: {'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'accept, authorization'}},
    {name: 'catalog OPTIONS refused method', route: 'catalog', method: 'OPTIONS', path: '/api/catalog/movies?v=2', headers: {'Access-Control-Request-Method': 'POST'}},
    {name: 'catalog OPTIONS for anime', route: 'catalog', method: 'OPTIONS', path: '/api/catalog/anime?v=2'},
    {name: 'catalog OPTIONS with v=1', route: 'catalog', method: 'OPTIONS', path: '/api/catalog/movies?v=1'},
    {name: 'subscriber OPTIONS allowed headers', route: 'subscriber', method: 'OPTIONS', path: '/api/subscriber-catalog/movies?v=2', headers: {'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization, Accept'}},
    {name: 'subscriber OPTIONS refused header', route: 'subscriber', method: 'OPTIONS', path: '/api/subscriber-catalog/movies?v=2', headers: {'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-requested-with'}},
    {name: 'native OPTIONS allowed headers', route: 'native', method: 'OPTIONS', path: '/api/native-subscriber-catalog/anime?v=2', headers: {'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization'}},
    {name: 'catalog admission 429', route: 'catalog', path: '/api/catalog/movies?limit=4&v=2', before: 60},
    {name: 'catalog episodes admission 429', route: 'catalog', path: '/api/catalog/episodes?imdbId=9100001&v=2', before: 10},
    {name: 'subscriber Nyaa 429', route: 'subscriber', path: '/api/subscriber-catalog/anime?v=2', auth: 'subscriber',
      upstream: {'https://nyaa.si/?page=rss&c=1_0': {status: 429, headers: {'Retry-After': '120', 'Content-Type': 'text/html'}, text: 'Too Many Requests'}}},
    {name: 'native Nyaa cooldown 429', route: 'native', path: '/api/native-subscriber-catalog/anime?category=raw&v=2', auth: 'subscriber', offsetMs: 10_000},
    {name: 'subscriber Nyaa malformed feed 502', route: 'subscriber', path: '/api/subscriber-catalog/anime?category=english&v=2', auth: 'subscriber',
      upstream: {'https://nyaa.si/?page=rss&c=1_2': {status: 200, headers: {'Content-Type': 'application/rss+xml; charset=utf-8'}, text: MALFORMED_FEED}}},
    {name: 'native Nyaa outage 502', route: 'native', path: '/api/native-subscriber-catalog/anime?category=english&v=2', auth: 'subscriber',
      upstream: {'https://nyaa.si/?page=rss&c=1_2': {status: 503, headers: {'Content-Type': 'text/html'}, text: 'Service Unavailable'}}},
    {name: 'native Nyaa wrong content type 502', route: 'native', path: '/api/native-subscriber-catalog/anime?category=raw&v=2', auth: 'subscriber',
      upstream: {'https://nyaa.si/?page=rss&c=1_4': {status: 200, headers: {'Content-Type': 'text/html; charset=utf-8'}, text: '<html></html>'}}},
    {name: 'catalog upstream 500 502', route: 'catalog', path: '/api/catalog/movies?limit=4&v=2',
      upstream: {[`${YTS}/list_movies.json?page=1&limit=4`]: {status: 500, headers: {'Content-Type': 'text/html'}, text: 'Internal Server Error'}}},
    {name: 'catalog upstream error envelope 502', route: 'catalog', path: '/api/catalog/suggestions?id=38698&v=2',
      upstream: {[`${YTS}/movie_suggestions.json?movie_id=38698`]: {recording: `${YTS}/movie_suggestions.json`}}},
    {name: 'catalog upstream empty body 502', route: 'catalog', path: '/api/catalog/movie?id=38698&v=2',
      upstream: {[`${YTS}/movie_details.json?movie_id=38698&with_images=true&with_cast=true`]: {recording: `${YTS}/movie_details.json`}}},
    {name: 'catalog shows outage 502', route: 'catalog', path: '/api/catalog/shows?limit=10&v=2',
      upstream: {[`${EZTV}?page=1&limit=10`]: {status: 503, headers: {'Content-Type': 'text/html', 'Retry-After': '30'}, text: 'Service Unavailable'}}},
    {name: 'catalog shows timeout 502', route: 'catalog', path: '/api/catalog/shows?limit=10&v=2',
      upstream: {[`${EZTV}?page=1&limit=10`]: {reject: 'timeout'}}},
    {name: 'subscriber missing configuration 503', route: 'subscriber', path: '/api/subscriber-catalog/movies?limit=4&v=2', auth: 'subscriber',
      env: {YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID: ''}},
    {name: 'native RevenueCat outage 503', route: 'native', path: '/api/native-subscriber-catalog/access?v=2', auth: 'subscriber', revenueCat: 'outage'},
    {name: 'subscriber signing keys outage 503', route: 'subscriber', path: '/api/subscriber-catalog/access?v=2', auth: 'subscriber',
      upstream: {[GOOGLE_KEYS]: {status: 503, headers: {'Content-Type': 'application/json'}, text: '{}'}}},
    {name: 'catalog upstream timeout 504', route: 'catalog', path: '/api/catalog/movies?limit=4&v=2',
      upstream: {[`${YTS}/list_movies.json?page=1&limit=4`]: {reject: 'timeout'}}},
    {name: 'catalog aborted request 504', route: 'catalog', path: '/api/catalog/movie?id=38698&v=2', aborted: true},
    {name: 'subscriber aborted request 504', route: 'subscriber', path: '/api/subscriber-catalog/access?v=2', auth: 'subscriber', aborted: true},
  ];
}

function availability(): GoldenCase[] {
  const path = '/api/availability-alerts/status';
  return [
    {name: 'status disabled', route: 'status', path},
    {name: 'status OPTIONS', route: 'status', method: 'OPTIONS', path, headers: {'Access-Control-Request-Method': 'GET'}},
    {name: 'status POST 405', route: 'status', method: 'POST', path},
    {name: 'status HEAD', route: 'status', method: 'HEAD', path},
    {name: 'status PUT', route: 'status', method: 'PUT', path},
    {name: 'status enabled without authorization 401', route: 'status', path, env: PILOT_ENV},
    {name: 'status enabled without pilot accounts 503', route: 'status', path, auth: 'subscriber', env: {...PILOT_ENV, AVAILABILITY_ALERTS_PILOT_UIDS: ''}},
    {name: 'status enabled for a pilot subscriber', route: 'status', path, auth: 'subscriber', env: PILOT_ENV},
    {name: 'status enabled for a non-pilot account', route: 'status', path, auth: 'stranger', env: PILOT_ENV},
    {name: 'status enabled for an unknown customer 403', route: 'status', path, auth: 'subscriber', env: PILOT_ENV, revenueCat: 'missing'},
    {name: 'status enabled without a subscription 403', route: 'status', path, auth: 'subscriber', env: PILOT_ENV, revenueCat: 'none'},
    {name: 'status enabled with an unknown signing key 401', route: 'status', path, auth: 'unknownKey', env: PILOT_ENV},
    {name: 'status enabled without a license confirmation', route: 'status', path, auth: 'subscriber', env: {...PILOT_ENV, TMDB_COMMERCIAL_LICENSE_CONFIRMED: 'false'}},
  ];
}

export const CASES: readonly GoldenCase[] = [...matrix(), ...variants(), ...failures(), ...availability()];

export function caseEnvironment(testCase: GoldenCase): Record<string, string> {
  return {...SUBSCRIBER_ENV, ...testCase.env};
}

export function applyEnvironment(values: Readonly<Record<string, string>>): void {
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(values)) process.env[key] = value;
}

export async function createIdentity(): Promise<Identity> {
  const primary = await generateKeyPair('RS256');
  const rotated = await generateKeyPair('RS256');
  const publicJwk = {...await exportJWK(primary.publicKey), kid: KEY_ID, alg: 'RS256', use: 'sig'};
  const issuedAt = T0 / 1000;
  const sign = (sub: string, kid: string, privateKey: CryptoKey): Promise<string> => new SignJWT({
    sub, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`,
    iat: issuedAt - 60, auth_time: issuedAt - 120, exp: issuedAt + 30 * 86_400,
  }).setProtectedHeader({alg: 'RS256', kid}).sign(privateKey);
  return {
    publicJwk,
    tokens: {
      subscriber: await sign(SUBSCRIBER_UID, KEY_ID, primary.privateKey),
      stranger: await sign(STRANGER_UID, KEY_ID, primary.privateKey),
      unknownKey: await sign(SUBSCRIBER_UID, 'golden-rotated', rotated.privateKey),
    },
  };
}

export function installClock(start = T0): Clock {
  const original = Date.now;
  let current = start;
  Date.now = () => current;
  return {
    set: (value: number) => { current = value; },
    get: () => current,
    restore: () => { Date.now = original; },
  };
}

function subscription(uid: string, projectId: string) {
  return {
    object: 'subscription', id: 'sub-golden', customer_id: uid, original_customer_id: uid, product_id: PRODUCT,
    environment: 'production', store: 'play_store', gives_access: true, starts_at: T0 - 30 * DAY_MS,
    current_period_starts_at: T0 - DAY_MS, ends_at: T0 + 365 * DAY_MS, status: 'active', auto_renewal_status: 'will_renew',
    entitlements: {object: 'list', items: [{object: 'entitlement', state: 'active', id: 'entl2b0b9c6396', lookup_key: 'remove_ads', project_id: projectId}]},
  };
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

export function createUpstream({recordings, identity, entitlementProjectId = ENTITLEMENT_PROJECT_IDS.documented}: UpstreamOptions): Upstream {
  const byUrl = new Map<string, CatalogRecording>(recordings.responses.map((entry) => [entry.url, entry]));
  let scenario: Partial<GoldenCase> = {};
  const misses: string[] = [];
  const calls: string[] = [];
  const subscribed = new Set<string | undefined>();
  const fromRecording = (entry: CatalogRecording): Response => new Response(entry.text ?? JSON.stringify(entry.json), {status: entry.status, headers: {'Content-Type': entry.contentType}});
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = urlOf(input);
    calls.push(url);
    init?.signal?.throwIfAborted();
    const override = scenario.upstream?.[url];
    if (override !== undefined) {
      if (override.reject === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      if (override.recording !== undefined) return fromRecording(byUrl.get(override.recording)!);
      return new Response(override.text ?? JSON.stringify(override.json), {status: override.status, headers: override.headers});
    }
    if (url === GOOGLE_KEYS) return Response.json({keys: [identity.publicJwk]}, {headers: {'Cache-Control': 'public, max-age=0'}});
    if (url.startsWith(REVENUECAT_CUSTOMERS)) {
      const uid = decodeURIComponent(new URL(url).pathname.split('/')[5]);
      const mode = scenario.revenueCat ?? 'active';
      if (mode === 'missing') return Response.json({type: 'resource_missing'}, {status: 404});
      if (mode === 'outage') return Response.json({type: 'server_error'}, {status: 500});
      if (mode === 'active') subscribed.add(scenario.name);
      return Response.json({object: 'list', items: mode === 'active' ? [subscription(uid, entitlementProjectId)] : [], next_page: null});
    }
    const entry = byUrl.get(url);
    if (entry !== undefined) return fromRecording(entry);
    misses.push(url);
    throw new TypeError('fetch failed');
  };
  return {
    fetch,
    misses,
    calls,
    subscribed,
    use(testCase: GoldenCase) { scenario = testCase; },
  };
}

export function caseRequest(testCase: GoldenCase, identity: RunOptions['identity']): Request {
  const headers: Record<string, string> = {Accept: 'application/json', ...testCase.headers};
  if (testCase.auth !== undefined) headers.Authorization = `Bearer ${identity.tokens[testCase.auth]}`;
  const ip = `198.51.100.${(CASES.indexOf(testCase) % 250) + 1}`;
  headers['X-Real-IP'] = ip;
  const init: RequestInit = {method: testCase.method ?? 'GET', headers};
  if (testCase.aborted) {
    const controller = new AbortController();
    controller.abort();
    init.signal = controller.signal;
  }
  return new Request(`${ORIGIN}${testCase.path}`, init);
}

export function caseParams(testCase: GoldenCase): Record<string, string> {
  if (testCase.route === 'status') return {};
  const pathname = new URL(`${ORIGIN}${testCase.path}`).pathname;
  return {operation: decodeURIComponent(pathname.slice(ROUTES[testCase.route].prefix.length))};
}

export async function serialize(response: Response): Promise<SerializedResponse> {
  return {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers],
    body: Buffer.from(await response.arrayBuffer()).toString('utf8'),
  };
}

export async function runCases(modules: Readonly<Record<string, RouteModule>>, {upstream, clock, identity, cases = CASES, environment = {}}: RunOptions): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  let time = T0;
  for (const [index, testCase] of cases.entries()) {
    time = index === 0 ? T0 : time + (testCase.offsetMs ?? STEP_MS);
    clock.set(time);
    applyEnvironment({...caseEnvironment(testCase), ...environment});
    upstream.use(testCase);
    const module = modules[testCase.route];
    const method = testCase.method ?? 'GET';
    const handler = module[method];
    if (typeof handler !== 'function') {
      results.push({name: testCase.name, exported: false});
      continue;
    }
    for (let warmup = 0; warmup < (testCase.before ?? 0); warmup += 1) {
      await (await handler(caseRequest(testCase, identity), caseParams(testCase))).arrayBuffer();
    }
    const response = await handler(caseRequest(testCase, identity), caseParams(testCase));
    results.push({name: testCase.name, request: {method, path: testCase.path}, response: await serialize(response)});
  }
  applyEnvironment({});
  return results;
}

export function moduleExports(modules: Readonly<Record<string, RouteModule>>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(modules).map(([route, module]) => [route, Object.keys(module).sort()]));
}
