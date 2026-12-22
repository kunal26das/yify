import {pathToFileURL} from 'node:url';
import {LEGACY_OPERATIONS, MISSING_MOVIE_ID, operationUrl} from '../tests/contracts/v1/operations.ts';
import {parseCatalogResponse} from '../tests/contracts/v1/webCatalogParsers.ts';

const REQUEST_TIMEOUT_MS = 20_000;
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

export function parseOrigin(argv) {
  const index = argv.indexOf('--origin');
  const value = index === -1 ? undefined : argv[index + 1];
  if (value === undefined) throw new Error('Usage: node scripts/check-legacy-contract.mjs --origin <https origin>');
  const url = new URL(value);
  const local = url.protocol === 'http:' && LOOPBACK.has(url.hostname);
  if ((url.protocol !== 'https:' && !local) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`--origin must be an https origin or a loopback http origin, got ${value}`);
  }
  return url.origin;
}

async function request(url, fetchImpl) {
  const response = await fetchImpl(url, {headers: {'Accept': 'application/json'}, redirect: 'manual', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  return {status: response.status, headers: response.headers, text, body};
}

function headerFailures(headers, expected) {
  const failures = [];
  for (const [name, value] of Object.entries(expected)) {
    const actual = headers.get(name);
    if (actual !== value) failures.push(`expected ${name}: ${value}, got ${actual ?? 'none'}`);
  }
  return failures;
}

function successCache(operation) {
  return operation.endpoint === 'movies' && operation.query.query ? 'no-store' : PUBLIC_CACHE;
}

function movieFailures(body) {
  if (!Array.isArray(body?.torrents) || body.torrents.length === 0) return ['v=2 movie details must carry their torrents'];
  const failures = [];
  for (const torrent of body.torrents) {
    const extra = Object.keys(torrent ?? {}).filter((key) => !TORRENT_KEYS.has(key));
    if (extra.length > 0) failures.push(`a torrent carries fields outside the v1 projection: ${extra.join(', ')}`);
  }
  if (Object.hasOwn(body, 'downloadCount') && typeof body.downloadCount !== 'number') failures.push('downloadCount must be a number');
  return failures;
}

function episodeFailures(body) {
  const complete = Array.isArray(body) && body.every((episode) => ['seeds', 'peers', 'sizeBytes'].every((key) => typeof episode?.[key] === 'number'));
  return complete ? [] : ['v=2 episodes must carry numeric seeds, peers and sizeBytes'];
}

function listFailures(operation, body) {
  if (operation.endpoint === 'shows' && operation.query.imdbId === undefined && !(body?.shows?.length > 0)) return ['expected a non-empty shows list'];
  if (operation.endpoint === 'episodes' && !(Array.isArray(body) && body.length > 0)) return ['expected a non-empty episodes list'];
  return [];
}

function bodyFailures(operation, version, response) {
  const failures = [];
  try {
    parseCatalogResponse(operation.endpoint, response.body);
  } catch (error) {
    failures.push(`the 1.x parser rejected the body: ${error.message}`);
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

async function check(url, fetchImpl, evaluate) {
  let status = 0;
  let failures;
  try {
    const response = await request(url, fetchImpl);
    status = response.status;
    failures = evaluate(response);
  } catch (error) {
    failures = [`request failed: ${error.message}`];
  }
  return {url, status, failures};
}

export async function checkLegacyContract(origin, fetchImpl = fetch, operations = LEGACY_OPERATIONS) {
  const base = `${origin}/api/catalog`;
  const results = [];
  for (const operation of operations) {
    for (const version of VERSIONS) {
      results.push(await check(operationUrl(base, operation, version), fetchImpl, (response) => {
        if (response.status !== 200) return [`expected 200, got ${response.status}`];
        return [
          ...headerFailures(response.headers, {...V1_HEADERS, 'cache-control': successCache(operation)}),
          ...bodyFailures(operation, version, response),
        ];
      }));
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
  return results;
}

async function main() {
  const origin = parseOrigin(process.argv.slice(2));
  const results = await checkLegacyContract(origin);
  const failed = results.filter((result) => result.failures.length > 0);
  for (const result of failed) {
    for (const failure of result.failures) console.error(`FAIL ${result.url} (${result.status}): ${failure}`);
  }
  console.log(`${results.length - failed.length}/${results.length} v1 catalog contract checks passed on ${origin}`);
  if (failed.length > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
