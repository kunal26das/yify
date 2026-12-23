import {pathToFileURL} from 'node:url';

export const CPU_LIMIT_BODY = /CPU time limit/i;
export const DEFAULT_ROUNDS = 6;
export const SEARCH_WORDS = ['matrix', 'alien', 'love', 'night', 'war', 'dark', 'star', 'dead', 'girl', 'king', 'house', 'blue', 'man', 'city'];
export const PROVIDER_REGIONS = ['US', 'IN'];
export const PAGE_KINDS = ['home', 'search', 'shows', 'anime', 'library', 'you', 'plus', 'settings', 'movie', 'show', 'season', 'legacy link', 'legacy redirect', 'not found'];
export const API_ROUTES = ['home', 'discover', 'search', 'shows', 'title movie', 'releases', 'title tv', 'season', 'regions', 'providers', 'geo', 'health', 'v1 movies', 'v1 movie'];
const REQUEST_TIMEOUT_MS = 60_000;
const CATALOG_ATTEMPTS = 3;

export function isCpuLimit(status, body) {
  return typeof status === 'number' && status >= 500 && CPU_LIMIT_BODY.test(body ?? '');
}

export function classify(request, status, body) {
  if (typeof status !== 'number') return 'network';
  if (isCpuLimit(status, body)) return 'cpu-limit';
  if (request.expect.includes(status)) return 'ok';
  return status >= 500 ? 'server' : 'unexpected';
}

export function isEdgeHit(headers) {
  return /;\s*hit\b/i.test(headers?.get?.('cache-status') ?? '');
}

function withProbe(path, nonce) {
  return `${path}${path.includes('?') ? '&' : '?'}probe=${nonce}`;
}

export function probeRequests({movies, shows}, round, nonce) {
  const movie = movies[round % movies.length];
  const show = shows[round % shows.length];
  const word = SEARCH_WORDS[round % SEARCH_WORDS.length];
  const page = (name, path, expect = [200]) => ({kind: 'page', name, path: withProbe(path, nonce), accept: 'text/html', expect});
  const api = (name, path, expect = [200]) => ({kind: 'api', name, path, accept: 'application/json', expect});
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

export function hostedOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`--origin must be an absolute URL, received ${value}`);
  }
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw new Error('--origin must use https');
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('--origin must be a bare origin');
  return url;
}

async function readCatalog(origin, fetchImpl) {
  async function results(path) {
    for (let attempt = 1; attempt <= CATALOG_ATTEMPTS; attempt += 1) {
      try {
        const response = await fetchImpl(new URL(path, origin), {headers: {accept: 'application/json'}, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
        if (response.ok) {
          const body = await response.json();
          if (Array.isArray(body?.results) && body.results.length > 0) return body.results;
        } else {
          await response.arrayBuffer();
        }
      } catch {
        continue;
      }
    }
    throw new Error(`${path} did not answer a result list in ${CATALOG_ATTEMPTS} attempts, so the probe has no real titles to vary`);
  }
  const movies = (await results('/api/v2/discover?page=1')).filter((movie) => Number.isInteger(movie.id) && typeof movie.slug === 'string' && movie.slug !== '');
  const shows = (await results('/api/v2/shows?page=1')).filter((show) => Number.isInteger(show.id));
  if (movies.length === 0 || shows.length === 0) throw new Error('the catalog lists carry no movie with an id and slug, or no show with an id');
  return {movies, shows};
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted.length === 0 ? null : sorted[Math.floor(sorted.length / 2)];
}

export function summarize(samples) {
  const rows = new Map();
  for (const sample of samples) {
    const key = `${sample.kind} ${sample.name}`;
    const row = rows.get(key) ?? {kind: sample.kind, name: sample.name, ok: 0, cpuLimit: 0, server: 0, unexpected: 0, network: 0, edgeHits: 0, statuses: [], ms: []};
    if (sample.verdict === 'cpu-limit') row.cpuLimit += 1;
    else row[sample.verdict] += 1;
    if (sample.verdict !== 'ok') row.statuses.push(sample.status);
    if (sample.edgeHit) row.edgeHits += 1;
    row.ms.push(sample.ms);
    rows.set(key, row);
  }
  const table = [...rows.values()].map(({ms, statuses, ...row}) => ({...row, worker: ms.length - row.edgeHits, medianMs: median(ms), failedStatuses: statuses.join(' ')}));
  const total = samples.length;
  const cpuLimit = samples.filter((sample) => sample.verdict === 'cpu-limit').length;
  const failures = [];
  if (cpuLimit > 0) failures.push(`${cpuLimit} of ${total} responses hit the hosting platform's per-request CPU limit`);
  for (const row of table) {
    if (row.unexpected > 0) failures.push(`${row.kind} ${row.name}: ${row.unexpected} responses with an unexpected status (${row.failedStatuses}); the probe must send only requests the route accepts`);
    if (row.network > 0) failures.push(`${row.kind} ${row.name}: ${row.network} requests failed before a response, so they measured nothing`);
  }
  const covered = new Set(table.map((row) => `${row.kind} ${row.name}`));
  for (const name of PAGE_KINDS) if (!covered.has(`page ${name}`)) failures.push(`page ${name}: never requested`);
  for (const name of API_ROUTES) if (!covered.has(`api ${name}`)) failures.push(`api ${name}: never requested`);
  const notes = table.filter((row) => row.worker === 0).map((row) => `${row.kind} ${row.name}: every response came from the edge cache, so no worker run was measured`);
  for (const row of table) if (row.server > 0) notes.push(`${row.kind} ${row.name}: ${row.server} server errors that were not the CPU limit (${row.failedStatuses})`);
  return {table, total, cpuLimit, failures, notes};
}

export async function checkHostedCpu(origin, {rounds = DEFAULT_ROUNDS, fetch: fetchImpl = globalThis.fetch, now = () => performance.now(), nonce = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`} = {}) {
  const base = hostedOrigin(origin);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 50) throw new Error('--rounds must be a whole number from 1 to 50');
  const catalog = await readCatalog(base, fetchImpl);
  const samples = [];
  for (let round = 0; round < rounds; round += 1) {
    for (const request of probeRequests(catalog, round, `${nonce()}${round}`)) {
      const started = now();
      let status = 'network error';
      let body = '';
      let headers = new Headers();
      try {
        const response = await fetchImpl(new URL(request.path, base), {redirect: 'manual', headers: {accept: request.accept}, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
        status = response.status;
        headers = response.headers;
        body = await response.text();
      } catch {
        status = 'network error';
      }
      samples.push({kind: request.kind, name: request.name, path: request.path, status, verdict: classify(request, status, body), edgeHit: isEdgeHit(headers), ms: Math.round(now() - started)});
    }
  }
  return {origin: base.origin, rounds, samples, ...summarize(samples)};
}

export function parseHostedArguments(argv) {
  let origin = null;
  let rounds = DEFAULT_ROUNDS;
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index + 1];
    if (argv[index] === '--origin' && value !== undefined && !value.startsWith('--')) {
      origin = value;
      index += 1;
    } else if (argv[index] === '--rounds' && value !== undefined && /^\d+$/.test(value)) {
      rounds = Number(value);
      index += 1;
    } else {
      return null;
    }
  }
  return origin === null ? null : {origin, rounds};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseHostedArguments(process.argv.slice(2));
  if (parsed === null) {
    console.error('usage: node scripts/check-hosted-cpu.mjs --origin <https-origin> [--rounds <1-50>]');
    process.exit(2);
  }
  try {
    const {origin, rounds, table, total, cpuLimit, failures, notes} = await checkHostedCpu(parsed.origin, {rounds: parsed.rounds});
    console.table(table);
    for (const note of notes) console.log(`note: ${note}`);
    console.log(`CPU-limit failures: ${cpuLimit}/${total} (${((100 * cpuLimit) / total).toFixed(1)}%) over ${rounds} rounds on ${origin}`);
    for (const failure of failures) console.error(`FAIL ${failure}`);
    if (failures.length > 0) process.exitCode = 1;
    else console.log('Hosted CPU check passed: no response hit the per-request CPU limit.');
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exitCode = 1;
  }
}
