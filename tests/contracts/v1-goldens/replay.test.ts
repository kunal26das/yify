import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {CASES, ROUTES, createIdentity, createUpstream, installClock, moduleExports, runCases} from './harness.mjs';

interface GoldenResponse {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
}

interface GoldenCase {
  name: string;
  request?: {method: string; path: string};
  response?: GoldenResponse;
  exported?: false;
  v1?: GoldenResponse;
}

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const goldens: {source: string; exports: unknown; cases: GoldenCase[]} = read('tests/contracts/v1-goldens/goldens.json');
const recordings = read('src/server/sources/fixtures/recordings.json');

const identity = await createIdentity();
const clock = installClock();
const upstream = createUpstream({recordings, identity});
globalThis.fetch = upstream.fetch;
const modules: Record<string, Record<string, unknown>> = {};
for (const [route, {file}] of Object.entries(ROUTES)) modules[route] = await import(pathToFileURL(join(ROOT, file)).href);

function withoutV1({v1: _v1, ...golden}: GoldenCase): GoldenCase {
  return golden;
}

test('the goldens were recorded from v1-baseline over the committed matrix', () => {
  assert.match(goldens.source, /^v1-baseline [0-9a-f]{12}$/);
  assert.deepEqual(goldens.cases.map((entry) => entry.name), CASES.map((entry) => entry.name));
});

test('the four routes export exactly the v1 methods', () => {
  assert.deepEqual(moduleExports(modules), goldens.exports);
});

test('every v1 golden replays byte for byte through the v2 routes, and paying subscribers get the owner-decided answer', async () => {
  const results = await runCases(modules, {upstream, clock, identity});
  assert.deepEqual(upstream.misses, []);
  assert.equal(results.length, goldens.cases.length);
  for (const [index, result] of results.entries()) assert.deepEqual(result, withoutV1(goldens.cases[index]), result.name);
  const decided = goldens.cases.filter((entry) => entry.v1 !== undefined).map((entry) => entry.name);
  assert.deepEqual(decided, CASES.map((entry) => entry.name).filter((name) => upstream.subscribed.has(name)));
  assert.ok(decided.length > 0);
  for (const entry of goldens.cases.filter((golden) => golden.v1 !== undefined)) {
    assert.equal(entry.v1?.status, 403, entry.name);
    assert.notDeepEqual(entry.v1, entry.response, entry.name);
  }
});
