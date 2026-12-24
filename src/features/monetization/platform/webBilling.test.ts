import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {SITE_ORIGIN} from '@/core/config/app';
import {PRODUCTION_HOST, webBilling} from './webBilling';

const LIVE = 'rcb_LiveKey123';
const SANDBOX = 'rcb_sb_TestKey456';
const OTHER_HOSTS = ['yify--v2.expo.app', 'localhost', '127.0.0.1', 'yify.expo.app.evil.example', 'kunal26das.github.io', null];

describe('web checkout sandbox guard', () => {
  it('the production host is the canonical site', () => {
    assert.equal(PRODUCTION_HOST, new URL(SITE_ORIGIN).hostname);
    assert.equal(PRODUCTION_HOST, 'yify.expo.app');
  });

  it('the production Web Billing key sells only on the production host', () => {
    assert.deepEqual(webBilling({production: LIVE}, PRODUCTION_HOST), {apiKey: LIVE, checkout: true, sandbox: false});
    assert.deepEqual(webBilling({production: ` ${LIVE} `}, PRODUCTION_HOST), {apiKey: LIVE, checkout: true, sandbox: false});
    for (const hostname of OTHER_HOSTS) {
      assert.deepEqual(webBilling({production: LIVE}, hostname), {apiKey: LIVE, checkout: false, sandbox: false}, String(hostname));
    }
  });

  it('the production host never takes the sandbox key, so a stray sandbox flag cannot reach real visitors', () => {
    assert.deepEqual(webBilling({production: LIVE, sandbox: SANDBOX}, PRODUCTION_HOST), {apiKey: LIVE, checkout: true, sandbox: false});
    assert.deepEqual(webBilling({sandbox: SANDBOX}, PRODUCTION_HOST), {apiKey: '', checkout: false, sandbox: false});
    assert.deepEqual(webBilling({production: SANDBOX}, PRODUCTION_HOST), {apiKey: '', checkout: false, sandbox: false});
  });

  it('previews, local builds and fixture mode sell only with the sandbox key flag', () => {
    for (const hostname of OTHER_HOSTS) {
      assert.deepEqual(webBilling({production: LIVE, sandbox: SANDBOX}, hostname), {apiKey: SANDBOX, checkout: true, sandbox: true}, String(hostname));
      assert.deepEqual(webBilling({sandbox: ` ${SANDBOX} `}, hostname), {apiKey: SANDBOX, checkout: true, sandbox: true}, String(hostname));
      assert.deepEqual(webBilling({production: SANDBOX}, hostname), {apiKey: '', checkout: false, sandbox: false}, String(hostname));
    }
  });

  it('a malformed value is never a key and never turns checkout on', () => {
    for (const value of ['', '  ', '1', 'true', 'rcb_', 'rcb_sb_', 'rcb_sb_bad key', 'sk_rcb_sb_x', 'goog_AbC', 'appl_AbC']) {
      for (const hostname of [PRODUCTION_HOST, 'yify--v2.expo.app']) {
        const asSandbox = webBilling({sandbox: value}, hostname);
        assert.equal(asSandbox.checkout, false, `${value} as the sandbox key on ${hostname}`);
        assert.equal(asSandbox.apiKey, '', `${value} as the sandbox key on ${hostname}`);
        const asProduction = webBilling({production: value}, hostname);
        assert.equal(asProduction.checkout, false, `${value} as the production key on ${hostname}`);
        assert.equal(asProduction.apiKey, '', `${value} as the production key on ${hostname}`);
      }
    }
    assert.deepEqual(webBilling({production: LIVE, sandbox: LIVE}, 'yify--v2.expo.app'), {apiKey: LIVE, checkout: false, sandbox: false});
  });

  it('without any key there is nothing to read and checkout stays off', () => {
    for (const keys of [{}, {production: undefined, sandbox: undefined}]) {
      for (const hostname of [PRODUCTION_HOST, 'yify--v2.expo.app', null]) {
        assert.deepEqual(webBilling(keys, hostname), {apiKey: '', checkout: false, sandbox: false});
      }
    }
  });
});
