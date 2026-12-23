import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {SITE_ORIGIN} from '@/core/config/app';
import {checkoutUrl} from './checkout';

const PREVIEW_ORIGIN = 'https://yify--v2.expo.app';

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
});
