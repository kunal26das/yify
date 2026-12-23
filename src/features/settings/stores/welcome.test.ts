import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {KeyValueStore} from '@/core/storage/kv';
import {createWelcomeStore} from './welcome';

function memoryKv(initial: Record<string, string> = {}, writable = true): KeyValueStore & {data: Map<string, string>} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getString: (key) => data.get(key),
    setString: (key, value) => {
      if (!writable) return false;
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
}

const NOW = Date.parse('2026-12-23T09:30:00.000Z');

test('a first visit is unconfirmed until the visitor confirms, and the confirmation is stored with its time', () => {
  const kv = memoryKv();
  const welcome = createWelcomeStore({kv, now: () => NOW});
  const seen: boolean[] = [];
  welcome.subscribe(() => seen.push(welcome.isConfirmed()));
  assert.equal(welcome.isConfirmed(), false);
  assert.equal(kv.data.has('v2.welcome'), false);
  welcome.confirm();
  assert.equal(welcome.isConfirmed(), true);
  assert.deepEqual(JSON.parse(kv.data.get('v2.welcome') ?? 'null'), {v: 1, d: {confirmedAt: '2026-12-23T09:30:00.000Z'}});
  welcome.confirm();
  assert.deepEqual(seen, [true]);
});

test('a stored confirmation, including one carried over from v1, means no welcome on the next visit', () => {
  const kv = memoryKv({'v2.welcome': JSON.stringify({v: 1, d: {confirmedAt: '2026-10-01T10:00:00.000Z'}})});
  const welcome = createWelcomeStore({kv, now: () => NOW});
  assert.equal(welcome.isConfirmed(), true);
  welcome.confirm();
  assert.deepEqual(JSON.parse(kv.data.get('v2.welcome') ?? 'null').d, {confirmedAt: '2026-10-01T10:00:00.000Z'});
});

test('a corrupt or newer record asks again, and a device that cannot store the answer still continues this session', () => {
  for (const raw of ['nope', JSON.stringify({v: 1, d: {confirmedAt: 'yesterday'}}), JSON.stringify({v: 2, d: {confirmedAt: '2026-10-01T10:00:00.000Z'}})]) {
    assert.equal(createWelcomeStore({kv: memoryKv({'v2.welcome': raw})}).isConfirmed(), false, raw);
  }
  const readOnly = memoryKv({}, false);
  const welcome = createWelcomeStore({kv: readOnly, now: () => NOW});
  welcome.confirm();
  assert.equal(welcome.isConfirmed(), true);
  assert.equal(readOnly.data.size, 0);
  assert.equal(createWelcomeStore({kv: readOnly}).isConfirmed(), false);
});

test('a store built without a clock stamps the confirmation with Date.now when it happens, not when the store is created', (t) => {
  const kv = memoryKv();
  const welcome = createWelcomeStore({kv});
  t.mock.timers.enable({apis: ['Date'], now: NOW});
  welcome.confirm();
  assert.deepEqual(JSON.parse(kv.data.get('v2.welcome') ?? 'null').d, {confirmedAt: '2026-12-23T09:30:00.000Z'});
});
