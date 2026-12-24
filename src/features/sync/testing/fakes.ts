import {hasOwn} from '@/core/domain/objects';
import type {SyncedStoreAccess} from '@/core/domain/sync/types';
import type {FetchLike, FirestoreValue} from '@/core/platform/firestore/rest';
import type {KeyValueStore} from '@/core/storage/kv';

export interface StoredDocument {
  fields: Record<string, FirestoreValue>;
  createTime: string;
  updateTime: string;
}

export interface RecordedRequest {
  method: string;
  path: string;
  query: string;
  body: unknown;
  token: string;
  status: number;
  responseLength: number;
}

export interface FakeResponse {
  status: number;
  body?: unknown;
  throws?: Error;
}

export type Interceptor = (request: {method: string; path: string; query: string; body: unknown}) => FakeResponse | null;

export interface FakeFirestore {
  readonly documents: Map<string, StoredDocument>;
  readonly requests: RecordedRequest[];
  readonly validTokens: Set<string>;
  fetch: FetchLike;
  intercept(interceptor: Interceptor, times?: number): void;
  put(path: string, fields: Record<string, FirestoreValue>): string;
  payload(path: string): string | null;
  clockMs: number;
}

const ROOT = '/v1/projects/demo-yify/databases/(default)/documents';

function iso(ms: number, micros: number): string {
  return new Date(ms).toISOString().replace('Z', `${String(micros).padStart(3, '0')}Z`);
}

function respond(status: number, body: unknown): {status: number; ok: boolean; text(): Promise<string>} {
  const text = body === undefined ? '' : JSON.stringify(body);
  return {status, ok: status >= 200 && status < 300, text: async () => text};
}

function errorBody(code: number, status: string): unknown {
  return {error: {code, status, message: status}};
}

function masked(document: StoredDocument, mask: string | null): Record<string, FirestoreValue> {
  if (mask === null) return document.fields;
  return hasOwn(document.fields, mask) ? {[mask]: document.fields[mask]} : {};
}

export function createFakeFirestore(start = Date.UTC(2026, 11, 1, 12)): FakeFirestore {
  const documents = new Map<string, StoredDocument>();
  const requests: RecordedRequest[] = [];
  const validTokens = new Set<string>(['token-1']);
  const interceptors: {run: Interceptor; times: number}[] = [];
  let tick = 0;
  const store: FakeFirestore = {
    documents,
    requests,
    validTokens,
    clockMs: start,
    fetch: async (input, init) => {
      const url = new URL(input);
      const method = init.method;
      const token = (init.headers.Authorization ?? '').replace(/^Bearer /, '');
      const body: unknown = init.body === undefined ? undefined : JSON.parse(init.body);
      const fullPath = decodeURIComponent(url.pathname);
      const path = fullPath === `${ROOT}:commit` ? ':commit' : fullPath.slice(ROOT.length + 1);
      const query = url.search;
      const finish = (status: number, payload: unknown): {status: number; ok: boolean; text(): Promise<string>} => {
        const response = respond(status, payload);
        requests.push({method, path, query, body, token, status, responseLength: payload === undefined ? 0 : JSON.stringify(payload).length});
        return response;
      };
      for (const interceptor of interceptors) {
        if (interceptor.times === 0) continue;
        const result = interceptor.run({method, path, query, body});
        if (result === null) continue;
        interceptor.times -= 1;
        if (result.throws !== undefined) {
          requests.push({method, path, query, body, token, status: 0, responseLength: 0});
          throw result.throws;
        }
        return finish(result.status, result.body);
      }
      if (!validTokens.has(token)) return finish(401, errorBody(401, 'UNAUTHENTICATED'));
      const uidMatch = /^(?:users|journals)\/([^/]+)/.exec(path === ':commit' ? '' : path);
      const barrierFor = (uid: string): boolean => {
        const value = documents.get(`journals/${uid}`)?.fields.deleting;
        return value !== undefined && 'booleanValue' in value && value.booleanValue;
      };
      if (method === 'GET') {
        if (uidMatch !== null && path.startsWith('users/') && barrierFor(uidMatch[1])) return finish(403, errorBody(403, 'PERMISSION_DENIED'));
        const mask = url.searchParams.get('mask.fieldPaths');
        if (path.endsWith('/sections')) {
          const prefix = `${path}/`;
          const listed = [...documents.entries()].filter(([name]) => name.startsWith(prefix) && !name.slice(prefix.length).includes('/'))
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([name, document]) => ({name: `projects/demo-yify/databases/(default)/documents/${name}`, fields: masked(document, mask), createTime: document.createTime, updateTime: document.updateTime}));
          return finish(200, listed.length === 0 ? {} : {documents: listed});
        }
        const document = documents.get(path);
        if (document === undefined) return finish(404, errorBody(404, 'NOT_FOUND'));
        return finish(200, {name: `projects/demo-yify/databases/(default)/documents/${path}`, fields: masked(document, mask), createTime: document.createTime, updateTime: document.updateTime});
      }
      if (method === 'DELETE') {
        if (!documents.has(path)) return finish(404, errorBody(404, 'NOT_FOUND'));
        documents.delete(path);
        return finish(200, {});
      }
      if (method === 'POST' && path === ':commit') {
        const writes = (body as {writes: {update: {name: string; fields: Record<string, FirestoreValue>}; currentDocument?: {exists?: boolean; updateTime?: string}}[]}).writes;
        const write = writes[0];
        const name = write.update.name.replace('projects/demo-yify/databases/(default)/documents/', '');
        const writeUid = /^(?:users|journals)\/([^/]+)/.exec(name)?.[1];
        if (writeUid !== undefined && name.startsWith('users/') && barrierFor(writeUid)) return finish(403, errorBody(403, 'PERMISSION_DENIED'));
        const existing = documents.get(name);
        const precondition = write.currentDocument;
        if (precondition?.exists === false && existing !== undefined) return finish(409, errorBody(409, 'ALREADY_EXISTS'));
        if (precondition?.updateTime !== undefined && existing?.updateTime !== precondition.updateTime) return finish(400, errorBody(400, 'FAILED_PRECONDITION'));
        tick += 1;
        const updateTime = iso(store.clockMs + tick, tick % 1000);
        documents.set(name, {fields: write.update.fields, createTime: existing?.createTime ?? updateTime, updateTime});
        return finish(200, {writeResults: [{updateTime}], commitTime: updateTime});
      }
      return finish(400, errorBody(400, 'INVALID_ARGUMENT'));
    },
    intercept(interceptor, times = 1) {
      interceptors.push({run: interceptor, times});
    },
    put(path, fields) {
      tick += 1;
      const updateTime = iso(store.clockMs + tick, tick % 1000);
      const existing = documents.get(path);
      documents.set(path, {fields, createTime: existing?.createTime ?? updateTime, updateTime});
      return updateTime;
    },
    payload(path) {
      const value = documents.get(path)?.fields.payload;
      return value !== undefined && 'stringValue' in value ? value.stringValue : null;
    },
  };
  return store;
}

export function memoryKv(): KeyValueStore & {data: Map<string, string>} {
  const data = new Map<string, string>();
  return {
    data,
    getString: (key) => data.get(key),
    setString: (key, value) => {
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
}

export interface MemoryAccess<S> extends SyncedStoreAccess<S> {
  set(change: (state: S) => S): void;
  state(): S;
  notifications: number;
}

export function memoryAccess<S>(empty: () => S): MemoryAccess<S> {
  let current = {rev: 0, state: empty()};
  const listeners = new Set<() => void>();
  const notify = (): void => {
    access.notifications += 1;
    for (const listener of [...listeners]) listener();
  };
  const access: MemoryAccess<S> = {
    notifications: 0,
    read: () => current,
    apply(state, {dirty}) {
      current = {rev: dirty ? current.rev + 1 : current.rev, state};
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset() {
      current = {rev: current.rev + 1, state: empty()};
      notify();
    },
    set(change) {
      current = {rev: current.rev + 1, state: change(current.state)};
      notify();
    },
    state: () => current.state,
  };
  return access;
}

export interface FakeTimers {
  now(): number;
  advance(ms: number): Promise<void>;
  setTimer(callback: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  pending(): number[];
  time: number;
}

export function fakeTimers(start: number): FakeTimers {
  let next = 1;
  const timers = new Map<number, {at: number; callback: () => void}>();
  const clock: FakeTimers = {
    time: start,
    now: () => clock.time,
    async advance(ms) {
      const target = clock.time + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, timer]) => timer.at <= target).sort(([, a], [, b]) => a.at - b.at)[0];
        if (due === undefined) break;
        timers.delete(due[0]);
        clock.time = Math.max(clock.time, due[1].at);
        due[1].callback();
        for (let index = 0; index < 20; index += 1) await Promise.resolve();
      }
      clock.time = target;
      for (let index = 0; index < 20; index += 1) await Promise.resolve();
    },
    setTimer(callback, ms) {
      const id = next;
      next += 1;
      timers.set(id, {at: clock.time + ms, callback});
      return id;
    },
    clearTimer(handle) {
      if (typeof handle === 'number') timers.delete(handle);
    },
    pending: () => [...timers.values()].map((timer) => timer.at - clock.time).sort((a, b) => a - b),
  };
  return clock;
}
