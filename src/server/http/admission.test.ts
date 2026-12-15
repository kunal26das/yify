import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AdmissionOptions} from './admission';
import {ADMISSION_LIMITS, clientKey, createAdmission, MAX_TRACKED_CLIENTS} from './admission';

function request(ip = '192.0.2.1', extraHeaders: Record<string, string> = {}): Request {
  return new Request('https://yify.expo.app/api/v2/home?region=IN', {headers: {'X-Real-IP': ip, ...extraHeaders}});
}

function admission(options: AdmissionOptions = {}) {
  return createAdmission({buckets: new Map(), ...options});
}

test('the v2 buckets match the spec table', () => {
  assert.deepEqual(ADMISSION_LIMITS, {
    json: {capacity: 120, refillPerMinute: 120, concurrency: 16},
    img: {capacity: 600, refillPerMinute: 600, concurrency: 32},
    isolate: {capacity: 1200, refillPerMinute: 1200, concurrency: 64},
  });
  assert.equal(MAX_TRACKED_CLIENTS, 4096);
});

test('limits changing requests together, refills gradually and separates clients', () => {
  let now = 0;
  const gate = admission({now: () => now, limits: {json: {capacity: 2, refillPerMinute: 2}}});
  for (let index = 0; index < 2; index += 1) {
    const permit = gate.acquire(request(), 'json', 1);
    assert.equal(permit.allowed, true);
    if (permit.allowed) permit.release();
  }
  assert.deepEqual(gate.acquire(request(), 'json', 1), {allowed: false, retryAfter: 30});
  assert.equal(gate.acquire(request('192.0.2.2'), 'json', 1).allowed, true);
  now = 29_000;
  assert.deepEqual(gate.acquire(request(), 'json', 1), {allowed: false, retryAfter: 1});
  now = 30_000;
  assert.equal(gate.acquire(request(), 'json', 1).allowed, true);
});

test('the image pool has its own per-IP bucket', () => {
  const gate = admission({now: () => 0, limits: {json: {capacity: 1, refillPerMinute: 1}, img: {capacity: 1, refillPerMinute: 1}}});
  assert.equal(gate.acquire(request(), 'json', 1).allowed, true);
  assert.equal(gate.acquire(request(), 'json', 1).allowed, false);
  assert.equal(gate.acquire(request(), 'img', 1).allowed, true);
  assert.equal(gate.acquire(request(), 'img', 1).allowed, false);
});

test('the shared isolate budget also caps rotating client addresses', () => {
  const gate = admission({now: () => 0, limits: {isolate: {capacity: 2, refillPerMinute: 2}}});
  for (const ip of ['192.0.2.1', '192.0.2.2']) {
    const permit = gate.acquire(request(ip), 'json', 1);
    assert.equal(permit.allowed, true);
    if (permit.allowed) permit.release();
  }
  assert.deepEqual(gate.acquire(request('192.0.2.3'), 'json', 1), {allowed: false, retryAfter: 30});
});

test('a weighted request reserves its cost from both budgets', () => {
  const gate = admission({now: () => 0, limits: {json: {capacity: 5, refillPerMinute: 4}}});
  const permit = gate.acquire(request(), 'json', 4);
  assert.equal(permit.allowed, true);
  if (permit.allowed) permit.release();
  const single = gate.acquire(request(), 'json', 1);
  assert.equal(single.allowed, true);
  if (single.allowed) single.release();
  assert.deepEqual(gate.acquire(request(), 'json', 4), {allowed: false, retryAfter: 60});
});

test('weighted concurrency is enforced per client and isolate, and release is idempotent', () => {
  const gate = admission({now: () => 0, limits: {json: {concurrency: 4}, isolate: {concurrency: 5}}});
  const first = gate.acquire(request(), 'json', 4);
  assert.equal(first.allowed, true);
  assert.deepEqual(gate.acquire(request(), 'json', 1), {allowed: false, retryAfter: 1});
  const second = gate.acquire(request('192.0.2.2'), 'json', 1);
  assert.equal(second.allowed, true);
  assert.deepEqual(gate.acquire(request('192.0.2.3'), 'json', 1), {allowed: false, retryAfter: 1});
  if (first.allowed) {
    first.release();
    first.release();
  }
  const third = gate.acquire(request(), 'json', 4);
  assert.equal(third.allowed, true);
  assert.equal(gate.acquire(request('192.0.2.3'), 'json', 1).allowed, false);
  if (second.allowed) second.release();
  assert.equal(gate.acquire(request('192.0.2.3'), 'json', 1).allowed, true);
});

test('a full client table rejects new addresses without evicting active or depleted clients', () => {
  let now = 0;
  const gate = admission({now: () => now, maximumClients: 1, limits: {json: {capacity: 60, refillPerMinute: 60}}});
  const first = gate.acquire(request(), 'json', 1);
  if (first.allowed) first.release();
  assert.deepEqual(gate.acquire(request('192.0.2.2'), 'json', 1), {allowed: false, retryAfter: 60});
  now = 1000;
  const second = gate.acquire(request('192.0.2.2'), 'json', 1);
  assert.equal(second.allowed, true);
  now = 60_000;
  assert.equal(gate.acquire(request('192.0.2.3'), 'json', 1).allowed, false);
  if (second.allowed) second.release();
  assert.equal(gate.acquire(request('192.0.2.3'), 'json', 1).allowed, true);
});

test('IPv6 spelling variants share a bucket and spoofable forwarding headers cannot change identity', () => {
  const gate = admission({now: () => 0, limits: {json: {capacity: 1}}});
  const first = gate.acquire(request('2001:db8::1'), 'json', 1);
  if (first.allowed) first.release();
  assert.equal(gate.acquire(request('2001:0db8:0:0:0:0:0:1', {
    'X-Forwarded-For': '198.51.100.1', 'Forwarded': 'for=198.51.100.1',
  }), 'json', 1).allowed, false);
});

test('missing, malformed and scoped IP headers share a bounded fallback bucket', () => {
  const gate = admission({now: () => 0, limits: {json: {capacity: 1}}});
  const permit = gate.acquire(new Request('https://yify.expo.app/api/v2/home'), 'json', 1);
  if (permit.allowed) permit.release();
  for (const ip of ['', 'invalid', '192.0.2.1, 192.0.2.2', 'fe80::1%eth0', 'a'.repeat(100), '256.1.1.1']) {
    assert.equal(gate.acquire(request(ip), 'json', 1).allowed, false, ip);
  }
  assert.equal(clientKey(request('2001:0db8:0:0:0:0:0:1')), '[2001:db8::1]');
  assert.equal(clientKey(request('192.0.2.7')), '192.0.2.7');
});

test('a backward clock adjustment cannot refill a consumed budget', () => {
  let now = 10_000;
  const gate = admission({now: () => now, limits: {json: {capacity: 1, refillPerMinute: 60}}});
  const permit = gate.acquire(request(), 'json', 1);
  if (permit.allowed) permit.release();
  now = 0;
  assert.equal(gate.acquire(request(), 'json', 1).allowed, false);
  now = 10_000;
  assert.equal(gate.acquire(request(), 'json', 1).allowed, false);
  now = 11_000;
  assert.equal(gate.acquire(request(), 'json', 1).allowed, true);
});

test('the default admission keeps its buckets in the shared server state', async () => {
  const {getServerState} = await import('./state');
  const gate = createAdmission({now: () => 0});
  const permit = gate.acquire(request('198.51.100.9'), 'json', 1);
  assert.equal(permit.allowed, true);
  assert.ok(getServerState().admission.has('json|198.51.100.9'));
  assert.ok(getServerState().admission.has('isolate'));
});
