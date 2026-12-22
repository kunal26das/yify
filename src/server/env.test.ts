import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  availabilityEnvironment,
  catalogEnvironment,
  firebaseAuthHost,
  fixturesEnabled,
  legacyApiBaseOverride,
  subscriberFirebaseProjectId,
  subscriberOwnerUid,
  subscriberRevenueCatApiKey,
  subscriberRevenueCatProductIds,
  tmdbApiBaseUrl,
} from './env';
import {getServerState} from './http/state';

test('server state lives once on globalThis', () => {
  assert.equal(getServerState(), getServerState());
  assert.equal(Reflect.get(globalThis, '__yifyServer'), getServerState());
});

test('the environment has safe defaults and reads no TMDB credential', () => {
  const saved = {...process.env};
  try {
    delete process.env.YIFY_API_FIXTURES;
    delete process.env.TMDB_API_BASE_URL;
    delete process.env.FIREBASE_AUTH_HOST;
    delete process.env.YIFY_LEGACY_API_BASE_URL;
    assert.equal(fixturesEnabled(), false);
    assert.equal(tmdbApiBaseUrl(), 'https://api.themoviedb.org/3');
    assert.equal(firebaseAuthHost(), 'yify-2da67.firebaseapp.com');
    assert.equal(legacyApiBaseOverride(), null);
    process.env.TMDB_API_BASE_URL = 'http://localhost:9999/3/';
    assert.equal(tmdbApiBaseUrl(), 'http://localhost:9999/3');
    process.env.YIFY_API_FIXTURES = '1';
    assert.equal(fixturesEnabled(), true);
  } finally {
    process.env = saved;
  }
});

test('no server module reads a TMDB key from the environment', async () => {
  const {readFileSync, readdirSync, statSync} = await import('node:fs');
  const {join} = await import('node:path');
  const root = new URL('./', import.meta.url).pathname;
  const sources: string[] = [];
  const walk = (directory: string) => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name)) sources.push(path);
    }
  };
  walk(root);
  for (const path of sources) assert.doesNotMatch(readFileSync(path, 'utf8'), /TMDB_API_KEY|TMDB_KEY\b/, path);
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

test('the v1 catalog, subscriber and availability variables keep their v1 names and raw values', () => {
  const saved = {...process.env};
  try {
    const values = {
      YIFY_CATALOG_YTS_BASE_URL: ' https://movies-api.accel.li/api/v2/ ',
      YIFY_CATALOG_EZTV_BASE_URL: 'https://eztvx.to/api',
      YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID: 'demo-yify',
      YIFY_SUBSCRIBER_OWNER_UID: ' owner ',
      YIFY_SUBSCRIBER_REVENUECAT_API_KEY: 'sk_example',
      YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS: 'monthly, yearly',
      AVAILABILITY_ALERTS_PILOT_ENABLED: 'true',
      TMDB_COMMERCIAL_LICENSE_CONFIRMED: 'false',
      AVAILABILITY_ALERTS_PILOT_UIDS: 'a,b',
    };
    Object.assign(process.env, values);
    assert.deepEqual(catalogEnvironment(), {
      YIFY_CATALOG_YTS_BASE_URL: values.YIFY_CATALOG_YTS_BASE_URL,
      YIFY_CATALOG_EZTV_BASE_URL: values.YIFY_CATALOG_EZTV_BASE_URL,
    });
    assert.equal(subscriberFirebaseProjectId(), 'demo-yify');
    assert.equal(subscriberOwnerUid(), ' owner ');
    assert.equal(subscriberRevenueCatApiKey(), 'sk_example');
    assert.equal(subscriberRevenueCatProductIds(), 'monthly, yearly');
    assert.deepEqual(availabilityEnvironment(), {
      AVAILABILITY_ALERTS_PILOT_ENABLED: 'true',
      TMDB_COMMERCIAL_LICENSE_CONFIRMED: 'false',
      AVAILABILITY_ALERTS_PILOT_UIDS: 'a,b',
      YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID: 'demo-yify',
      YIFY_SUBSCRIBER_REVENUECAT_API_KEY: 'sk_example',
      YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS: 'monthly, yearly',
    });
    for (const name of Object.keys(values)) delete process.env[name];
    assert.deepEqual(Object.values(catalogEnvironment()), [undefined, undefined]);
    assert.equal(subscriberOwnerUid(), undefined);
    assert.ok(Object.values(availabilityEnvironment()).every((value) => value === undefined));
  } finally {
    process.env = saved;
  }
});
