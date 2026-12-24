import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import type {Context} from 'node:vm';
import {createContext, runInContext} from 'node:vm';
import {transformSync} from '@babel/core';

const FILE = fileURLToPath(new URL('./polyfills.ts', import.meta.url));
const SOURCE = transformSync(readFileSync(FILE, 'utf8'), {
  filename: FILE,
  babelrc: false,
  configFile: false,
  sourceType: 'unambiguous',
  presets: [createRequire(import.meta.url).resolve('@babel/preset-typescript')],
})?.code ?? '';
const ARRAY_METHODS = ['at', 'findLast', 'findLastIndex', 'toSpliced'];
const BUILT_INS = [...ARRAY_METHODS.map((name) => `Array.prototype.${name}`), 'Object.hasOwn'];

const INSPECT = `globalThis.inspect = function (run) {
  const log = [];
  const name = (key) => (typeof key === 'symbol' ? key.toString() : String(key));
  const watch = (target) => new Proxy(target, {
    get(object, key, receiver) { log.push(['get', name(key)]); return Reflect.get(object, key, receiver); },
    has(object, key) { log.push(['has', name(key)]); return Reflect.has(object, key); },
    getOwnPropertyDescriptor(object, key) { log.push(['own', name(key)]); return Reflect.getOwnPropertyDescriptor(object, key); },
  });
  const encode = (value) => {
    if (value === undefined) return ['undefined'];
    if (value === null) return ['null'];
    if (typeof value === 'number') return ['number', Object.is(value, -0) ? '-0' : String(value)];
    if (typeof value === 'symbol') return ['symbol', value.toString()];
    if (typeof value === 'function') return ['function', value.name];
    if (Array.isArray(value)) {
      const entries = [];
      for (let index = 0; index < value.length; index += 1) entries.push(index in value ? encode(value[index]) : ['hole']);
      return ['array', Object.getPrototypeOf(value) === Array.prototype, entries];
    }
    if (typeof value === 'object') return ['object', Object.keys(value).map((key) => [key, encode(value[key])])];
    return [typeof value, value];
  };
  try {
    return JSON.stringify({returns: encode(run(watch, log, encode))});
  } catch (error) {
    return JSON.stringify({throws: error.constructor.name, log});
  } finally {
    globalThis.lastLog = JSON.stringify(log);
  }
};`;

interface RealmOptions {
  os?: string;
  browser?: boolean;
  missing?: boolean;
  polyfill?: boolean;
}

function realm({os = 'web', browser = true, missing = true, polyfill = true}: RealmOptions = {}): Context {
  const context = createContext({});
  runInContext(INSPECT, context);
  runInContext(`globalThis.process = {env: {EXPO_OS: ${JSON.stringify(os)}}};${browser ? 'globalThis.window = globalThis;' : ''}`, context);
  runInContext(`globalThis.originals = Object.fromEntries(${JSON.stringify(BUILT_INS)}.map((path) => [path, eval(path)]));`, context);
  if (missing) {
    runInContext(`for (const name of ${JSON.stringify(ARRAY_METHODS)}) { delete Array.prototype[name]; delete Array.prototype[Symbol.unscopables][name]; } delete Object.hasOwn;`, context);
  }
  if (polyfill) runInContext(`(function (global) {\n${SOURCE}\n})(globalThis);`, context, {filename: FILE});
  return context;
}

const native = realm({missing: false, polyfill: false});
const polyfilled = realm();

function evaluate(context: Context, expression: string): unknown {
  return runInContext(expression, context);
}

function same(body: string) {
  const expression = `inspect((watch, log, encode) => { ${body} }) + lastLog`;
  const expected = evaluate(native, expression);
  assert.equal(evaluate(polyfilled, expression), expected, body);
}

test('before the polyfill runs, the test realm lacks every built-in it fills', () => {
  const bare = realm({polyfill: false});
  for (const path of BUILT_INS) assert.equal(evaluate(bare, `typeof ${path}`), 'undefined', path);
});

test('in a browser it installs each missing built-in like the native one: a non-enumerable, writable, configurable method of the same name and length that cannot be constructed', () => {
  for (const path of BUILT_INS) {
    const [owner, name] = path === 'Object.hasOwn' ? ['Object', 'hasOwn'] : ['Array.prototype', path.split('.')[2]];
    const shape = `JSON.stringify((() => {
      const descriptor = Object.getOwnPropertyDescriptor(${owner}, ${JSON.stringify(name)});
      const method = descriptor.value;
      let constructs = true;
      try { Reflect.construct(String, [], method); } catch { constructs = false; }
      return {type: typeof method, name: method.name, length: method.length, writable: descriptor.writable, enumerable: descriptor.enumerable, configurable: descriptor.configurable, prototype: Object.prototype.hasOwnProperty.call(method, 'prototype'), constructs};
    })())`;
    assert.equal(evaluate(polyfilled, shape), evaluate(native, shape), path);
  }
  for (const name of ARRAY_METHODS) {
    const scoped = `Array.prototype[Symbol.unscopables][${JSON.stringify(name)}]`;
    assert.equal(evaluate(polyfilled, scoped), true, `unscopables ${name}`);
    assert.equal(evaluate(polyfilled, `Object.keys(Array.prototype).includes(${JSON.stringify(name)})`), false);
  }
  assert.equal(evaluate(polyfilled, 'Object.keys([1, 2]).join()'), '0,1');
});

test('it leaves built-ins the browser already has untouched', () => {
  const modern = realm({missing: false});
  for (const path of BUILT_INS) assert.equal(evaluate(modern, `${path} === originals[${JSON.stringify(path)}]`), true, path);
});

test('it installs nothing in native or server bundles', () => {
  for (const options of [{os: 'android'}, {os: 'ios'}, {browser: false}]) {
    const context = realm(options);
    for (const path of BUILT_INS) assert.equal(evaluate(context, `typeof ${path}`), 'undefined', `${JSON.stringify(options)} ${path}`);
  }
});

test('Array.prototype.at matches the native method', () => {
  for (const index of ['0', '-1', '2', '3', '-3', '-4', '1.9', '-1.9', 'NaN', "'1'", "'x'", '', 'Infinity', '-Infinity', '-0', 'null', 'true', '[1]', '{valueOf() { log.push(["valueOf"]); return -2; }}']) {
    same(`return [10, 20, 30].at(${index});`);
  }
  same('return [, 1].at(0);');
  same("return Array.prototype.at.call('abc', -1);");
  same('return Array.prototype.at.call(5, 0);');
  same("return Array.prototype.at.call({length: '2', 0: 'a', 1: 'b', 2: 'c'}, -1);");
  same("return Array.prototype.at.call({length: 2.9, 0: 'a', 1: 'b', 2: 'c'}, 2);");
  same("return Array.prototype.at.call({length: -5, 0: 'a'}, 0);");
  same("return Array.prototype.at.call(watch({length: 3, 0: 'a', 1: 'b', 2: 'c'}), {valueOf() { log.push(['valueOf']); return -2; }});");
  same('return Array.prototype.at.call(null, 0);');
  same('return Array.prototype.at.call(undefined, 0);');
  same('return [1].at(Symbol());');
  same('return [1].at(1n);');
});

test('Array.prototype.findLast and findLastIndex match the native methods', () => {
  for (const method of ['findLast', 'findLastIndex']) {
    same(`return [1, 2, 3, 4].${method}((value) => value % 2 === 1);`);
    same(`return [1, 2, 3, 4].${method}((value) => value > 9);`);
    same(`return [].${method}(() => true);`);
    same(`const array = ['a', 'b', 'c']; return array.${method}((value, index, object) => { log.push(['call', value, index, object === array]); return false; });`);
    same(`return [1].${method}(function () { log.push(['this', this === globalThis]); return true; });`);
    same(`const marker = {ok: true}; return [7].${method}(function () { return this === marker; }, marker);`);
    same(`return [1, , 3].${method}((value, index) => { log.push(['visit', index, value === undefined]); return value === undefined; });`);
    for (const truthy of ['1', "'x'", '{}', '0', "''", 'NaN', 'null']) same(`return [5, 6].${method}(() => ${truthy});`);
    same(`return Array.prototype.${method}.call(watch({length: 3, 0: 'a', 1: 'b', 2: 'c'}), (value) => value === 'b');`);
    same(`return Array.prototype.${method}.call('abc', (character) => character < 'c');`);
    same(`return Array.prototype.${method}.call({length: Infinity}, () => true);`);
    same(`return Array.prototype.${method}.call({length: -1, 0: 'a'}, () => { log.push(['called']); return true; });`);
    same(`const array = [1, 2, 3]; return array.${method}((value, index) => { if (index === 2) array.length = 1; log.push(['saw', index, value === undefined ? 'gone' : value]); return false; });`);
    same(`const array = [1, 2]; return array.${method}((value) => { array.push(value * 10); log.push(['saw', value]); return false; });`);
    same(`return Array.prototype.${method}.call(watch({length: 0}), null);`);
    same(`return [1].${method}('not callable');`);
    same(`return Array.prototype.${method}.call(null, () => true);`);
  }
});

test('Array.prototype.toSpliced matches the native method', () => {
  const calls = ['', '1', '1, 2', "1, 2, 'a', 'b', 'c'", "0, 0, 'x'", '-2, 1', '-10, 1', "10, 1, 'x'", "1, -1, 'x'", '1, Infinity', '-Infinity, 1', 'Infinity', '1.7, 1.2', "'1', '2'", 'undefined', 'undefined, undefined', "NaN, NaN, 'x'", '5', '-5', "2, 0, 'x', 'y'"];
  for (const call of calls) same(`return [1, 2, 3, 4, 5].toSpliced(${call});`);
  same('return [1, , 3].toSpliced(0, 0);');
  same('const array = [1, 2, 3]; const copy = array.toSpliced(1, 1); return [array, copy, array === copy];');
  same('class Sub extends Array {} return Sub.from([1, 2]).toSpliced(0, 0);');
  same("return Array.prototype.toSpliced.call('abc', 1, 1);");
  same("return Array.prototype.toSpliced.call({length: 2, 0: 'x', 1: 'y'}, 1, 0, 'z');");
  same("return Array.prototype.toSpliced.call(watch({length: 4, 0: 'a', 1: 'b', 2: 'c', 3: 'd'}), 1, 2, 'X');");
  same("return [1, 2, 3].toSpliced({valueOf() { log.push(['start']); return 1; }}, {valueOf() { log.push(['skip']); return 1; }});");
  same('return Array.prototype.toSpliced.call({length: 2 ** 53 - 1}, 0, 0, 1);');
  same('return Array.prototype.toSpliced.call({length: 2 ** 32}, 0, 0);');
  same('return Array.prototype.toSpliced.call(null, 0, 0);');
  same('return [1].toSpliced(Symbol());');
});

test('Object.hasOwn matches the native function', () => {
  const cases = [
    "{a: 1}, 'a'", "{a: 1}, 'b'", "{a: 1}, 'toString'", "Object.create({a: 1}), 'a'", "Object.create(null, {x: {value: 1}}), 'x'",
    "'abc', 0", "'abc', 'length'", "'abc', 3", "1, 'x'", '[1], 0', "[1], 'length'", '[, 1], 0', 'true, "valueOf"',
    "(() => { const key = Symbol('k'); return [{[key]: 1}, key]; })()[0], Symbol('k')",
    "{a: 1}, {toString() { log.push(['toString']); return 'a'; }}",
    "null, {toString() { log.push(['toString']); return 'a'; }}",
    "undefined, 'a'",
    "watch({a: 1}), 'a'",
    "{}, {[Symbol.toPrimitive]() { log.push(['toPrimitive']); return 'x'; }}",
  ];
  for (const call of cases) same(`return Object.hasOwn(${call});`);
  same('const key = Symbol("k"); return Object.hasOwn({[key]: 1}, key);');
  same('return Object.hasOwn();');
});
