'use strict';

if (process.env.EXPO_OS === 'web' && typeof window !== 'undefined') {
  type Indexed = {readonly [key: PropertyKey]: unknown};
  type Predicate = (value: unknown, index: number, object: Indexed) => unknown;

  const MAX_SAFE_LENGTH = 9007199254740991;
  const hasOwnProperty = Object.prototype.hasOwnProperty;
  const unscopables = Array.prototype[Symbol.unscopables] as Record<string, boolean>;

  const toObject = (value: unknown): Indexed => {
    if (value === null || value === undefined) throw new TypeError('Cannot convert undefined or null to object');
    return Object(value);
  };
  const toIntegerOrInfinity = (value: unknown): number => {
    const number = +(value as number);
    if (number !== number || number === 0) return 0;
    if (number === Infinity || number === -Infinity) return number;
    return Math.trunc(number);
  };
  const lengthOfArrayLike = (object: Indexed): number => {
    const length = toIntegerOrInfinity(object.length);
    return length <= 0 ? 0 : Math.min(length, MAX_SAFE_LENGTH);
  };
  const requireCallable = (predicate: unknown): Predicate => {
    if (typeof predicate !== 'function') throw new TypeError('The predicate is not a function');
    return predicate as Predicate;
  };
  const createDataProperty = (target: unknown[], index: number, value: unknown): void => {
    Object.defineProperty(target, index, {value, writable: true, enumerable: true, configurable: true});
  };

  const arrayMethods = {
    at(this: unknown, index: unknown): unknown {
      const object = toObject(this);
      const length = lengthOfArrayLike(object);
      const relative = toIntegerOrInfinity(index);
      const k = relative >= 0 ? relative : length + relative;
      return k < 0 || k >= length ? undefined : object[k];
    },
    findLast(this: unknown, predicate: unknown): unknown {
      const object = toObject(this);
      const length = lengthOfArrayLike(object);
      const callback = requireCallable(predicate);
      for (let k = length - 1; k >= 0; k -= 1) {
        const value = object[k];
        if (Reflect.apply(callback, arguments[1], [value, k, object])) return value;
      }
      return undefined;
    },
    findLastIndex(this: unknown, predicate: unknown): number {
      const object = toObject(this);
      const length = lengthOfArrayLike(object);
      const callback = requireCallable(predicate);
      for (let k = length - 1; k >= 0; k -= 1) {
        if (Reflect.apply(callback, arguments[1], [object[k], k, object])) return k;
      }
      return -1;
    },
    toSpliced(this: unknown, start: unknown, skipCount: unknown): unknown[] {
      const object = toObject(this);
      const length = lengthOfArrayLike(object);
      const relativeStart = toIntegerOrInfinity(start);
      const actualStart = relativeStart < 0 ? Math.max(length + relativeStart, 0) : Math.min(relativeStart, length);
      const insertCount = Math.max(arguments.length - 2, 0);
      let actualSkipCount = 0;
      if (arguments.length === 1) actualSkipCount = length - actualStart;
      else if (arguments.length > 1) actualSkipCount = Math.min(Math.max(toIntegerOrInfinity(skipCount), 0), length - actualStart);
      const newLength = length + insertCount - actualSkipCount;
      if (newLength > MAX_SAFE_LENGTH) throw new TypeError('The spliced array would be too long');
      const result: unknown[] = new Array(newLength);
      let i = 0;
      for (; i < actualStart; i += 1) createDataProperty(result, i, object[i]);
      for (let item = 2; item < arguments.length; item += 1, i += 1) createDataProperty(result, i, arguments[item]);
      for (let from = actualStart + actualSkipCount; i < newLength; i += 1, from += 1) createDataProperty(result, i, object[from]);
      return result;
    },
  };
  const objectMethods = {
    hasOwn(object: unknown, key: unknown): boolean {
      return Reflect.apply(hasOwnProperty, toObject(object), [key as PropertyKey]);
    },
  };

  const install = (target: object, name: string, value: unknown): boolean => {
    if (typeof (target as Indexed)[name] === 'function') return false;
    Object.defineProperty(target, name, {value, writable: true, enumerable: false, configurable: true});
    return true;
  };
  for (const name of ['at', 'findLast', 'findLastIndex', 'toSpliced'] as const) {
    if (install(Array.prototype, name, arrayMethods[name])) unscopables[name] = true;
  }
  install(Object, 'hasOwn', objectMethods.hasOwn);
}
