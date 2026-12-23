import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as recordings from '@/server/sources/fixtures/fixtureFetch';
import * as catalog from './catalog';
import * as excluded from './excluded';
import * as providers from './providers';
import * as regions from './regions';

const real: Record<string, unknown> = {...catalog, ...providers, ...regions, ...recordings};
const standIns: Record<string, unknown> = {...excluded};

test('the production stand-in has a counterpart for every fixture export, and each throws the hint to export with fixtures', async () => {
  const names = Object.keys(real).sort();
  assert.ok(names.length >= 15, String(names.length));
  assert.deepEqual(Object.keys(standIns).filter((name) => name !== 'FIXTURES_EXCLUDED').sort(), names);
  assert.match(excluded.FIXTURES_EXCLUDED, /carries no fixture data\. Export it with YIFY_EXPORT_FIXTURES=1/);
  for (const name of names) {
    assert.equal(typeof real[name], 'function', name);
    const standIn = standIns[name] as (...args: unknown[]) => unknown;
    if (name === 'catalogFixtureFetch') await assert.rejects(Promise.resolve().then(() => standIn('https://yts.example/api')), {message: excluded.FIXTURES_EXCLUDED});
    else assert.throws(() => standIn(), {message: excluded.FIXTURES_EXCLUDED}, name);
  }
});
