import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hasOwn} from './objects';

test('own properties count, inherited ones do not', () => {
  const parent = {inherited: 1};
  const child = Object.create(parent) as Record<string, unknown>;
  child.own = undefined;
  assert.equal(hasOwn(child, 'own'), true);
  assert.equal(hasOwn(child, 'inherited'), false);
  assert.equal(hasOwn({}, 'toString'), false);
  assert.equal(hasOwn({}, '__proto__'), false);
  assert.equal(hasOwn({constructor: 1}, 'constructor'), true);
});

test('null-prototype records, shadowed hasOwnProperty, symbols and non-enumerable keys', () => {
  const record = Object.create(null) as Record<string, number>;
  record.d = 1;
  assert.equal(hasOwn(record, 'd'), true);
  assert.equal(hasOwn(record, 'e'), false);
  assert.equal(hasOwn({hasOwnProperty: () => true}, 'missing'), false);
  const key = Symbol('key');
  assert.equal(hasOwn({[key]: 1}, key), true);
  assert.equal(hasOwn({}, key), false);
  assert.equal(hasOwn(Object.defineProperty({}, 'hidden', {value: 1, enumerable: false}), 'hidden'), true);
});

test('array indexes and length are own keys', () => {
  assert.equal(hasOwn(['a'], 0), true);
  assert.equal(hasOwn(['a'], '0'), true);
  assert.equal(hasOwn(['a'], 1), false);
  assert.equal(hasOwn(['a'], 'length'), true);
  assert.equal(hasOwn(['a'], 'map'), false);
});

test('it works where Object.hasOwn is missing (YIFY-3C)', () => {
  const descriptor = Reflect.getOwnPropertyDescriptor(Object, 'hasOwn');
  assert.ok(descriptor);
  Reflect.deleteProperty(Object, 'hasOwn');
  try {
    assert.equal(Reflect.has(Object, 'hasOwn'), false);
    assert.equal(hasOwn({d: 1}, 'd'), true);
    assert.equal(hasOwn({d: 1}, 'v'), false);
  } finally {
    Reflect.defineProperty(Object, 'hasOwn', descriptor);
  }
});
