import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {LEGACY_OPERATIONS, MISSING_MOVIE_ID, operationUrl} from '../tests/contracts/v1/operations.ts';
import type {LegacyOperation} from '../tests/contracts/v1/operations.ts';
import {parseCatalogResponse} from '../tests/contracts/v1/webCatalogParsers.ts';

export type HeaderMap = Readonly<Record<string, string>>;

export type LegacyFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface PrivateRouteCheck {
  path: string;
  method?: string;
  request?: HeaderMap;
  status: number;
  vary?: string;
  headers: HeaderMap;
  body?: unknown;
}

export interface RetryEntry {
  status: number;
  body: string;
  waitMs: number;
}

export interface ContractResult {
  method: string;
  url: string;
  status: number;
  failures: string[];
  retries: RetryEntry[];
}

export interface RetrySchedule {
  delaysMs: readonly number[];
  budgetMs: number;
}

export interface ContractOptions {
  sleep?: (ms: number) => Promise<unknown>;
}

interface RetryPolicy {
  status: number;
  nextWait: (retry: number) => number;
  sleep: (ms: number) => Promise<unknown>;
}

interface CatalogBody {
  torrents?: unknown;
  downloadCount?: unknown;
  shows?: {length?: unknown} | null;
}

interface ContractResponse {
  status: number;
  headers: Headers;
  text: string;
  body: CatalogBody | null | undefined;
}

export const COLD_UPSTREAM_RETRY = Object.freeze({
  status: 502,
  endpoints: Object.freeze(['shows', 'episodes']),
  delaysMs: Object.freeze([2_000, 4_000, 8_000, 16_000, 30_000]),
  budgetMs: 60_000,
});
const REQUEST_TIMEOUT_MS = 20_000;
const EXCERPT_LENGTH = 120;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const VERSIONS = ['2', null];
const PUBLIC_CACHE = 'public, max-age=60, s-maxage=300';
const V1_HEADERS = Object.freeze({
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'allow': 'GET, OPTIONS',
  'x-content-type-options': 'nosniff',
});
const TORRENT_KEYS = new Set(['quality', 'type', 'videoCodec', 'bitDepth', 'audioChannels', 'seeds', 'peers', 'size', 'sizeBytes', 'uploadedAt']);
const SWARM_FIELDS = /"(?:torrents|downloadCount|seeds|peers|sizeBytes)":/;
const LINK_FIELDS = /"(?:url|hash|magnetUrl|magnet_url|torrentUrl|torrent_url)":|magnet:|urn:btih:/i;
const REFUSALS = [
  {path: 'anime?v=2', status: 403, body: {error: 'An active subscription is required'}},
  {path: 'access?v=2', status: 403, body: {error: 'An active subscription is required'}},
  {path: 'movies?v=1', status: 400, body: {error: 'Invalid catalog request'}},
  {path: `movie?id=${MISSING_MOVIE_ID}&v=2`, status: 404, body: {error: 'This movie is no longer available in the catalog.'}},
];
export const PREFLIGHT_ORIGIN = 'https://kunal26das.github.io';
const PRIVATE_CACHE = 'private, no-store';
const CORS_METHODS = 'GET, OPTIONS';
const PRIVATE_V1_HEADERS = Object.freeze({...V1_HEADERS, 'cache-control': PRIVATE_CACHE});
const SIGN_IN = {error: 'Sign in to access subscriber catalog data'};
const PREFLIGHT = (requestHeaders?: string): HeaderMap => ({'Access-Control-Request-Method': 'GET', ...(requestHeaders ? {'Access-Control-Request-Headers': requestHeaders} : {})});
const ALLOWED_PREFLIGHT = (allowHeaders: string, cache: string): HeaderMap => ({
  'access-control-allow-origin': '*', 'access-control-allow-methods': CORS_METHODS, 'access-control-allow-headers': allowHeaders,
  'access-control-max-age': '600', 'allow': CORS_METHODS, 'cache-control': cache,
});
export const PRIVATE_ROUTE_CHECKS: readonly PrivateRouteCheck[] = Object.freeze([
  {path: '/api/subscriber-catalog/movies?limit=4&v=2', status: 401, headers: PRIVATE_V1_HEADERS, vary: 'Authorization', body: SIGN_IN},
  {path: '/api/native-subscriber-catalog/access?v=2', status: 401, headers: PRIVATE_V1_HEADERS, vary: 'Authorization', body: SIGN_IN},
  {path: '/api/native-subscriber-catalog/movies?v=2', status: 400, headers: PRIVATE_V1_HEADERS, vary: 'Authorization', body: {error: 'Invalid catalog request'}},
  {path: '/api/availability-alerts/status', status: 200, vary: 'Authorization', body: {enabled: false, titleLimit: 20},
    headers: {'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': PRIVATE_CACHE, 'x-content-type-options': 'nosniff'}},
  {path: '/api/catalog/movies?v=2', method: 'OPTIONS', request: PREFLIGHT('accept, content-type'), status: 204,
    headers: ALLOWED_PREFLIGHT('Accept, Content-Type', 'no-store')},
  {path: '/api/catalog/movies?v=2', method: 'OPTIONS', request: PREFLIGHT('accept, authorization'), status: 400,
    headers: {...V1_HEADERS, 'cache-control': 'no-store'}, body: {error: 'Headers are not allowed'}},
  {path: '/api/subscriber-catalog/movies?v=2', method: 'OPTIONS', request: PREFLIGHT('Authorization, Accept'), status: 204, vary: 'Authorization',
    headers: ALLOWED_PREFLIGHT('Accept, Content-Type, Authorization', PRIVATE_CACHE)},
  {path: '/api/native-subscriber-catalog/anime?v=2', method: 'OPTIONS', request: PREFLIGHT('authorization'), status: 204, vary: 'Authorization',
    headers: ALLOWED_PREFLIGHT('Accept, Content-Type, Authorization', PRIVATE_CACHE)},
  {path: '/api/availability-alerts/status', method: 'OPTIONS', request: PREFLIGHT(), status: 204, vary: 'Authorization', headers: {
    'access-control-allow-origin': '*', 'access-control-allow-methods': CORS_METHODS, 'access-control-allow-headers': 'Authorization, Accept', 'cache-control': PRIVATE_CACHE,
  }},
]);

export function parseOrigin(argv: readonly string[]): string {
  const index = argv.indexOf('--origin');
  const value = index === -1 ? undefined : argv[index + 1];
  if (value === undefined) throw new Error('Usage: node scripts/check-legacy-contract.mts --origin <https origin>');
  const url = new URL(value);
  const local = url.protocol === 'http:' && LOOPBACK.has(url.hostname);
  if ((url.protocol !== 'https:' && !local) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`--origin must be an https origin or a loopback http origin, got ${value}`);
  }
  return url.origin;
}

async function request(url: string, fetchImpl: LegacyFetch, method = 'GET', extraHeaders: HeaderMap = {}): Promise<ContractResponse> {
  const headers = method === 'OPTIONS' ? {'Origin': PREFLIGHT_ORIGIN, ...extraHeaders} : {'Accept': 'application/json', ...extraHeaders};
  const response = await fetchImpl(url, {method, headers, redirect: 'manual', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
  const text = await response.text();
  let body: CatalogBody | null | undefined;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  return {status: response.status, headers: response.headers, text, body};
}

function headerFailures(headers: Headers, expected: HeaderMap): string[] {
  const failures: string[] = [];
  for (const [name, value] of Object.entries(expected)) {
    const actual = headers.get(name);
    if (actual !== value) failures.push(`expected ${name}: ${value}, got ${actual ?? 'none'}`);
  }
  return failures;
}

function successCache(operation: LegacyOperation): string {
  return operation.endpoint === 'movies' && operation.query.query ? 'no-store' : PUBLIC_CACHE;
}

function movieFailures(body: CatalogBody | null | undefined): string[] {
  if (!Array.isArray(body?.torrents) || body.torrents.length === 0) return ['v=2 movie details must carry their torrents'];
  const failures = [];
  for (const torrent of body.torrents) {
    const extra = Object.keys(torrent ?? {}).filter((key) => !TORRENT_KEYS.has(key));
    if (extra.length > 0) failures.push(`a torrent carries fields outside the v1 projection: ${extra.join(', ')}`);
  }
  if (Object.hasOwn(body, 'downloadCount') && typeof body.downloadCount !== 'number') failures.push('downloadCount must be a number');
  return failures;
}

function episodeFailures(body: CatalogBody | null | undefined): string[] {
  const complete = Array.isArray(body) && body.every((episode) => ['seeds', 'peers', 'sizeBytes'].every((key) => typeof episode?.[key] === 'number'));
  return complete ? [] : ['v=2 episodes must carry numeric seeds, peers and sizeBytes'];
}

function listFailures(operation: LegacyOperation, body: CatalogBody | null | undefined): string[] {
  if (operation.endpoint === 'shows' && operation.query.imdbId === undefined && !((body?.shows?.length as number) > 0)) return ['expected a non-empty shows list'];
  if (operation.endpoint === 'episodes' && !(Array.isArray(body) && body.length > 0)) return ['expected a non-empty episodes list'];
  return [];
}

function bodyFailures(operation: LegacyOperation, version: string | null, response: ContractResponse): string[] {
  const failures: string[] = [];
  try {
    parseCatalogResponse(operation.endpoint, response.body);
  } catch (error) {
    failures.push(`the 1.x parser rejected the body: ${(error as Error).message}`);
  }
  failures.push(...listFailures(operation, response.body));
  if (LINK_FIELDS.test(response.text)) failures.push('the body carries a link or info-hash field');
  if (version === null) {
    if (SWARM_FIELDS.test(response.text)) failures.push('a body without v=2 must not carry torrent metadata');
    return failures;
  }
  if (operation.endpoint === 'movie') failures.push(...movieFailures(response.body));
  if (operation.endpoint === 'episodes') failures.push(...episodeFailures(response.body));
  return failures;
}

export function retryWaits({delaysMs, budgetMs}: RetrySchedule): (retry: number) => number {
  let remainingMs = budgetMs;
  return (retry: number) => {
    const waitMs = Math.min(delaysMs[retry] ?? 0, remainingMs);
    remainingMs -= waitMs;
    return waitMs;
  };
}

function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat === '') return '(empty body)';
  return flat.length > EXCERPT_LENGTH ? `${flat.slice(0, EXCERPT_LENGTH)}…` : flat;
}

async function check(url: string, fetchImpl: LegacyFetch, evaluate: (response: ContractResponse) => string[], method = 'GET', headers: HeaderMap = {}, retry: RetryPolicy | null = null): Promise<ContractResult> {
  let status = 0;
  let failures: string[];
  const retries: RetryEntry[] = [];
  try {
    let response = await request(url, fetchImpl, method, headers);
    while (retry !== null && response.status === retry.status) {
      const waitMs = retry.nextWait(retries.length);
      if (waitMs <= 0) break;
      retries.push({status: response.status, body: excerpt(response.text), waitMs});
      await retry.sleep(waitMs);
      response = await request(url, fetchImpl, method, headers);
    }
    status = response.status;
    failures = evaluate(response);
  } catch (error) {
    failures = [`request failed: ${(error as Error).message}`];
  }
  return {method, url, status, failures, retries};
}

export function retryLine(result: ContractResult): string {
  const waits = result.retries.map((entry) => entry.waitMs / 1000).join(' s, ');
  const last = result.status === 0 ? 'got no answer' : `answered ${result.status}`;
  return `RETRY ${result.url}: cold-cache ${result.retries[0].status} from an EZTV-backed route (${result.retries[0].body}); retried after ${waits} s, then ${last}`;
}

function privateRouteFailures(expected: PrivateRouteCheck, response: ContractResponse): string[] {
  const failures = headerFailures(response.headers, expected.headers);
  if (response.status !== expected.status) failures.unshift(`expected ${expected.status}, got ${response.status}`);
  if (expected.vary && !(response.headers.get('vary') ?? '').split(/,\s*/).some((token) => token.toLowerCase() === expected.vary!.toLowerCase())) {
    failures.push(`expected Vary to include ${expected.vary}, got ${response.headers.get('vary') ?? 'none'}`);
  }
  if (expected.body === undefined) {
    if (response.text !== '') failures.push('expected an empty preflight body');
  } else if (JSON.stringify(response.body) !== JSON.stringify(expected.body)) {
    failures.push(`expected ${JSON.stringify(expected.body)}`);
  }
  return failures;
}

export async function checkLegacyContract(origin: string, fetchImpl: LegacyFetch = fetch, operations: readonly LegacyOperation[] = LEGACY_OPERATIONS, {sleep = delay}: ContractOptions = {}): Promise<ContractResult[]> {
  const base = `${origin}/api/catalog`;
  const results: ContractResult[] = [];
  const coldUpstream: RetryPolicy = {status: COLD_UPSTREAM_RETRY.status, nextWait: retryWaits(COLD_UPSTREAM_RETRY), sleep};
  for (const operation of operations) {
    const retry = COLD_UPSTREAM_RETRY.endpoints.includes(operation.endpoint) ? coldUpstream : null;
    for (const version of VERSIONS) {
      results.push(await check(operationUrl(base, operation, version), fetchImpl, (response) => {
        if (response.status !== 200) return [`expected 200, got ${response.status}`];
        return [
          ...headerFailures(response.headers, {...V1_HEADERS, 'cache-control': successCache(operation)}),
          ...bodyFailures(operation, version, response),
        ];
      }, 'GET', {}, retry));
    }
  }
  for (const refusal of REFUSALS) {
    results.push(await check(`${base}/${refusal.path}`, fetchImpl, (response) => {
      const failures = headerFailures(response.headers, {...V1_HEADERS, 'cache-control': 'no-store'});
      if (response.status !== refusal.status) failures.unshift(`expected ${refusal.status}, got ${response.status}`);
      if (JSON.stringify(response.body) !== JSON.stringify(refusal.body)) failures.push(`expected ${JSON.stringify(refusal.body)}`);
      return failures;
    }));
  }
  for (const expected of PRIVATE_ROUTE_CHECKS) {
    results.push(await check(`${origin}${expected.path}`, fetchImpl, (response) => privateRouteFailures(expected, response), expected.method, expected.request));
  }
  return results;
}

async function main(): Promise<void> {
  const origin = parseOrigin(process.argv.slice(2));
  const results = await checkLegacyContract(origin);
  const failed = results.filter((result) => result.failures.length > 0);
  for (const result of results.filter((entry) => entry.retries.length > 0)) console.log(retryLine(result));
  for (const result of failed) {
    for (const failure of result.failures) console.error(`FAIL ${result.method === 'GET' ? '' : `${result.method} `}${result.url} (${result.status}): ${failure}`);
  }
  console.log(`${results.length - failed.length}/${results.length} v1 catalog contract checks passed on ${origin}`);
  if (failed.length > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error: unknown) => {
    console.error((error as Error).message);
    process.exitCode = 1;
  });
}
