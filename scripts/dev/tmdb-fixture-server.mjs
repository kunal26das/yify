import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const FIXTURE_DIR = fileURLToPath(new URL('../../src/server/tmdb/fixtures/', import.meta.url));
export const TODAY = 'TODAY';
export const DEFAULT_PORT = 8799;
export const NOT_FOUND_BODY = {success: false, status_code: 34, status_message: 'The resource you requested could not be found.'};
export const UNAUTHORIZED_BODY = {success: false, status_code: 7, status_message: 'Invalid API key: You must be granted a valid key.'};

const CREDENTIAL_PARAM = 'api_key';
const JSON_TYPE = 'application/json;charset=utf-8';

export function utcToday(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function fixtureKey(input, today = utcToday()) {
  const url = new URL(String(input), 'http://127.0.0.1');
  const path = url.pathname.replace(/^\/3(?=\/)/, '');
  const params = {};
  for (const [key, value] of url.searchParams) {
    if (key !== CREDENTIAL_PARAM) params[key] = value === today ? TODAY : value;
  }
  const query = Object.keys(params).sort().map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`).join('&');
  return query ? `${path}?${query}` : path;
}

export function loadFixtureIndex(dir = FIXTURE_DIR) {
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  if (typeof index !== 'object' || index === null || typeof index.entries !== 'object' || index.entries === null) {
    throw new Error(`${dir}index.json has no entries`);
  }
  return {recordedOn: String(index.recordedOn ?? ''), entries: new Map(Object.entries(index.entries))};
}

function hasCredential(request, url) {
  if ((url.searchParams.get(CREDENTIAL_PARAM) ?? '').trim()) return true;
  return /^Bearer\s+\S+/i.test(request.headers.get('authorization') ?? '');
}

function json(status, body) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {status, headers: {'Content-Type': JSON_TYPE}});
}

function readCache(dir) {
  const bodies = new Map();
  return (file) => {
    if (!bodies.has(file)) bodies.set(file, readFileSync(join(dir, file), 'utf8'));
    return bodies.get(file);
  };
}

function asRequest(input, init) {
  return input instanceof Request && init === undefined ? input : new Request(input, init);
}

export function createTmdbHandler(options = {}) {
  const dir = options.dir ?? FIXTURE_DIR;
  const today = options.today ?? (() => utcToday());
  const {entries} = loadFixtureIndex(dir);
  const read = readCache(dir);
  return async (input, init) => {
    const request = asRequest(input, init);
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, {success: false, status_code: 3});
    if (!url.pathname.startsWith('/3/')) return json(404, NOT_FOUND_BODY);
    if (!hasCredential(request, url)) return json(401, UNAUTHORIZED_BODY);
    const file = entries.get(fixtureKey(url, typeof today === 'function' ? today() : today));
    if (file === undefined) return json(404, NOT_FOUND_BODY);
    return json(200, read(file));
  };
}

function toRequest(message, origin) {
  return new Request(new URL(message.url ?? '/', origin), {
    method: message.method,
    headers: Object.entries(message.headers).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).filter((item) => item !== undefined).map((item) => [name, item])),
  });
}

export function startFixtureServer({port = DEFAULT_PORT, host = '127.0.0.1', dir = FIXTURE_DIR} = {}) {
  const handle = createTmdbHandler({dir});
  const server = createServer((message, reply) => {
    const origin = `http://${host}:${server.address().port}`;
    handle(toRequest(message, origin)).then(async (response) => {
      const body = message.method === 'HEAD' ? '' : await response.text();
      reply.writeHead(response.status, Object.fromEntries(response.headers));
      reply.end(body);
    }, () => {
      reply.writeHead(500, {'Content-Type': JSON_TYPE});
      reply.end(JSON.stringify({success: false, status_code: 11}));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        origin: `http://${host}:${address.port}`,
        baseUrl: `http://${host}:${address.port}/3`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function parsePort(argv) {
  const index = argv.indexOf('--port');
  if (index === -1) return DEFAULT_PORT;
  const port = Number(argv[index + 1]);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('usage: node scripts/dev/tmdb-fixture-server.mjs [--port <port>]');
  return port;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const server = await startFixtureServer({port: parsePort(process.argv.slice(2))});
    const {recordedOn, entries} = loadFixtureIndex();
    console.log(`TMDB fixtures recorded on ${recordedOn}: ${entries.size} responses at ${server.baseUrl}`);
    const stop = () => server.close().then(() => process.exit(0));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
