export const FIRESTORE_TIMEOUT_MS = 15_000;
export const LIST_RESPONSE_CAP = 65_536;
export const V1_DOCUMENT_RESPONSE_CAP = 2_162_688;
export const SECTION_RESPONSE_OVERHEAD = 65_536;
export const SECTION_SCHEMA = 1;
export const EMPTY_JOURNAL_PAYLOAD = '{"version":1,"clearedAt":0,"entries":{}}';

export type FirestoreFailure = 'network' | 'timeout' | 'unauthenticated' | 'forbidden' | 'conflict' | 'server' | 'too-large' | 'invalid' | 'rejected';

export class FirestoreError extends Error {
  readonly failure: FirestoreFailure;
  readonly status: number;

  constructor(failure: FirestoreFailure, status = 0) {
    super(`firestore ${failure}`);
    this.name = 'FirestoreError';
    this.failure = failure;
    this.status = status;
  }
}

export type FirestoreValue =
  | {stringValue: string}
  | {integerValue: string}
  | {booleanValue: boolean}
  | {nullValue: null}
  | {doubleValue: number}
  | {timestampValue: string}
  | {mapValue: {fields?: Record<string, FirestoreValue>}}
  | {arrayValue: {values?: FirestoreValue[]}};

export interface FirestoreDocument {
  fields: Record<string, FirestoreValue>;
  updateTime: string;
}

export interface SectionDocument {
  payload: string | null;
  schema: number | null;
  updateTime: string;
}

export type Precondition = {updateTime: string} | {exists: false};

export interface CommitResult {
  updateTime: string;
  commitTime: string;
}

export interface Barrier {
  deleting: boolean;
  updateTime: string | null;
}

export type FetchLike = (input: string, init: {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
  cache: 'no-store';
  credentials: 'omit';
  redirect: 'error';
}) => Promise<{status: number; ok: boolean; text(): Promise<string>}>;

export interface FirestoreRest {
  readonly root: string;
  listSections(uid: string, token: string): Promise<Map<string, string>>;
  getSection(uid: string, section: string, token: string, budgetBytes: number): Promise<SectionDocument | null>;
  commitSection(uid: string, section: string, token: string, payload: string, precondition: Precondition): Promise<CommitResult>;
  getDocument(path: string, token: string, options?: {mask?: string; cap?: number}): Promise<FirestoreDocument | null>;
  readBarrier(uid: string, token: string): Promise<Barrier>;
  writeBarrier(uid: string, token: string, now: number, precondition: Precondition): Promise<CommitResult>;
  deleteDocument(path: string, token: string): Promise<void>;
}

interface RawResponse {
  status: number;
  ok: boolean;
  body: Record<string, unknown> | null;
}

const CONFLICT_STATUSES: ReadonlySet<string> = new Set(['FAILED_PRECONDITION', 'ABORTED', 'ALREADY_EXISTS']);

export function firestoreProjectId(): string {
  return process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || 'yify-2da67';
}

export function sectionResponseCap(budgetBytes: number): number {
  return 2 * budgetBytes + SECTION_RESPONSE_OVERHEAD;
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function errorStatus(body: Record<string, unknown> | null): string {
  const error = body?.error;
  if (typeof error !== 'object' || error === null) return '';
  const status: unknown = Reflect.get(error, 'status');
  return typeof status === 'string' ? status : '';
}

function failureFor(response: RawResponse): FirestoreError {
  if (response.status === 409 || response.status === 412 || CONFLICT_STATUSES.has(errorStatus(response.body))) {
    return new FirestoreError('conflict', response.status);
  }
  if (response.status === 401) return new FirestoreError('unauthenticated', 401);
  if (response.status === 403) return new FirestoreError('forbidden', 403);
  if (response.status === 413) return new FirestoreError('too-large', 413);
  if (response.status === 429 || response.status >= 500) return new FirestoreError('server', response.status);
  return new FirestoreError('rejected', response.status);
}

function asFields(value: unknown): Record<string, FirestoreValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, FirestoreValue>) : {};
}

export function stringField(fields: Record<string, FirestoreValue>, name: string): string | null {
  const value = fields[name];
  return value !== undefined && 'stringValue' in value && typeof value.stringValue === 'string' ? value.stringValue : null;
}

export function integerField(fields: Record<string, FirestoreValue>, name: string): number | null {
  const value = fields[name];
  if (value === undefined || !('integerValue' in value)) return null;
  const parsed = Number(value.integerValue);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function booleanField(fields: Record<string, FirestoreValue>, name: string): boolean | null {
  const value = fields[name];
  return value !== undefined && 'booleanValue' in value && typeof value.booleanValue === 'boolean' ? value.booleanValue : null;
}

function toDocument(body: Record<string, unknown> | null): FirestoreDocument {
  const updateTime = body?.updateTime;
  if (typeof updateTime !== 'string' || updateTime.length === 0) throw new FirestoreError('invalid');
  return {fields: asFields(body?.fields), updateTime};
}

function sectionName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const slash = name.lastIndexOf('/');
  return slash < 0 ? null : name.slice(slash + 1);
}

export function createFirestoreRest(options: {projectId?: string; fetch?: FetchLike; timeoutMs?: number; baseUrl?: string} = {}): FirestoreRest {
  const projectId = options.projectId ?? firestoreProjectId();
  const root = `projects/${projectId}/databases/(default)/documents`;
  const base = `${options.baseUrl ?? 'https://firestore.googleapis.com'}/v1/${root}`;
  const timeoutMs = options.timeoutMs ?? FIRESTORE_TIMEOUT_MS;
  const request: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));

  async function call(url: string, token: string, cap: number, init: {method?: string; body?: string} = {}): Promise<RawResponse> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const response = await request(url, {
        method: init.method ?? 'GET',
        headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json'},
        ...(init.body === undefined ? {} : {body: init.body}),
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
      });
      const raw = await response.text();
      if (raw.length > cap) throw new FirestoreError('too-large', response.status);
      let body: Record<string, unknown> | null = null;
      if (raw.length > 0) {
        try {
          const parsed: unknown = JSON.parse(raw);
          body = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
        } catch {
          if (response.ok) throw new FirestoreError('invalid', response.status);
        }
      }
      return {status: response.status, ok: response.ok, body};
    } catch (error) {
      if (error instanceof FirestoreError) throw error;
      throw new FirestoreError(timedOut ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  async function commit(token: string, write: Record<string, unknown>): Promise<CommitResult> {
    const response = await call(`${base}:commit`, token, LIST_RESPONSE_CAP, {method: 'POST', body: JSON.stringify({writes: [write]})});
    if (!response.ok) throw failureFor(response);
    const results = response.body?.writeResults;
    const first: unknown = Array.isArray(results) ? results[0] : undefined;
    const commitTime = response.body?.commitTime;
    const updateTime = typeof first === 'object' && first !== null ? Reflect.get(first, 'updateTime') : undefined;
    if (typeof commitTime !== 'string') throw new FirestoreError('invalid', response.status);
    return {updateTime: typeof updateTime === 'string' ? updateTime : commitTime, commitTime};
  }

  async function getDocument(path: string, token: string, opts: {mask?: string; cap?: number} = {}): Promise<FirestoreDocument | null> {
    const query = opts.mask === undefined ? '' : `?mask.fieldPaths=${encodeURIComponent(opts.mask)}`;
    const response = await call(`${base}/${encodePath(path)}${query}`, token, opts.cap ?? V1_DOCUMENT_RESPONSE_CAP);
    if (response.status === 404) return null;
    if (!response.ok) throw failureFor(response);
    return toDocument(response.body);
  }

  return {
    root,
    async listSections(uid, token) {
      const response = await call(`${base}/users/${encodeURIComponent(uid)}/sections?pageSize=10&mask.fieldPaths=schema`, token, LIST_RESPONSE_CAP);
      if (response.status === 404) return new Map();
      if (!response.ok) throw failureFor(response);
      const listed = new Map<string, string>();
      const documents = response.body?.documents;
      if (documents !== undefined && !Array.isArray(documents)) throw new FirestoreError('invalid', response.status);
      for (const document of documents ?? []) {
        if (typeof document !== 'object' || document === null) continue;
        const name = sectionName(Reflect.get(document, 'name'));
        const updateTime: unknown = Reflect.get(document, 'updateTime');
        if (name !== null && typeof updateTime === 'string') listed.set(name, updateTime);
      }
      return listed;
    },
    async getSection(uid, section, token, budgetBytes) {
      const document = await getDocument(`users/${uid}/sections/${section}`, token, {cap: sectionResponseCap(budgetBytes)});
      if (document === null) return null;
      return {payload: stringField(document.fields, 'payload'), schema: integerField(document.fields, 'schema'), updateTime: document.updateTime};
    },
    commitSection(uid, section, token, payload, precondition) {
      return commit(token, {
        update: {name: `${root}/users/${uid}/sections/${section}`, fields: {payload: {stringValue: payload}, schema: {integerValue: String(SECTION_SCHEMA)}}},
        currentDocument: precondition,
      });
    },
    getDocument,
    async readBarrier(uid, token) {
      const document = await getDocument(`journals/${uid}`, token, {mask: 'deleting', cap: LIST_RESPONSE_CAP});
      if (document === null) return {deleting: false, updateTime: null};
      return {deleting: booleanField(document.fields, 'deleting') === true, updateTime: document.updateTime};
    },
    writeBarrier(uid, token, now, precondition) {
      return commit(token, {
        update: {
          name: `${root}/journals/${uid}`,
          fields: {payload: {stringValue: EMPTY_JOURNAL_PAYLOAD}, updatedAt: {integerValue: String(Math.trunc(now))}, deleting: {booleanValue: true}},
        },
        currentDocument: precondition,
      });
    },
    async deleteDocument(path, token) {
      const response = await call(`${base}/${encodePath(path)}`, token, LIST_RESPONSE_CAP, {method: 'DELETE'});
      if (response.ok || response.status === 404) return;
      throw failureFor(response);
    },
  };
}
