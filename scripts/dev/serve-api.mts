import {existsSync} from 'node:fs';
import {createServer} from 'node:http';
import type {RequestListener, ServerResponse} from 'node:http';
import {createRequire} from 'node:module';
import type {AddressInfo} from 'node:net';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const DEFAULT_PORT = 18790;
export const DEFAULT_BUILD = fileURLToPath(new URL('../../dist/server', import.meta.url));
export const DEFAULT_FIXTURE_BUILD = fileURLToPath(new URL('../../dist-fixtures/server', import.meta.url));
export const API_PREFIX = '/api/';
export const USAGE = 'usage: node scripts/dev/serve-api.mts [--port <port>] [--build <server-export>] [--fixtures]';

const TEXT_TYPE = 'text/plain; charset=utf-8';
const rootRequire = createRequire(import.meta.url);

export interface ApiHandlerOptions {
  build?: string;
}

export interface ApiServerOptions extends ApiHandlerOptions {
  port?: number;
  host?: string;
  fixtures?: boolean;
  log?: (line: string) => void;
}

export interface ApiServer {
  origin: string;
  close: () => Promise<void>;
}

export interface ServeArguments {
  port: number;
  build: string;
  fixtures: boolean;
}

export function loadHttpAdapter(): typeof import('expo-server/adapter/http') {
  return rootRequire('expo-server/adapter/http');
}

function plain(response: ServerResponse, status: number, body: string): void {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  response.writeHead(status, {'Content-Type': TEXT_TYPE, 'X-Content-Type-Options': 'nosniff'});
  response.end(body);
}

export function createApiHandler({build = DEFAULT_BUILD}: ApiHandlerOptions = {}): RequestListener {
  const directory = resolve(build);
  if (!existsSync(join(directory, '_expo', 'routes.json'))) {
    throw new Error(`${directory} holds no server routes. Run yarn export:web first.`);
  }
  const handle = loadHttpAdapter().createRequestHandler({build: directory});
  return (request, response) => {
    const path = (request.url ?? '/').split('?', 1)[0];
    if (!path.startsWith(API_PREFIX)) {
      plain(response, 404, 'Not found');
      return;
    }
    handle(request, response, (error) => plain(response, error ? 500 : 404, error ? 'Server error' : 'Not found'));
  };
}

function logged(handler: RequestListener, log: ((line: string) => void) | undefined): RequestListener {
  if (log === undefined) return handler;
  return (request, response) => {
    response.once('finish', () => log(`${request.method} ${request.url} ${response.statusCode}`));
    handler(request, response);
  };
}

export function startApiServer({port = DEFAULT_PORT, host = '127.0.0.1', fixtures = false, build = fixtures ? DEFAULT_FIXTURE_BUILD : DEFAULT_BUILD, log}: ApiServerOptions = {}): Promise<ApiServer> {
  if (fixtures) process.env.YIFY_API_FIXTURES = '1';
  const server = createServer(logged(createApiHandler({build}), log));
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => {
      const origin = `http://${host}:${(server.address() as AddressInfo).port}`;
      done({
        origin,
        close: () => new Promise((closed) => {
          server.close(() => closed());
          server.closeAllConnections();
        }),
      });
    });
  });
}

export function parseArguments(argv: readonly string[]): ServeArguments {
  const options: {port: number; build: string | null; fixtures: boolean} = {port: DEFAULT_PORT, build: null, fixtures: false};
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index];
    if (name === '--fixtures') {
      options.fixtures = true;
    } else if (name === '--port') {
      const port = Number(argv[index + 1]);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(USAGE);
      options.port = port;
      index += 1;
    } else if (name === '--build') {
      const build = argv[index + 1];
      if (!build) throw new Error(USAGE);
      options.build = resolve(build);
      index += 1;
    } else {
      throw new Error(USAGE);
    }
  }
  return {...options, build: options.build ?? (options.fixtures ? DEFAULT_FIXTURE_BUILD : DEFAULT_BUILD)};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = parseArguments(process.argv.slice(2));
    const server = await startApiServer({...options, log: (line) => console.log(line)});
    const mode = process.env.YIFY_API_FIXTURES === '1' ? 'committed fixtures' : 'live sources';
    console.log(`Yify API from ${options.build} with ${mode} at ${server.origin}/api/v2`);
    console.log(`Desktop: YIFY_DESKTOP_API_ORIGIN=${server.origin} yarn desktop`);
    const stop = () => server.close().then(() => process.exit(0));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
