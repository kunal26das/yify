import {clock} from './clock';
import {getServerState} from './state';

export type CachedSource = 'memory' | 'upstream' | 'last-good';

export interface Cached<T> {
  value: T;
  source: CachedSource;
}

export interface Loaded<T> {
  value: T;
  bytes: number;
}

export const CACHE_MAX_ENTRIES = 400;
export const CACHE_MAX_BYTES = 24_000_000;
export const STALE_MS = 7 * 24 * 60 * 60 * 1000;
export const NEGATIVE_MAX_MS = 60 * 60 * 1000;

interface SharedLoad {
  promise: Promise<Cached<unknown>>;
  waiters: number;
  controller: AbortController;
}

interface Entry {
  value: unknown;
  stored: boolean;
  negative: unknown;
  bytes: number;
  freshUntil: number;
  staleUntil: number;
  load: SharedLoad | null;
}

function entries(): Map<string, Entry> {
  return getServerState().cache as Map<string, Entry>;
}

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && Reflect.get(error, 'failure') === 'not_found';
}

function touch(map: Map<string, Entry>, key: string, entry: Entry): void {
  map.delete(key);
  map.set(key, entry);
}

function evict(map: Map<string, Entry>): void {
  let total = 0;
  for (const entry of map.values()) total += entry.bytes;
  for (const [key, entry] of map) {
    if (map.size <= CACHE_MAX_ENTRIES && total <= CACHE_MAX_BYTES) return;
    if (entry.load !== null) continue;
    map.delete(key);
    total -= entry.bytes;
  }
}

function join(shared: SharedLoad, signal: AbortSignal | undefined): Promise<Cached<unknown>> {
  shared.waiters += 1;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = () => {
      settled = true;
      shared.waiters -= 1;
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      finish();
      if (shared.waiters === 0) shared.controller.abort(signal?.reason);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, {once: true});
    shared.promise.then(
      (value) => {
        if (settled) return;
        finish();
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        finish();
        reject(error);
      },
    );
  });
}

function startLoad<T>(map: Map<string, Entry>, key: string, entry: Entry, ttlMs: number,
  load: (signal: AbortSignal) => Promise<Loaded<T>>): SharedLoad {
  const controller = new AbortController();
  const run = async (): Promise<Cached<unknown>> => {
    try {
      const loaded = await load(controller.signal);
      const now = clock().now();
      entry.value = loaded.value;
      entry.stored = true;
      entry.negative = null;
      entry.bytes = Math.max(0, loaded.bytes);
      entry.freshUntil = now + ttlMs;
      entry.staleUntil = now + STALE_MS;
      return {value: loaded.value, source: 'upstream'};
    } catch (error) {
      const now = clock().now();
      if (isNotFound(error) && !controller.signal.aborted) {
        entry.value = undefined;
        entry.stored = false;
        entry.negative = error;
        entry.bytes = key.length;
        entry.freshUntil = now + Math.min(ttlMs, NEGATIVE_MAX_MS);
        entry.staleUntil = entry.freshUntil;
        throw error;
      }
      if (entry.stored && now < entry.staleUntil) return {value: entry.value, source: 'last-good'};
      throw error;
    } finally {
      entry.load = null;
      if (map.get(key) === entry) {
        if (!entry.stored && entry.negative === null) map.delete(key);
        else touch(map, key, entry);
      }
      evict(map);
    }
  };
  const shared: SharedLoad = {controller, waiters: 0, promise: Promise.resolve({value: undefined, source: 'memory'})};
  entry.load = shared;
  shared.promise = run();
  return shared;
}

export function cached<T>(key: string, ttlMs: number, load: (signal: AbortSignal) => Promise<Loaded<T>>,
  signal?: AbortSignal): Promise<Cached<T>> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const map = entries();
  const existing = map.get(key);
  if (existing !== undefined && existing.load === null && clock().now() < existing.freshUntil) {
    if (existing.negative !== null) {
      touch(map, key, existing);
      return Promise.reject(existing.negative);
    }
    if (existing.stored) {
      touch(map, key, existing);
      return Promise.resolve({value: existing.value as T, source: 'memory'});
    }
  }
  let entry = existing;
  if (entry === undefined) {
    entry = {value: undefined, stored: false, negative: null, bytes: 0, freshUntil: 0, staleUntil: 0, load: null};
    map.set(key, entry);
  }
  const shared = entry.load ?? startLoad(map, key, entry, ttlMs, load);
  return join(shared, signal) as Promise<Cached<T>>;
}

export function combineSources(sources: readonly CachedSource[]): CachedSource {
  if (sources.includes('last-good')) return 'last-good';
  if (sources.length > 0 && sources.every((source) => source === 'memory')) return 'memory';
  return 'upstream';
}
