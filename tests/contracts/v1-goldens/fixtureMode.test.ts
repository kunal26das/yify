import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {CASES, ROUTES, installClock, runCases} from './harness.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const goldens: {cases: {name: string; response?: {status: number}}[]} = JSON.parse(readFileSync(join(ROOT, 'tests/contracts/v1-goldens/goldens.json'), 'utf8'));
const cases = CASES.filter((testCase) => testCase.route === 'catalog' && !testCase.upstream
  && goldens.cases.find((entry) => entry.name === testCase.name)?.response?.status === 200);
const expected = cases.map((testCase) => goldens.cases.find((entry) => entry.name === testCase.name));

const clock = installClock();
const reached: string[] = [];
globalThis.fetch = async (input) => {
  reached.push(input instanceof Request ? input.url : String(input));
  throw new TypeError('fetch failed');
};
const catalog = await import(pathToFileURL(join(ROOT, ROUTES.catalog.file)).href);

test('fixture mode answers every public catalog success golden from the recordings without the network', async () => {
  assert.ok(cases.length >= 20, String(cases.length));
  const upstream = {use: () => undefined};
  const results = await runCases({catalog}, {upstream, clock, identity: {tokens: {}}, cases, environment: {YIFY_API_FIXTURES: '1'}});
  clock.restore();
  assert.deepEqual(reached, []);
  assert.deepEqual(results, expected);
});
