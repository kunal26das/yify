import assert from 'node:assert/strict';
import {test} from 'node:test';
import {firebaseAuthHost, fixturesEnabled, legacyApiBaseOverride, legacyCatalogMode, tmdbApiBaseUrl, tmdbApiKey, tmdbKeySource} from './env';
import {getServerState} from './http/state';

test('server state lives once on globalThis', () => {
  assert.equal(getServerState(), getServerState());
  assert.equal(Reflect.get(globalThis, '__yifyServer'), getServerState());
});

test('the environment has safe defaults and no committed TMDB credential', () => {
  const saved = {...process.env};
  try {
    delete process.env.YIFY_API_FIXTURES;
    delete process.env.TMDB_API_KEY;
    delete process.env.TMDB_API_BASE_URL;
    delete process.env.YIFY_LEGACY_CATALOG;
    delete process.env.FIREBASE_AUTH_HOST;
    delete process.env.YIFY_LEGACY_API_BASE_URL;
    assert.equal(fixturesEnabled(), false);
    assert.equal(tmdbApiKey(), null);
    assert.equal(tmdbKeySource(), 'fallback');
    assert.equal(tmdbApiBaseUrl(), 'https://api.themoviedb.org/3');
    assert.equal(legacyCatalogMode(), 'on');
    assert.equal(firebaseAuthHost(), 'yify-2da67.firebaseapp.com');
    assert.equal(legacyApiBaseOverride(), null);
    process.env.TMDB_API_KEY = 'x';
    process.env.TMDB_API_BASE_URL = 'http://localhost:9999/3/';
    process.env.YIFY_LEGACY_CATALOG = 'gone';
    assert.equal(tmdbKeySource(), 'env');
    assert.equal(tmdbApiBaseUrl(), 'http://localhost:9999/3');
    assert.equal(legacyCatalogMode(), 'gone');
    process.env.YIFY_API_FIXTURES = '1';
    assert.equal(tmdbKeySource(), 'fixtures');
  } finally {
    process.env = saved;
  }
});

test('the legacy upstream override accepts loopback origins only', () => {
  const saved = process.env.YIFY_LEGACY_API_BASE_URL;
  try {
    for (const [value, expected] of [
      ['http://127.0.0.1:8852/api/v2/', 'http://127.0.0.1:8852/api/v2'],
      ['http://localhost:8852', 'http://localhost:8852'],
      ['http://[::1]:8852/api/v2', 'http://[::1]:8852/api/v2'],
      ['https://example.com/api/v2', null],
      ['http://user:pass@127.0.0.1:8852', null],
      ['http://127.0.0.1:8852/?a=1', null],
      ['ftp://127.0.0.1/', null],
      ['not a url', null],
    ] as const) {
      process.env.YIFY_LEGACY_API_BASE_URL = value;
      assert.equal(legacyApiBaseOverride(), expected, value);
    }
  } finally {
    if (saved === undefined) delete process.env.YIFY_LEGACY_API_BASE_URL;
    else process.env.YIFY_LEGACY_API_BASE_URL = saved;
  }
});
