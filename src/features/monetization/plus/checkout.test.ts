import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {AUTH_PROXY_HOSTS, SITE_ORIGIN} from '@/core/config/app';
import {checkoutUrl} from './checkout';

interface Profile {
  env?: Record<string, string>;
}

const PREVIEW_ORIGIN = 'https://yify--v2.expo.app';
const profiles = (JSON.parse(readFileSync(new URL('../../../../eas.json', import.meta.url), 'utf8')) as {build: Record<string, Profile>}).build;

describe('website checkout link', () => {
  it('opens /plus on the given origin with the placement as the source', () => {
    assert.equal(checkoutUrl('https://yify.expo.app', 'list_limit'), 'https://yify.expo.app/plus?source=list_limit');
    assert.equal(checkoutUrl(PREVIEW_ORIGIN, 'ad_free_row'), 'https://yify--v2.expo.app/plus?source=ad_free_row');
    assert.equal(checkoutUrl('https://yify.expo.app/', 'plus_route'), 'https://yify.expo.app/plus?source=plus_route');
  });

  it('falls back to the canonical site when the app reads the catalog from its own origin', () => {
    assert.equal(checkoutUrl('', 'you_card'), `${SITE_ORIGIN}/plus?source=you_card`);
  });

  it('never links to a local, plain-HTTP or malformed origin', () => {
    for (const origin of ['http://192.168.1.20:8081', 'http://127.0.0.1:41783', 'https://localhost', 'https://yify.expo.app:8443', 'http://yify.expo.app', 'not a url']) {
      assert.equal(checkoutUrl(origin, 'plus_route'), null, origin);
    }
  });

  it('tester APKs open the preview website and production builds the canonical site', () => {
    assert.equal(profiles.preview.env?.EXPO_PUBLIC_API_ORIGIN, PREVIEW_ORIGIN);
    assert.ok(AUTH_PROXY_HOSTS.includes(new URL(PREVIEW_ORIGIN).hostname));
    assert.notEqual(new URL(PREVIEW_ORIGIN).hostname, new URL(SITE_ORIGIN).hostname);
    assert.equal(profiles.production.env?.EXPO_PUBLIC_API_ORIGIN, undefined);
    assert.equal(profiles.development.env?.EXPO_PUBLIC_API_ORIGIN, undefined);
  });

  it('test builds keep Google test ad units', () => {
    assert.equal(profiles.preview.env?.EXPO_PUBLIC_ADMOB_MODE, 'test');
    assert.equal(profiles.development.env?.EXPO_PUBLIC_ADMOB_MODE, 'test');
    assert.equal(profiles.production.env?.EXPO_PUBLIC_ADMOB_MODE, 'live');
  });
});
