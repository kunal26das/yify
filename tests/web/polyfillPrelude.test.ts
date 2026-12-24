import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {TestContext} from 'node:test';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {PRELUDE_POLYFILLS, preludePolyfillFailures} from '../../scripts/check-web-export.mts';
import {transpileTs} from '../helpers/loadTs.mts';

const POLYFILLS = fileURLToPath(new URL('../../src/core/platform/polyfills.ts', import.meta.url));
const RUNTIME = '__expo-metro-runtime-0123456789abcdef0123456789abcdef.js';

function exportWith(t: TestContext, runtime: string | null): string {
  const dist = mkdtempSync(join(tmpdir(), 'yify-prelude-'));
  t.after(() => rmSync(dist, {recursive: true, force: true}));
  const directory = join(dist, 'client/_expo/static/js/web');
  mkdirSync(directory, {recursive: true});
  writeFileSync(join(directory, 'entry-0123456789abcdef0123456789abcdef.js'), 'globalThis.entry = true;');
  if (runtime !== null) writeFileSync(join(directory, RUNTIME), runtime);
  return dist;
}

function prelude(platform: string): string {
  const body = transpileTs(readFileSync(POLYFILLS, 'utf8'), POLYFILLS).replaceAll('process.env.EXPO_OS', JSON.stringify(platform));
  return `var __DEV__ = false;\n!(function (global) {\n${body}\n})(globalThis);\n`;
}

test('Metro prepends the polyfill script to every bundle', () => {
  const config = createRequire(import.meta.url)('../../metro.config.cts');
  assert.ok(config.serializer.polyfillModuleNames.includes(POLYFILLS));
  assert.equal(typeof config.serializer.createModuleIdFactory, 'function');
});

test('the export check passes a web prelude that installs the polyfills only where they are missing', (t) => {
  assert.deepEqual(preludePolyfillFailures(exportWith(t, prelude('web'))), []);
});

test('the export check fails a prelude without the polyfills, or built for another platform', (t) => {
  for (const runtime of ['var __DEV__ = false;', prelude('android')]) {
    const failures = preludePolyfillFailures(exportWith(t, runtime));
    assert.equal(failures.length, 1);
    assert.match(failures[0], new RegExp(`^${RUNTIME}: in a browser without ${PRELUDE_POLYFILLS.join(', ')}, the prelude does not install them`));
  }
});

test('the export check fails a prelude whose polyfills return wrong results or replace the browser built-ins', (t) => {
  const wrong = PRELUDE_POLYFILLS.map((path) => `${path} = function () { return 0; };`).join('\n');
  assert.deepEqual(preludePolyfillFailures(exportWith(t, wrong)), [
    `${RUNTIME}: the prelude's ${PRELUDE_POLYFILLS.join(', ')} return wrong results`,
    `${RUNTIME}: the prelude replaces the browser's own ${PRELUDE_POLYFILLS.join(', ')}`,
  ]);
});

test('the export check reports a runtime chunk that throws', (t) => {
  assert.deepEqual(preludePolyfillFailures(exportWith(t, 'throw new Error("broken prelude");')), [`${RUNTIME}: the runtime chunk throws in a browser: Error: broken prelude`]);
});

test('the export check fails an export without a runtime chunk', (t) => {
  const failures = preludePolyfillFailures(exportWith(t, null));
  assert.equal(failures.length, 1);
  assert.match(failures[0], /\/client: no __expo-metro-runtime chunk, so the polyfill prelude cannot be checked$/);
});
