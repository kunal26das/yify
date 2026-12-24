import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

export const CPU_LIMIT_BODY = /CPU time limit/i;
export const DEFAULT_ROUNDS = 6;
export const DEFAULT_PACE_MS = 650;
export const MAX_PACE_MS = 60_000;
export const RATE_LIMITED = 429;
export const DEFAULT_RETRY_AFTER_MS = 20_000;
export const MAX_RETRY_AFTER_MS = 30_000;
export const SEARCH_WORDS = ['matrix', 'alien', 'love', 'night', 'war', 'dark', 'star', 'dead', 'girl', 'king', 'house', 'blue', 'man', 'city'];
export const PROVIDER_REGIONS = ['US', 'IN'];
export const PAGE_KINDS = ['home', 'search', 'shows', 'anime', 'library', 'you', 'plus', 'settings', 'movie', 'show', 'season', 'legacy link', 'legacy redirect', 'not found'];
export const API_ROUTES = ['home', 'discover', 'search', 'shows', 'title movie', 'releases', 'title tv', 'season', 'regions', 'providers', 'geo', 'health', 'v1 movies', 'v1 movie'];
const REQUEST_TIMEOUT_MS = 60_000;
const CATALOG_ATTEMPTS = 3;

export type ProbeKind = 'page' | 'api';
export type ProbeStatus = number | 'network error';
export type Verdict = 'ok' | 'cpu-limit' | 'server' | 'unexpected' | 'network' | 'rate-limited';

export interface ProbeRequest {
  kind: ProbeKind;
  name: string;
  path: string;
  accept: string;
  expect: number[];
}

export interface CatalogMovie {
  id: number;
  slug: string;
}

export interface CatalogShow {
  id: number;
}

export interface Catalog {
  movies: CatalogMovie[];
  shows: CatalogShow[];
}

interface CatalogEntry {
  id?: unknown;
  slug?: unknown;
}

export interface Sample {
  kind: ProbeKind;
  name: string;
  status: ProbeStatus;
  verdict: Verdict;
  retried429?: boolean;
  edgeHit: boolean;
  ms: number;
}

export interface ProbeSample extends Sample {
  path: string;
}

interface Row {
  kind: ProbeKind;
  name: string;
  ok: number;
  cpuLimit: number;
  server: number;
  unexpected: number;
  network: number;
  rateLimited: number;
  retried429: number;
  edgeHits: number;
  statuses: ProbeStatus[];
  ms: number[];
}

export interface SummaryRow extends Omit<Row, 'statuses' | 'ms'> {
  worker: number;
  medianMs: number | null;
  failedStatuses: string;
}

export interface Summary {
  table: SummaryRow[];
  total: number;
  measured: number;
  cpuLimit: number;
  rateLimited: number;
  retried429: number;
  failures: string[];
  notes: string[];
}

export interface HostedRequestInit {
  redirect?: RequestRedirect;
  headers: {accept: string};
  signal: AbortSignal;
}

export type HostedFetch = (url: URL, init: HostedRequestInit) => Promise<Response>;

export interface CheckOptions {
  rounds?: number;
  paceMs?: number;
  fetch?: HostedFetch;
  sleep?: (ms: number) => Promise<unknown>;
  now?: () => number;
  wallClock?: () => number;
  nonce?: () => string;
}

export interface HostedCpuResult extends Summary {
  origin: string;
  rounds: number;
  paceMs: number;
  samples: ProbeSample[];
}

type SendInit = Omit<HostedRequestInit, 'signal'>;

interface Answer {
  status: ProbeStatus;
  headers: Headers;
  body: string;
  ms: number;
}

interface SentAnswer extends Answer {
  retried429: boolean;
}

type Send = (path: string, init: SendInit) => Promise<SentAnswer>;

export function isCpuLimit(status: number | string, body?: string | null): boolean {
  return typeof status === 'number' && status >= 500 && CPU_LIMIT_BODY.test(body ?? '');
}

export function classify(request: Pick<ProbeRequest, 'expect'>, status: ProbeStatus, body: string): Verdict {
  if (typeof status !== 'number') return 'network';
  if (status === RATE_LIMITED) return 'rate-limited';
  if (isCpuLimit(status, body)) return 'cpu-limit';
  if (request.expect.includes(status)) return 'ok';
  return status >= 500 ? 'server' : 'unexpected';
}

export function retryAfterMs(value: string | null | undefined, nowMs: number, paceMs = DEFAULT_PACE_MS): number {
  const text = (value ?? '').trim();
  let waitMs = DEFAULT_RETRY_AFTER_MS;
  if (/^\d+$/.test(text)) waitMs = Number(text) * 1000;
  else if (/[a-z]/i.test(text) && Number.isFinite(Date.parse(text))) waitMs = Date.parse(text) - nowMs;
  return Math.min(MAX_RETRY_AFTER_MS, Math.max(paceMs, waitMs));
}

export function isEdgeHit(headers: {get?: (name: string) => string | null} | null | undefined): boolean {
  return /;\s*hit\b/i.test(headers?.get?.('cache-status') ?? '');
}

function withProbe(path: string, nonce: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}probe=${nonce}`;
}

export function probeRequests({movies, shows}: Catalog, round: number, nonce: string): ProbeRequest[] {
  const movie = movies[round % movies.length];
  const show = shows[round % shows.length];
  const word = SEARCH_WORDS[round % SEARCH_WORDS.length];
  const page = (name: string, path: string, expect = [200]): ProbeRequest => ({kind: 'page', name, path: withProbe(path, nonce), accept: 'text/html', expect});
  const api = (name: string, path: string, expect = [200]): ProbeRequest => ({kind: 'api', name, path, accept: 'application/json', expect});
  return [
    page('home', '/'),
    page('search', `/search?q=${word}`),
    page('shows', '/shows'),
    page('anime', '/anime'),
    page('library', '/library'),
    page('you', '/you'),
    page('plus', '/plus'),
    page('settings', '/settings'),
    page('movie', `/title/movie/${movie.id}-${movie.slug}`),
    page('show', `/title/tv/${show.id}`),
    page('season', `/title/tv/${show.id}/season/1`),
    page('legacy link', '/movie/abc'),
    {kind: 'page', name: 'legacy redirect', path: `/movie/${movie.id}`, accept: 'text/html', expect: [301]},
    {kind: 'page', name: 'not found', path: `/no-such-page-${nonce}`, accept: 'text/html', expect: [404]},
    api('home', '/api/v2/home'),
    api('discover', `/api/v2/discover?page=${round + 2}`),
    api('search', `/api/v2/search?q=${word}`),
    api('shows', `/api/v2/shows?page=${round + 2}`),
    api('title movie', `/api/v2/title/movie/${movie.id}`, [200, 404]),
    api('releases', `/api/v2/title/movie/${movie.id}/releases`, [200, 404]),
    api('title tv', `/api/v2/title/tv/${show.id}`, [200, 404]),
    api('season', `/api/v2/title/tv/${show.id}/season/1`, [200, 404]),
    api('regions', '/api/v2/regions'),
    api('providers', `/api/v2/providers?region=${PROVIDER_REGIONS[round % PROVIDER_REGIONS.length]}`),
    api('geo', '/api/v2/geo'),
    api('health', '/api/v2/health'),
    api('v1 movies', `/api/catalog/movies?v=2&page=${round + 2}`),
    api('v1 movie', `/api/catalog/movie?id=${movie.id}&v=2`, [200, 404]),
  ];
}

export function hostedOrigin(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`--origin must be an absolute URL, received ${value}`);
  }
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw new Error('--origin must use https');
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('--origin must be a bare origin');
  return url;
}

function parseJson<Value>(text: string): Value | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function readCatalog(send: Send): Promise<Catalog> {
  async function results(path: string): Promise<CatalogEntry[]> {
    let status: ProbeStatus | undefined;
    for (let attempt = 1; attempt <= CATALOG_ATTEMPTS; attempt += 1) {
      const answer = await send(path, {headers: {accept: 'application/json'}});
      status = answer.status;
      const body = typeof status === 'number' && status >= 200 && status < 300 ? parseJson<{results?: unknown}>(answer.body) : null;
      if (Array.isArray(body?.results) && body.results.length > 0) return body.results;
    }
    throw new Error(`${path} did not answer a result list in ${CATALOG_ATTEMPTS} attempts (last answer: ${status}), so the probe has no real titles to vary`);
  }
  const movies = (await results('/api/v2/discover?page=1')).filter((movie): movie is CatalogMovie => Number.isInteger(movie.id) && typeof movie.slug === 'string' && movie.slug !== '');
  const shows = (await results('/api/v2/shows?page=1')).filter((show): show is CatalogShow => Number.isInteger(show.id));
  if (movies.length === 0 || shows.length === 0) throw new Error('the catalog lists carry no movie with an id and slug, or no show with an id');
  return {movies, shows};
}

function median(values: number[]): number | null {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted.length === 0 ? null : sorted[Math.floor(sorted.length / 2)];
}

export function summarize(samples: readonly Sample[]): Summary {
  const rows = new Map<string, Row>();
  for (const sample of samples) {
    const key = `${sample.kind} ${sample.name}`;
    const row = rows.get(key) ?? {kind: sample.kind, name: sample.name, ok: 0, cpuLimit: 0, server: 0, unexpected: 0, network: 0, rateLimited: 0, retried429: 0, edgeHits: 0, statuses: [], ms: []};
    if (sample.verdict === 'cpu-limit') row.cpuLimit += 1;
    else if (sample.verdict === 'rate-limited') row.rateLimited += 1;
    else row[sample.verdict] += 1;
    if (sample.retried429) row.retried429 += 1;
    if (sample.verdict !== 'ok') row.statuses.push(sample.status);
    if (sample.verdict !== 'rate-limited') {
      if (sample.edgeHit) row.edgeHits += 1;
      row.ms.push(sample.ms);
    }
    rows.set(key, row);
  }
  const table = [...rows.values()].map(({ms, statuses, ...row}) => ({...row, worker: ms.length - row.edgeHits, medianMs: median(ms), failedStatuses: statuses.join(' ')}));
  const total = samples.length;
  const rateLimited = samples.filter((sample) => sample.verdict === 'rate-limited').length;
  const retried429 = samples.filter((sample) => sample.retried429).length;
  const measured = total - rateLimited;
  const cpuLimit = samples.filter((sample) => sample.verdict === 'cpu-limit').length;
  const failures: string[] = [];
  if (cpuLimit > 0) failures.push(`${cpuLimit} of ${measured} responses hit the hosting platform's per-request CPU limit`);
  if (rateLimited > 0) failures.push(`${rateLimited} of ${total} requests stayed rate limited (HTTP 429) after one retry, so they measured nothing; rerun later or raise --pace-ms`);
  for (const row of table) {
    if (row.unexpected > 0) failures.push(`${row.kind} ${row.name}: ${row.unexpected} responses with an unexpected status (${row.failedStatuses}); the probe must send only requests the route accepts`);
    if (row.network > 0) failures.push(`${row.kind} ${row.name}: ${row.network} requests failed before a response, so they measured nothing`);
  }
  const covered = new Set(table.map((row) => `${row.kind} ${row.name}`));
  for (const name of PAGE_KINDS) if (!covered.has(`page ${name}`)) failures.push(`page ${name}: never requested`);
  for (const name of API_ROUTES) if (!covered.has(`api ${name}`)) failures.push(`api ${name}: never requested`);
  const notes = table.filter((row) => row.worker === 0 && row.edgeHits > 0).map((row) => `${row.kind} ${row.name}: every response came from the edge cache, so no worker run was measured`);
  for (const row of table) if (row.server > 0) notes.push(`${row.kind} ${row.name}: ${row.server} server errors that were not the CPU limit (${row.failedStatuses})`);
  return {table, total, measured, cpuLimit, rateLimited, retried429, failures, notes};
}

export async function checkHostedCpu(origin: string, {
  rounds = DEFAULT_ROUNDS, paceMs = DEFAULT_PACE_MS, fetch: fetchImpl = globalThis.fetch, sleep = delay, now = () => performance.now(), wallClock = () => Date.now(),
  nonce = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
}: CheckOptions = {}): Promise<HostedCpuResult> {
  const base = hostedOrigin(origin);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 50) throw new Error('--rounds must be a whole number from 1 to 50');
  if (!Number.isInteger(paceMs) || paceMs < 0 || paceMs > MAX_PACE_MS) throw new Error(`--pace-ms must be a whole number of milliseconds from 0 to ${MAX_PACE_MS}`);
  let waitMs = 0;
  async function attempt(path: string, init: SendInit): Promise<Answer> {
    if (waitMs > 0) await sleep(waitMs);
    waitMs = paceMs;
    const started = now();
    try {
      const response = await fetchImpl(new URL(path, base), {...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
      const body = await response.text();
      return {status: response.status, headers: response.headers, body, ms: Math.round(now() - started)};
    } catch {
      return {status: 'network error', headers: new Headers(), body: '', ms: Math.round(now() - started)};
    }
  }
  async function send(path: string, init: SendInit): Promise<SentAnswer> {
    const first = await attempt(path, init);
    if (first.status !== RATE_LIMITED) return {...first, retried429: false};
    waitMs = retryAfterMs(first.headers.get('retry-after'), wallClock(), paceMs);
    return {...await attempt(path, init), retried429: true};
  }
  const catalog = await readCatalog(send);
  const samples: ProbeSample[] = [];
  for (let round = 0; round < rounds; round += 1) {
    for (const request of probeRequests(catalog, round, `${nonce()}${round}`)) {
      const answer = await send(request.path, {redirect: 'manual', headers: {accept: request.accept}});
      const verdict = classify(request, answer.status, answer.body);
      samples.push({
        kind: request.kind, name: request.name, path: request.path, status: answer.status, verdict, retried429: answer.retried429,
        edgeHit: isEdgeHit(answer.headers), ms: answer.ms,
      });
    }
  }
  return {origin: base.origin, rounds, paceMs, samples, ...summarize(samples)};
}

export function parseHostedArguments(argv: readonly string[]): {origin: string; rounds: number; paceMs: number} | null {
  let origin: string | null = null;
  let rounds = DEFAULT_ROUNDS;
  let paceMs = DEFAULT_PACE_MS;
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index + 1];
    if (argv[index] === '--origin' && value !== undefined && !value.startsWith('--')) {
      origin = value;
      index += 1;
    } else if (argv[index] === '--rounds' && value !== undefined && /^\d+$/.test(value)) {
      rounds = Number(value);
      index += 1;
    } else if (argv[index] === '--pace-ms' && value !== undefined && /^\d+$/.test(value)) {
      paceMs = Number(value);
      index += 1;
    } else {
      return null;
    }
  }
  return origin === null ? null : {origin, rounds, paceMs};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseHostedArguments(process.argv.slice(2));
  if (parsed === null) {
    console.error(`usage: node scripts/check-hosted-cpu.mts --origin <https-origin> [--rounds <1-50>] [--pace-ms <0-${MAX_PACE_MS}>]`);
    process.exit(2);
  }
  try {
    const {origin, rounds, paceMs, table, total, measured, cpuLimit, rateLimited, retried429, failures, notes} = await checkHostedCpu(parsed.origin, {rounds: parsed.rounds, paceMs: parsed.paceMs});
    console.table(table);
    for (const note of notes) console.log(`note: ${note}`);
    console.log(`CPU-limit failures: ${cpuLimit}/${measured} measured responses (${(measured === 0 ? 0 : (100 * cpuLimit) / measured).toFixed(1)}%) over ${rounds} rounds on ${origin}, ${paceMs} ms between requests`);
    console.log(`Rate limited (HTTP 429): ${retried429} of ${total} requests retried once after their Retry-After wait, ${rateLimited} stayed rate limited and measured nothing`);
    for (const failure of failures) console.error(`FAIL ${failure}`);
    if (failures.length > 0) process.exitCode = 1;
    else console.log('Hosted CPU check passed: no response hit the per-request CPU limit.');
  } catch (error) {
    console.error(`FAIL ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
