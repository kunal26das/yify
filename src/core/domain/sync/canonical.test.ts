import assert from 'node:assert/strict';
import {test} from 'node:test';
import {canonicalJson, posterBytes, postersToDrop, readPayload, readSectionPayload, utf8Bytes} from './canonical';
import {clampStamp, clampStamps, isoToMs} from './clamp';
import {nextStamp} from './stamps';

test('canonical JSON sorts object keys at every depth and drops undefined members', () => {
  assert.equal(canonicalJson({b: 1, a: {d: [3, {z: 1, y: 2}], c: undefined}}), '{"a":{"d":[3,{"y":2,"z":1}]},"b":1}');
  assert.equal(canonicalJson({'10': 'a', '9': 'b', x: null}), '{"10":"a","9":"b","x":null}');
  assert.equal(canonicalJson('quote "and" \\ slash'), JSON.stringify('quote "and" \\ slash'));
});

test('canonical JSON writes a __proto__ member as data without touching any prototype', () => {
  const hostile = JSON.parse('{"__proto__":{"polluted":true},"a":1}');
  assert.equal(canonicalJson(hostile), '{"__proto__":{"polluted":true},"a":1}');
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('UTF-8 sizes count multi-byte characters the way Firestore measures them', () => {
  assert.equal(utf8Bytes('abc'), 3);
  assert.equal(utf8Bytes('é'), 2);
  assert.equal(utf8Bytes('界'), 3);
  assert.equal(utf8Bytes('🎬'), 4);
});

test('payloads from a newer schema read as null while junk reads as an empty record', () => {
  assert.equal(readPayload('{"v":2,"entries":{}}', 1), null);
  assert.deepEqual(readPayload('{"v":1,"a":1}', 1), {v: 1, a: 1});
  assert.deepEqual(readPayload('not json', 1), {});
  assert.deepEqual(readPayload('[1,2]', 1), {});
});

test('stamps strictly increase per section even when the clock moves backwards', () => {
  assert.equal(nextStamp(1000.7, 10), 1000);
  assert.equal(nextStamp(500, 999), 1000);
  assert.equal(nextStamp(1000, 1000), 1001);
});

test('clamping lowers only the stamps above the ceiling', () => {
  assert.equal(clampStamp(10, 5), 5);
  assert.equal(clampStamp(3, 5), 3);
  assert.deepEqual(clampStamps({a: 1, b: 9}, 4), {a: 1, b: 4});
  assert.equal(isoToMs('2026-11-27T10:00:00.123456Z'), Date.parse('2026-11-27T10:00:00.123Z'));
  assert.equal(isoToMs('nope'), null);
});

test('section payloads read a matching version, treat older versions as empty and refuse newer ones', () => {
  assert.deepEqual(readSectionPayload('{"v":2,"entries":{"a":1}}', 2), {v: 2, entries: {a: 1}});
  assert.deepEqual(readSectionPayload('{"v":1,"entries":{"a":1}}', 2), {});
  assert.deepEqual(readSectionPayload('{"entries":{"a":1}}', 2), {});
  assert.deepEqual(readSectionPayload('not json', 2), {});
  assert.equal(readSectionPayload('{"v":3}', 2), null);
});

test('posters drop in the given order until enough bytes are saved, skipping items without one', () => {
  const url = 'https://images.filmhost.net/a/medium-cover.jpg';
  assert.equal(posterBytes(null), 0);
  assert.equal(posterBytes(url), JSON.stringify(url).length - 'null'.length);
  const items = [{id: 1, poster: url}, {id: 2, poster: null}, {id: 3, poster: url}, {id: 4, poster: url}];
  assert.deepEqual([...postersToDrop(items, 1, (item) => item.poster)].map((item) => item.id), [1]);
  assert.deepEqual([...postersToDrop(items, posterBytes(url) + 1, (item) => item.poster)].map((item) => item.id), [1, 3]);
  assert.deepEqual([...postersToDrop(items, 0, (item) => item.poster)], []);
  assert.deepEqual([...postersToDrop(items, 10_000, (item) => item.poster)].map((item) => item.id), [1, 3, 4]);
});
