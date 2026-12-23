import assert from 'node:assert/strict';
import {readdirSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {probeRequests} from '../../scripts/check-hosted-cpu.mjs';
import {parseCatalogRequest} from '@/server/catalog/parameters';
import {resetServerState, stubFetch} from '@/server/testing/fetchStub';
import type {FetchStub} from '@/server/testing/fetchStub';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const V2 = join(ROOT, 'app/api/v2');
const ORIGIN = 'https://yify.expo.app';
const CATALOG = {movies: [{id: 38698, slug: 'the-matrix-resurrections'}, {id: 80691, slug: 'club-kid'}], shows: [{id: 910001}, {id: 9100001}]};

type Handler = (request: Request, params: Record<string, string>) => Response | Promise<Response>;

interface Route {
  file: string;
  pattern: RegExp;
  names: string[];
}

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

function routes(): Route[] {
  return files(V2).filter((file) => file.endsWith('+api.ts')).map((file) => {
    const names: string[] = [];
    const segments = `api/v2/${relative(V2, file).split('\\').join('/').replace(/\+api\.ts$/, '')}`.split('/').map((segment) => {
      const dynamic = /^\[(.+)\]$/.exec(segment);
      if (dynamic === null) return segment;
      names.push(dynamic[1]);
      return '([^/]+)';
    });
    return {file, pattern: new RegExp(`^/${segments.join('/')}$`), names};
  });
}

let stub: FetchStub;
let previousFixtures: string | undefined;
let previousLog: typeof console.log;

before(() => {
  previousFixtures = process.env.YIFY_API_FIXTURES;
  process.env.YIFY_API_FIXTURES = '1';
  previousLog = console.log;
  console.log = () => undefined;
  resetServerState();
  stub = stubFetch(() => new Response('no network in this test', {status: 599}));
});

after(() => {
  stub.restore();
  console.log = previousLog;
  if (previousFixtures === undefined) delete process.env.YIFY_API_FIXTURES;
  else process.env.YIFY_API_FIXTURES = previousFixtures;
  resetServerState();
});

test('the hosted CPU probe sends every API route only parameters it accepts', async () => {
  const table = routes();
  const checked = new Set<string>();
  for (let round = 0; round < 3; round += 1) {
    for (const request of probeRequests(CATALOG, round, 'n').filter((entry) => entry.kind === 'api')) {
      const url = new URL(request.path, ORIGIN);
      if (url.pathname.startsWith('/api/catalog/')) {
        const operation = url.pathname.slice('/api/catalog/'.length);
        assert.doesNotThrow(() => parseCatalogRequest(operation, url.searchParams), request.path);
        checked.add(request.name);
        continue;
      }
      const route = table.find((candidate) => candidate.pattern.test(url.pathname));
      assert.ok(route, `${request.path} matches no API route`);
      const values = route.pattern.exec(url.pathname)?.slice(1) ?? [];
      const params = Object.fromEntries(route.names.map((name, index) => [name, decodeURIComponent(values[index])]));
      const module = await import(pathToFileURL(route.file).href) as {GET: Handler};
      const response = await module.GET(new Request(url, {headers: {accept: request.accept}}), params);
      const body = await response.text();
      assert.notEqual(response.status, 400, `${request.path} was rejected: ${body.slice(0, 200)}`);
      assert.doesNotMatch(body, /Unknown parameter|Duplicated parameter/, request.path);
      checked.add(request.name);
    }
  }
  assert.deepEqual([...checked].sort(), ['discover', 'geo', 'health', 'home', 'providers', 'regions', 'releases', 'search', 'season', 'shows', 'title movie', 'title tv', 'v1 movie', 'v1 movies']);
  assert.ok(stub.urls.every((url) => !url.startsWith('https://')), stub.urls.join(' '));
});

test('a probe parameter on an API route would be rejected, which is why only pages carry it', async () => {
  const module = await import(pathToFileURL(join(V2, 'home+api.ts')).href) as {GET: Handler};
  const response = await module.GET(new Request(`${ORIGIN}/api/v2/home?probe=n`), {});
  assert.equal(response.status, 400);
  assert.throws(() => parseCatalogRequest('movies', new URLSearchParams('v=2&page=2&probe=n')));
});
