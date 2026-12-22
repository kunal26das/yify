import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {
  documentErrorHeaders,
  ENFORCED_CSP,
  NOT_FOUND_CACHE_CONTROL,
  notFoundHeaders,
  REDIRECT_CACHE_CONTROL,
  UNAVAILABLE_RETRY_AFTER_SECONDS,
  unavailableHeaders,
} from '@/server/seo/securityHeaders';

const webHeaders = createRequire(import.meta.url)('../../config/webHeaders.cjs');

test('the enforced CSP equals the policy config/webHeaders.cjs sends on every response', () => {
  assert.equal(ENFORCED_CSP, webHeaders.ENFORCED_CSP);
  const sent = webHeaders.webHeaders({webCheckout: false, sentryDsn: 'https://key@o1.ingest.us.sentry.io/2'});
  assert.equal(sent['Content-Security-Policy'], ENFORCED_CSP);
  assert.match(ENFORCED_CSP, /frame-ancestors 'none'/);
  assert.equal(sent['X-Content-Type-Options'], 'nosniff');
});

test('a thrown 404 carries the C3.2 headers itself because it bypasses the router headers', () => {
  assert.deepEqual(notFoundHeaders(), {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300, s-maxage=3600',
    'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
  });
  assert.equal(NOT_FOUND_CACHE_CONTROL, notFoundHeaders()['Cache-Control']);
});

test('an upstream outage is never cached and tells clients when to retry', () => {
  const headers = unavailableHeaders();
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(headers['Retry-After'], String(UNAVAILABLE_RETRY_AFTER_SECONDS));
  assert.equal(headers['X-Robots-Tag'], 'noindex');
  assert.equal(headers['Content-Security-Policy'], ENFORCED_CSP);
  const {'Retry-After': retryAfter, ...rest} = headers;
  assert.equal(retryAfter, '30');
  assert.deepEqual(rest, documentErrorHeaders('no-store'));
});

test('canonical redirects expire, so a renamed title never keeps an old permanent redirect forever', () => {
  assert.match(REDIRECT_CACHE_CONTROL, /^public, max-age=\d+, s-maxage=\d+$/);
  assert.ok(!REDIRECT_CACHE_CONTROL.includes('immutable'));
});
