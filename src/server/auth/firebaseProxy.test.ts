import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {afterEach, beforeEach, test} from 'node:test';
import {gzipSync} from 'node:zlib';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {FetchStub} from '@/server/testing/fetchStub';
import {stubFetch} from '@/server/testing/fetchStub';
import {PROXY_FRAME_POLICY, PROXY_MAX_BODY_BYTES, PROXY_TIMEOUT_MS, proxyFirebase} from './firebaseProxy';

const ORIGIN = 'https://yify.expo.app';
const UPSTREAM = 'https://yify-2da67.firebaseapp.com';
const realFetch = globalThis.fetch;

let clock: FakeClock;
let logs: LogCapture;
let stub: FetchStub | null = null;

beforeEach(() => {
  clock = installFakeClock();
  logs = captureLogs();
  delete process.env.FIREBASE_AUTH_HOST;
});

afterEach(() => {
  stub?.restore();
  stub = null;
  logs.restore();
  clock.restore();
  delete process.env.FIREBASE_AUTH_HOST;
});

function assertProxyHeaders(response: Response): void {
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-security-policy'), PROXY_FRAME_POLICY);
  assert.equal(response.headers.get('content-security-policy-report-only'), PROXY_FRAME_POLICY);
}

test('the proxy forwards method, path, query and end-to-end headers with redirect manual and strips edge headers', async () => {
  stub = stubFetch(() => new Response('<html>handler</html>', {
    status: 200,
    headers: [
      ['Content-Type', 'text/html; charset=utf-8'],
      ['Connection', 'keep-alive'],
      ['Keep-Alive', 'timeout=5'],
      ['Proxy-Authenticate', 'Basic'],
      ['Upgrade', 'h2c'],
      ['Cache-Control', 'public, max-age=3600'],
      ['Content-Security-Policy', "default-src 'none'"],
      ['Set-Cookie', 'a=1; Path=/; Secure'],
      ['Set-Cookie', 'b=2; Path=/; HttpOnly'],
      ['X-Frame-Options', 'SAMEORIGIN'],
    ],
  }));
  const response = await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler?apiKey=public&authType=signInViaRedirect`, {
    headers: {
      'Accept': 'text/html',
      'User-Agent': 'proxy-test',
      'Cookie': 'session=1',
      'Referer': `${ORIGIN}/`,
      'CF-Connecting-IP': '198.51.100.1',
      'CF-Ray': 'abc',
      'X-Forwarded-For': '198.51.100.1',
      'X-Forwarded-Host': 'yify.expo.app',
      'X-Forwarded-Proto': 'https',
      'X-Real-IP': '198.51.100.1',
    },
  }), 'auth', 'handler');
  const [upstream] = stub.requests;
  assert.equal(upstream.url, `${UPSTREAM}/__/auth/handler?apiKey=public&authType=signInViaRedirect`);
  assert.equal(upstream.method, 'GET');
  assert.equal(upstream.redirect, 'manual');
  assert.deepEqual([...upstream.headers.keys()].sort(), ['accept', 'cookie', 'referer', 'user-agent']);
  assert.equal(upstream.headers.get('cookie'), 'session=1');
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '<html>handler</html>');
  assertProxyHeaders(response);
  assert.deepEqual(response.headers.getSetCookie(), ['a=1; Path=/; Secure', 'b=2; Path=/; HttpOnly']);
  for (const name of ['connection', 'keep-alive', 'proxy-authenticate', 'upgrade', 'content-length', 'content-encoding']) {
    assert.equal(response.headers.get(name), null, name);
  }
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
  const line = logs.lines.find((entry) => entry.route === 'auth-proxy');
  assert.deepEqual(line?.upstream, [{host: 'firebase', status: 200, ms: 0}]);
  assert.doesNotMatch(logs.raw.join('\n'), /apiKey|public|session=1/);
});

test('redirects pass through unchanged and the firebase area serves its own path', async () => {
  stub = stubFetch((request) => new URL(request.url).pathname.startsWith('/__/firebase/')
    ? Response.json({apiKey: 'public'}, {headers: {'Cache-Control': 'max-age=60'}})
    : new Response(null, {status: 302, headers: {'Location': 'https://accounts.google.com/o/oauth2/auth?client_id=1&state=x'}}));
  const redirect = await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler?state=x`), 'auth', 'handler');
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), 'https://accounts.google.com/o/oauth2/auth?client_id=1&state=x');
  assertProxyHeaders(redirect);
  const init = await proxyFirebase(new Request(`${ORIGIN}/__/firebase/init.json`), 'firebase', 'init.json');
  assert.equal(init.status, 200);
  assert.deepEqual(await init.json(), {apiKey: 'public'});
  assertProxyHeaders(init);
  assert.deepEqual(stub.urls, [`${UPSTREAM}/__/auth/handler?state=x`, `${UPSTREAM}/__/firebase/init.json`]);
  process.env.FIREBASE_AUTH_HOST = 'auth.example.com';
  await proxyFirebase(new Request(`${ORIGIN}/__/auth/iframe.js`), 'auth', 'iframe.js');
  assert.equal(stub.urls.at(-1), 'https://auth.example.com/__/auth/iframe.js');
});

test('a gzip-encoded upstream reaches the client decoded and without its encoding headers', async () => {
  const html = '<!DOCTYPE html><html><body>'.padEnd(4000, 'x');
  const server = createServer((request, reply) => {
    reply.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding'});
    reply.end(gzipSync(html));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    stub = stubFetch((request) => realFetch(request.url.replace(UPSTREAM, local), {headers: request.headers, redirect: request.redirect}));
    const response = await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`, {headers: {'Accept-Encoding': 'gzip'}}), 'auth', 'handler');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(response.headers.get('content-length'), null);
    assert.equal(response.headers.get('vary'), 'Accept-Encoding');
    assertProxyHeaders(response);
    assert.equal(await response.text(), html);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST bodies up to 64 KiB are forwarded and larger ones are refused before the upstream', async () => {
  stub = stubFetch(async (request) => new Response(`got ${(await request.arrayBuffer()).byteLength}`, {status: 200}));
  const small = await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: 'a=1'}), 'auth', 'handler');
  assert.equal(await small.text(), 'got 3');
  assert.equal(stub.requests[0].method, 'POST');
  assert.equal(stub.requests[0].headers.get('content-type'), 'application/x-www-form-urlencoded');
  const limit = await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`, {method: 'POST', body: new Uint8Array(PROXY_MAX_BODY_BYTES)}), 'auth', 'handler');
  assert.equal(await limit.text(), `got ${PROXY_MAX_BODY_BYTES}`);
  const big = new Uint8Array(PROXY_MAX_BODY_BYTES + 1);
  const declared = await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`, {method: 'POST', body: big}), 'auth', 'handler');
  const stream = new ReadableStream<Uint8Array>({start(controller) {
    controller.enqueue(big);
    controller.close();
  }});
  const streamed = await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`, {method: 'POST', body: stream, duplex: 'half'} as RequestInit), 'auth', 'handler');
  for (const response of [declared, streamed]) {
    assert.equal(response.status, 413);
    assertProxyHeaders(response);
  }
  assert.equal(stub.requests.length, 2);
});

test('a POST body that stalls answers 408 at the proxy timeout, is cancelled and never reaches the upstream', async () => {
  stub = stubFetch(() => new Response('unexpected'));
  let sent = false;
  let cancels = 0;
  const stalled = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent) return new Promise<void>(() => undefined);
      sent = true;
      controller.enqueue(new TextEncoder().encode('a='));
    },
    cancel() {
      cancels += 1;
    },
  }, {highWaterMark: 0});
  const pending = proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`, {method: 'POST', body: stalled, duplex: 'half'} as RequestInit), 'auth', 'handler');
  await clock.advance(PROXY_TIMEOUT_MS);
  const response = await pending;
  assert.equal(response.status, 408);
  assertProxyHeaders(response);
  assert.equal(cancels, 1);
  assert.equal(stub.requests.length, 0);
  assert.equal(clock.pending(), 0);
});

test('invalid paths and methods never reach the upstream', async () => {
  stub = stubFetch(() => new Response('unexpected'));
  for (const path of ['../secret', 'a/../../b', 'handler%00', 'a//b', '', 'x'.repeat(201), 'handler?x=1']) {
    const response = await proxyFirebase(new Request(`${ORIGIN}/__/auth/x`), 'auth', path);
    assert.equal(response.status, 404, path);
    assertProxyHeaders(response);
  }
  const post = await proxyFirebase(new Request(`${ORIGIN}/__/firebase/init.json`, {method: 'POST', body: '{}'}), 'firebase', 'init.json');
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  assert.equal((await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`, {method: 'DELETE'}), 'auth', 'handler')).status, 405);
  assert.equal(stub.requests.length, 0);
});

test('an unreachable upstream answers 502 and a stalled one 504, both uncacheable', async () => {
  stub = stubFetch(() => {
    throw new TypeError('fetch failed');
  });
  const unreachable = await proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`), 'auth', 'handler');
  assert.equal(unreachable.status, 502);
  assertProxyHeaders(unreachable);
  stub.restore();
  stub = stubFetch((request) => new Promise((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true})));
  const pending = proxyFirebase(new Request(`${ORIGIN}/__/auth/handler`), 'auth', 'handler');
  await clock.advance(PROXY_TIMEOUT_MS);
  const stalled = await pending;
  assert.equal(stalled.status, 504);
  assertProxyHeaders(stalled);
});
