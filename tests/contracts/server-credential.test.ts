import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {SENTRY_ENVELOPE_URL} from '@/core/config/telemetry';
import {handleCatalogRequest} from '@/server/catalog/routes/catalog';
import {getServerState} from '@/server/http/state';
import {legacyRedirect} from '@/server/middleware/legacyRedirects';
import {resetServerState} from '@/server/testing/fetchStub';
import {caseRequest, ROUTE_CASES} from '@/server/testing/routeCases';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';
import {TMDB_PUBLIC_KEY} from '@/server/tmdb/key';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORIGIN = 'https://yify.expo.app';
const ENVIRONMENT_SENTINEL = 'p1-sentinel-environment-credential';
const FIXTURE_DIRS = ['src/server/tmdb/fixtures', 'src/server/legacy/yts/fixtures', 'src/server/fixtures/v2', 'src/server/sources/fixtures'];
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;

type Handler = (request: Request, params: Record<string, string>) => Response | Promise<Response>;

interface Observed {
  texts: string[];
  envelopes: string[];
  statuses: number[];
}

let observed: Observed;
let upstreams: Upstreams | null = null;
let restoreConsole: () => void = () => undefined;

beforeEach(() => {
  observed = {texts: [], envelopes: [], statuses: []};
  const originals = CONSOLE_METHODS.map((method) => [method, console[method]] as const);
  for (const method of CONSOLE_METHODS) {
    console[method] = (...values: unknown[]) => {
      observed.texts.push(values.map((value) => (typeof value === 'string' ? value : JSON.stringify(value) ?? String(value))).join(' '));
    };
  }
  restoreConsole = () => {
    for (const [method, original] of originals) console[method] = original;
  };
});

afterEach(() => {
  upstreams?.restore();
  upstreams = null;
  restoreConsole();
  resetServerState();
  delete process.env.TMDB_API_KEY;
});

function upstream(tmdb: Override = () => null): void {
  upstreams = stubUpstreams(async (request, url) => {
    if (request.url === SENTRY_ENVELOPE_URL) {
      observed.envelopes.push(await request.text());
      return new Response('{}', {status: 200});
    }
    return url.hostname === 'api.themoviedb.org' ? tmdb(request, url) : null;
  });
}

async function record(response: Response): Promise<void> {
  observed.statuses.push(response.status);
  observed.texts.push(await response.text());
  for (const [name, value] of response.headers) observed.texts.push(`${name}: ${value}`);
}

async function exerciseEverything(): Promise<void> {
  for (const routeCase of ROUTE_CASES) {
    const module = await import(pathToFileURL(join(ROOT, 'app/api/v2', routeCase.adapter)).href) as Record<string, Handler>;
    await record(await module[routeCase.method](caseRequest(ORIGIN, routeCase, {'X-Forwarded-Host': 'yify.expo.app', 'eas-colo': 'BOM'}), {...routeCase.params}));
  }
  await record(await handleCatalogRequest(new Request(`${ORIGIN}/api/catalog/movie?id=38698&v=2`), 'movie'));
  for (const path of ['/movie/38698', '/show/0944947']) {
    const response = await legacyRedirect(new Request(`${ORIGIN}${path}`));
    if (response !== undefined) await record(response);
  }
}

function assertNowhere(secret: string, label: string): void {
  const {cache, probes, reported} = getServerState();
  const places: [string, string[]][] = [
    ['responses and log lines', observed.texts],
    ['Sentry envelopes', observed.envelopes],
    ['cache keys', [...cache.keys()]],
    ['cache values', [...cache.values()].map((value) => JSON.stringify(value) ?? '')],
    ['probe and report keys', [...probes.keys(), ...reported.keys()]],
  ];
  for (const [place, values] of places) {
    assert.deepEqual(values.filter((value) => value.includes(secret)), [], `${label}: the credential leaked into ${place}`);
  }
}

test('a healthy run sends the public TMDB key only to TMDB and never puts it in a response, header, log line, cache key or cache value', async () => {
  upstream();
  await exerciseEverything();
  const tmdb = upstreams?.urls.filter((url) => new URL(url).hostname === 'api.themoviedb.org') ?? [];
  assert.ok(tmdb.length > 0 && tmdb.every((url) => new URL(url).searchParams.get('api_key') === TMDB_PUBLIC_KEY), 'the key must reach TMDB');
  assert.deepEqual(upstreams?.urls.filter((url) => new URL(url).hostname !== 'api.themoviedb.org' && url.includes(TMDB_PUBLIC_KEY)), []);
  assert.ok(observed.texts.length > ROUTE_CASES.length * 3);
  assert.ok(getServerState().cache.size > 20);
  assertNowhere(TMDB_PUBLIC_KEY, 'api_key');
});

test('a TMDB key in the environment is ignored: it is never sent and leaks nowhere', async () => {
  upstream();
  process.env.TMDB_API_KEY = ENVIRONMENT_SENTINEL;
  await exerciseEverything();
  const tmdb = upstreams?.requests.filter((request) => new URL(request.url).hostname === 'api.themoviedb.org') ?? [];
  assert.ok(tmdb.length > 0);
  assert.ok(tmdb.every((request) => request.headers.get('authorization') === null && !request.url.includes(ENVIRONMENT_SENTINEL)));
  assertNowhere(ENVIRONMENT_SENTINEL, 'environment');
  assertNowhere(TMDB_PUBLIC_KEY, 'environment run');
});

test('upstream errors that echo the request URL never carry it into responses, logs, Sentry or the cache', async () => {
  const modes: Override[] = [
    (request) => Response.json({success: false, status_code: 7, status_message: `Invalid API key: ${request.url}`}, {status: 401}),
    (request) => Response.json({status_message: request.url}, {status: 500}),
    (request) => new Response(`not json ${request.url}`, {status: 200, headers: {'Content-Type': 'application/json'}}),
    (request) => {
      throw new TypeError(`fetch failed for ${request.url}`);
    },
  ];
  for (const [index, mode] of modes.entries()) {
    upstream(mode);
    observed.statuses = [];
    await exerciseEverything();
    assert.ok(observed.statuses.filter((status) => status >= 500).length >= 5, `failure mode ${index} must fail the TMDB routes`);
    assertNowhere(TMDB_PUBLIC_KEY, 'failure');
    upstreams?.restore();
    upstreams = null;
    resetServerState();
  }
  assert.ok(observed.envelopes.length >= 1, 'the 401 run must post a tmdb_auth event');
  assert.ok(observed.envelopes.every((envelope) => !envelope.includes('api_key')));
});

test('the recorded and synthetic fixtures carry no credential, key parameter or TMDB API host', () => {
  for (const directory of FIXTURE_DIRS) {
    for (const name of readdirSync(join(ROOT, directory)).filter((file) => file.endsWith('.json'))) {
      const body = readFileSync(join(ROOT, directory, name), 'utf8');
      for (const pattern of [/api_key/i, /\b[0-9a-f]{32}\b/i, /\beyJ[A-Za-z0-9_-]{10,}/, /api\.themoviedb\.org/i, /authorization/i, /bearer/i]) {
        assert.doesNotMatch(body, pattern, `${directory}/${name}`);
      }
    }
  }
});

test('the public TMDB key is written only under src/server/tmdb/', () => {
  const walk = (directory: string): string[] => (existsSync(join(ROOT, directory)) ? readdirSync(join(ROOT, directory)).flatMap((name) => {
    const path = `${directory}/${name}`;
    if (name === 'node_modules' || name.startsWith('.')) return [];
    return statSync(join(ROOT, path)).isDirectory() ? walk(path) : [path];
  }) : []);
  const files = ['app', 'src', 'scripts', 'config', 'tests', 'plugins', 'desktop', 'docs', 'public', 'crashreporting', 'tooling'].flatMap(walk)
    .filter((path) => /\.(?:ts|tsx|js|cjs|mjs|json|md|html|txt|yml|yaml)$/.test(path));
  assert.ok(files.length > 500);
  const holders = files.filter((path) => readFileSync(join(ROOT, path), 'utf8').includes(TMDB_PUBLIC_KEY));
  assert.deepEqual(holders.filter((path) => !path.startsWith('src/server/tmdb/')), []);
  assert.ok(holders.includes('src/server/tmdb/key.ts'));
});
