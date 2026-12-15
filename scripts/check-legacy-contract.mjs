import {pathToFileURL} from 'node:url';
import {EMPTY_BODIES, LEGACY_OPERATIONS, operationUrl} from '../tests/contracts/v1/operations.ts';
import {parseCatalogResponse} from '../tests/contracts/v1/webCatalogParsers.ts';

const REQUEST_TIMEOUT_MS = 20_000;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const FORBIDDEN_OPERATIONS = ['anime', 'access'];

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
  return {status: response.status, headers: response.headers, body};
}

function movieRules(body) {
  const failures = [];
  if (!Array.isArray(body?.torrents) || body.torrents.length !== 0) failures.push('movie details must carry torrents: []');
  if (body !== null && typeof body === 'object' && Object.hasOwn(body, 'downloadCount')) failures.push('movie details must not carry downloadCount');
  return failures;
}

export async function checkLegacyContract(origin, fetchImpl = fetch) {
  const base = `${origin}/api/catalog`;
  const results = [];
  for (const operation of LEGACY_OPERATIONS) {
    const url = operationUrl(base, operation);
    const failures = [];
    let status = 0;
    try {
      const response = await request(url, fetchImpl);
      status = response.status;
      if (status !== 200) failures.push(`expected 200, got ${status}`);
      if (!response.headers.get('content-type')?.startsWith('application/json')) failures.push('expected a JSON content type');
      if (response.headers.get('access-control-allow-origin') !== '*') failures.push('expected Access-Control-Allow-Origin: *');
      if (status === 200) {
        try {
          parseCatalogResponse(operation.endpoint, response.body);
        } catch (error) {
          failures.push(`the 1.x parser rejected the body: ${error.message}`);
        }
        if (operation.endpoint === 'movie') failures.push(...movieRules(response.body));
        if (operation.endpoint in EMPTY_BODIES && JSON.stringify(response.body) !== JSON.stringify(EMPTY_BODIES[operation.endpoint])) {
          failures.push(`expected ${JSON.stringify(EMPTY_BODIES[operation.endpoint])}`);
        }
      }
    } catch (error) {
      failures.push(`request failed: ${error.message}`);
    }
    results.push({url, status, failures});
  }
  for (const endpoint of FORBIDDEN_OPERATIONS) {
    const url = `${base}/${endpoint}?v=2`;
    const failures = [];
    let status = 0;
    try {
      ({status} = await request(url, fetchImpl));
      if (status !== 403) failures.push(`expected 403, got ${status}`);
    } catch (error) {
      failures.push(`request failed: ${error.message}`);
    }
    results.push({url, status, failures});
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
  console.log(`${results.length - failed.length}/${results.length} legacy catalog checks passed on ${origin}`);
  if (failed.length > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
