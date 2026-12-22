import {AuthTokenError} from '@/core/domain/account';
import {utf8Bytes} from '@/core/domain/sync/canonical';
import {isoToMs} from '@/core/domain/sync/clamp';
import type {MetaState} from '@/core/domain/sync/meta';
import {META_BUDGET_BYTES, decode as decodeMeta, importCurrent} from '@/core/domain/sync/meta';
import type {SectionRecord} from '@/core/domain/sync/record';
import {emptySectionRecord, emptySyncRecord} from '@/core/domain/sync/record';
import type {SectionName, SyncFailure, SyncStatus, SyncedStoreAccess} from '@/core/domain/sync/types';
import type {FirestoreRest, Precondition, SectionDocument} from '@/core/platform/firestore/rest';
import {FirestoreError, LIST_RESPONSE_CAP} from '@/core/platform/firestore/rest';
import {readValue, writeValue} from '@/core/storage/json';
import type {AccountStash, LibraryOwner, SyncRecord} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';

export interface SectionAdapter<S> extends SyncedStoreAccess<S> {
  name: SectionName;
  budgetBytes: number;
  encode(state: S): string;
  decode(payload: string): S | null;
  merge(local: S, remote: S): S;
  clamp(state: S, ceilingMs: number): S;
  normalize(state: S): S;
  empty(): S;
}

export type MergeOutcome = {kind: 'newer-schema'} | {kind: 'merged'; clean: boolean; rev: number};

export interface SectionHandle {
  readonly name: SectionName;
  readonly budgetBytes: number;
  rev(): number;
  snapshot(): {rev: number; payload: string};
  mergeRemote(payload: string, ceilingMs: number): MergeOutcome;
  mergeLocal(payload: unknown): boolean;
  clampLocal(ceilingMs: number): void;
  stashValue(): unknown;
  reset(): void;
  subscribe(listener: () => void): () => void;
}

export interface MetaSnapshot {
  state: MetaState;
  updateTime: string;
}

export interface ImportRequest {
  uid: string;
  now: number;
  meta: MetaSnapshot | null;
  authed<T>(call: (token: string) => Promise<T>): Promise<T>;
  checkpoint(): void;
  applying(change: () => void): void;
}

export type ImportOutcome = {kind: 'imported'; meta: MetaSnapshot} | {kind: 'deleted'};

export interface SyncEngineDeps {
  sections: readonly SectionHandle[];
  rest: FirestoreRest;
  kv: KeyValueStore;
  getToken(forceRefresh: boolean): Promise<string | null>;
  importV1(request: ImportRequest): Promise<ImportOutcome>;
  now(): number;
  random(): number;
  setTimer(callback: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  isOnline(): boolean;
}

export type SyncTrigger = 'uid' | 'start' | 'foreground' | 'online' | 'local' | 'background' | 'manual' | 'retry' | 'sign-out';

export interface V1ImportStatus {
  lastImportedAt: number | null;
  running: boolean;
}

export interface SyncEngine {
  status(): SyncStatus;
  importStatus(): V1ImportStatus;
  subscribe(listener: () => void): () => void;
  setUid(uid: string | null): void;
  trigger(trigger: SyncTrigger): Promise<void>;
  pause(): Promise<void>;
  resume(): void;
  prepareSignOut(uid: string, deadlineMs: number): Promise<void>;
  clearLocal(uid: string): void;
  markDeleted(uid: string): void;
  importAgain(): Promise<'ok' | 'failed'>;
  pending(): boolean;
  whenIdle(): Promise<void>;
  dispose(): void;
}

export const LOCAL_CHANGE_DEBOUNCE_MS = 2000;
export const FOREGROUND_MIN_INTERVAL_MS = 60_000;
export const RETRY_BASE_MS = 2000;
export const RETRY_CAP_MS = 60_000;
export const RETRY_MAX_ATTEMPTS = 6;
export const COMMIT_MAX_ATTEMPTS = 3;
export const V1_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
export const IMPORT_BACKOFF_MS: readonly number[] = [HOUR_MS, 6 * HOUR_MS, 24 * HOUR_MS];

export function retryDelay(attempt: number, random: number): number {
  return Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** attempt * (0.5 + random));
}

export function importBackoff(attempts: number): number {
  return IMPORT_BACKOFF_MS[Math.min(Math.max(attempts, 1), IMPORT_BACKOFF_MS.length) - 1];
}

export function sectionHandle<S>(adapter: SectionAdapter<S>): SectionHandle {
  return {
    name: adapter.name,
    budgetBytes: adapter.budgetBytes,
    rev: () => adapter.read().rev,
    snapshot() {
      const {rev, state} = adapter.read();
      return {rev, payload: adapter.encode(state)};
    },
    mergeRemote(payload, ceilingMs) {
      const decoded = adapter.decode(payload);
      if (decoded === null) return {kind: 'newer-schema'};
      const remote = adapter.normalize(adapter.clamp(decoded, ceilingMs));
      const local = adapter.read().state;
      const merged = adapter.normalize(adapter.merge(local, remote));
      const clean = adapter.encode(merged) === adapter.encode(remote);
      if (!clean || adapter.encode(merged) !== adapter.encode(local)) adapter.apply(merged, {dirty: !clean});
      return {kind: 'merged', clean, rev: adapter.read().rev};
    },
    mergeLocal(value) {
      if (value === undefined) return false;
      const local = adapter.read().state;
      const merged = adapter.normalize(adapter.merge(local, value as S));
      if (adapter.encode(merged) === adapter.encode(local)) return false;
      adapter.apply(merged, {dirty: true});
      return true;
    },
    clampLocal(ceilingMs) {
      const local = adapter.read().state;
      const clamped = adapter.clamp(local, ceilingMs);
      if (adapter.encode(clamped) !== adapter.encode(local)) adapter.apply(clamped, {dirty: false});
    },
    stashValue: () => adapter.read().state,
    reset: () => adapter.reset(),
    subscribe: (listener) => adapter.subscribe(listener),
  };
}

class Abandoned extends Error {
  constructor() {
    super('abandoned');
    this.name = 'Abandoned';
  }
}

class RunStop extends Error {
  readonly outcome: 'denied' | 'deleted' | 'offline' | 'server';

  constructor(outcome: 'denied' | 'deleted' | 'offline' | 'server') {
    super(outcome);
    this.name = 'RunStop';
    this.outcome = outcome;
  }
}

const STASH_FIELDS: Record<SectionName, keyof Omit<AccountStash, 'savedAt'>> = {
  watchlist: 'watchlist',
  diary: 'diary',
  lists: 'lists',
  recent: 'recent',
  preferences: 'prefs',
};

const FAILURE_ORDER: readonly SyncFailure[] = ['newer-schema', 'oversized', 'server'];

function stopFor(error: unknown): RunStop | null {
  if (error instanceof RunStop) return error;
  if (error instanceof AuthTokenError) return new RunStop(error.failure === 'network' ? 'offline' : error.failure);
  if (error instanceof FirestoreError) {
    if (error.failure === 'network' || error.failure === 'timeout') return new RunStop('offline');
    if (error.failure === 'unauthenticated' || error.failure === 'forbidden') return new RunStop('denied');
    return new RunStop('server');
  }
  return null;
}

export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const listeners = new Set<() => void>();
  let uid: string | null = null;
  let paused = false;
  let signingOut: string | null = null;
  let generation = 0;
  let running: Promise<void> | null = null;
  let rerun = false;
  let forceImport = false;
  let importResult: 'ok' | 'failed' | null = null;
  let applyingDepth = 0;
  let debounce: unknown = null;
  let retryTimer: unknown = null;
  let retryAttempt = 0;
  let lastSuccessAt: number | null = null;
  let lastRunFailed = false;
  let stashToDelete: string | null = null;
  let meta: {uid: string; snapshot: MetaSnapshot | null} | null = null;
  let status: SyncStatus = {state: 'signed-out'};
  let importStatus: V1ImportStatus = {lastImportedAt: null, running: false};

  function emit(): void {
    for (const listener of [...listeners]) listener();
  }

  function setStatus(next: SyncStatus): void {
    if (JSON.stringify(next) === JSON.stringify(status)) return;
    status = next;
    emit();
  }

  function setImportStatus(next: V1ImportStatus): void {
    if (next.lastImportedAt === importStatus.lastImportedAt && next.running === importStatus.running) return;
    importStatus = next;
    emit();
  }

  function loadRecord(account: string): SyncRecord {
    return readValue(deps.kv, KEYS.syncState(account), CODECS.syncState) ?? emptySyncRecord();
  }

  function saveRecord(account: string, record: SyncRecord): void {
    writeValue(deps.kv, KEYS.syncState(account), CODECS.syncState, record);
  }

  function readOwner(): LibraryOwner | null {
    return readValue(deps.kv, KEYS.libraryOwner, CODECS.libraryOwner);
  }

  function writeOwner(owner: LibraryOwner): void {
    writeValue(deps.kv, KEYS.libraryOwner, CODECS.libraryOwner, owner);
  }

  function applying<T>(change: () => T): T {
    applyingDepth += 1;
    try {
      return change();
    } finally {
      applyingDepth -= 1;
    }
  }

  function pendingFor(record: SyncRecord): boolean {
    return deps.sections.some((section) => section.rev() > record.sections[section.name].syncedRev);
  }

  function isPending(): boolean {
    return uid !== null && pendingFor(loadRecord(uid));
  }

  function baseStatus(record: SyncRecord): {lastSyncedAt: number | null; pending: boolean} {
    return {lastSyncedAt: record.lastSyncedAt, pending: pendingFor(record)};
  }

  function refreshPending(): void {
    if (uid === null || status.state === 'signed-out' || status.state === 'deleted') return;
    const pending = isPending();
    if (status.pending === pending) return;
    setStatus({...status, pending});
  }

  function cancelTimers(): void {
    if (debounce !== null) deps.clearTimer(debounce);
    if (retryTimer !== null) deps.clearTimer(retryTimer);
    debounce = null;
    retryTimer = null;
  }

  function resetSectionRecords(account: string): void {
    const record = loadRecord(account);
    for (const section of deps.sections) record.sections[section.name] = emptySectionRecord();
    saveRecord(account, record);
  }

  function writeStash(account: string): void {
    const existing = readValue(deps.kv, KEYS.stash(account), CODECS.stash);
    const stash: AccountStash = {savedAt: existing?.savedAt ?? deps.now()};
    const record = loadRecord(account);
    for (const section of deps.sections) {
      const field = STASH_FIELDS[section.name];
      const previous = existing?.[field];
      if (section.rev() > record.sections[section.name].syncedRev || previous !== undefined) {
        Reflect.set(stash, field, section.stashValue());
      }
    }
    writeValue(deps.kv, KEYS.stash(account), CODECS.stash, stash);
  }

  function resetSections(): void {
    applying(() => {
      for (const section of deps.sections) section.reset();
    });
  }

  function mergeStash(account: string): void {
    const stash = readValue(deps.kv, KEYS.stash(account), CODECS.stash);
    if (stash === null) return;
    applying(() => {
      for (const section of deps.sections) section.mergeLocal(stash[STASH_FIELDS[section.name]]);
    });
    stashToDelete = account;
  }

  function adopt(next: string): void {
    const owner = readOwner();
    if (owner !== null && owner.uid === next) {
      if (!owner.settled) writeOwner({uid: next, settled: true});
      mergeStash(next);
      return;
    }
    if (owner !== null && owner.uid !== null) {
      if (pendingFor(loadRecord(owner.uid))) writeStash(owner.uid);
      resetSections();
    }
    resetSectionRecords(next);
    writeOwner({uid: next, settled: true});
    mergeStash(next);
  }

  function settleSignedOut(): void {
    const owner = readOwner();
    if (owner !== null && !owner.settled) writeOwner({uid: null, settled: true});
  }

  function checkpoint(token: number, account: string): void {
    if (token !== generation || uid !== account || paused) throw new Abandoned();
  }

  function isolatedStatus(record: SyncRecord, failures: Map<SectionName, SyncFailure>): SyncStatus {
    const base = baseStatus(record);
    for (const failure of FAILURE_ORDER) {
      const sections = [...failures].filter(([, value]) => value === failure).map(([name]) => name);
      if (sections.length > 0) return {state: 'error', failure, sections, ...base};
    }
    return {state: 'idle', ...base};
  }

  function scheduleRetry(): void {
    if (retryAttempt >= RETRY_MAX_ATTEMPTS || retryTimer !== null) return;
    const delay = retryDelay(retryAttempt, deps.random());
    retryAttempt += 1;
    retryTimer = deps.setTimer(() => {
      retryTimer = null;
      void runAll('retry');
    }, delay);
  }

  async function runOnce(): Promise<void> {
    const current = uid;
    if (current === null || paused || signingOut === current) return;
    const account: string = current;
    const record = loadRecord(account);
    if (record.deleted) {
      setStatus({state: 'deleted'});
      return;
    }
    const token = generation;
    const failures = new Map<SectionName, SyncFailure>();
    let retryNeeded = false;
    setStatus({state: 'syncing', ...baseStatus(record)});
    const auth = {token: '', refreshed: false};
    const check = (): void => checkpoint(token, account);

    for (const section of deps.sections) {
      if (section.rev() < record.sections[section.name].syncedRev) record.sections[section.name] = emptySectionRecord();
    }

    async function freshToken(force: boolean): Promise<string> {
      const value = await deps.getToken(force);
      check();
      if (value === null) throw new RunStop('denied');
      return value;
    }

    async function authed<T>(call: (value: string) => Promise<T>): Promise<T> {
      if (auth.token === '') auth.token = await freshToken(false);
      for (;;) {
        try {
          const result = await call(auth.token);
          check();
          return result;
        } catch (error) {
          check();
          if (error instanceof FirestoreError && error.failure === 'unauthenticated' && !auth.refreshed) {
            auth.refreshed = true;
            auth.token = await freshToken(true);
            continue;
          }
          if (error instanceof FirestoreError && error.failure === 'unauthenticated') throw new RunStop('denied');
          if (error instanceof FirestoreError && error.failure === 'forbidden') {
            const barrier = await deps.rest.readBarrier(account, auth.token).catch(() => null);
            check();
            throw new RunStop(barrier?.deleting === true ? 'deleted' : 'denied');
          }
          throw error;
        }
      }
    }

    async function readMeta(): Promise<MetaSnapshot | null> {
      if (meta !== null && meta.uid === account) return meta.snapshot;
      const document = await authed((value) => deps.rest.getSection(account, 'meta', value, META_BUDGET_BYTES));
      let snapshot: MetaSnapshot | null = null;
      if (document !== null && document.payload !== null) {
        const state = decodeMeta(document.payload);
        if (state !== null) snapshot = {state, updateTime: document.updateTime};
      }
      meta = {uid: account, snapshot};
      return snapshot;
    }

    async function v1Changed(current: MetaSnapshot): Promise<boolean> {
      const v1 = current.state.v1Import;
      if (v1 === null) return true;
      const users = await authed((value) => deps.rest.getDocument(`users/${account}`, value, {mask: 'preferencesUpdatedAt', cap: LIST_RESPONSE_CAP}));
      const journal = await authed((value) => deps.rest.getDocument(`journals/${account}`, value, {mask: 'deleting', cap: LIST_RESPONSE_CAP}));
      const deleting = journal?.fields.deleting;
      if (deleting !== undefined && 'booleanValue' in deleting && deleting.booleanValue === true) throw new RunStop('deleted');
      return (users?.updateTime ?? null) !== v1.usersUpdateTime || (journal?.updateTime ?? null) !== v1.journalUpdateTime;
    }

    async function importStep(): Promise<void> {
      const forced = forceImport;
      forceImport = false;
      const now = deps.now();
      if (!forced && record.importPending !== null && record.importPending.nextAttemptAt > now) return;
      try {
        const current = await readMeta();
        setImportStatus({lastImportedAt: current?.state.v1Import?.at ?? null, running: false});
        let needed = forced || current === null || !importCurrent(current.state) || record.importPending !== null;
        if (!needed && current !== null && (record.v1CheckedAt === null || now - record.v1CheckedAt >= V1_CHECK_INTERVAL_MS)) {
          needed = await v1Changed(current);
          record.v1CheckedAt = deps.now();
          saveRecord(account, record);
        }
        if (!needed) {
          if (forced) importResult = 'ok';
          return;
        }
        setImportStatus({...importStatus, running: true});
        const outcome = await deps.importV1({uid: account, now: deps.now(), meta: current, authed, checkpoint: check, applying});
        check();
        if (outcome.kind === 'deleted') throw new RunStop('deleted');
        meta = {uid: account, snapshot: outcome.meta};
        record.importPending = null;
        record.v1CheckedAt = deps.now();
        saveRecord(account, record);
        importResult = 'ok';
        setImportStatus({lastImportedAt: outcome.meta.state.v1Import?.at ?? null, running: false});
      } catch (error) {
        setImportStatus({...importStatus, running: false});
        if (error instanceof Abandoned) throw error;
        if (error instanceof RunStop && error.outcome !== 'offline' && error.outcome !== 'server') throw error;
        if (forced) importResult = 'failed';
        const attempts = (record.importPending?.attempts ?? 0) + 1;
        record.importPending = {attempts, nextAttemptAt: deps.now() + importBackoff(attempts)};
        saveRecord(account, record);
      }
    }

    async function fetchSection(section: SectionHandle): Promise<SectionDocument | null | 'too-large'> {
      try {
        return await authed((value) => deps.rest.getSection(account, section.name, value, section.budgetBytes));
      } catch (error) {
        if (error instanceof FirestoreError && error.failure === 'too-large') return 'too-large';
        throw error;
      }
    }

    function absorb(section: SectionHandle, document: SectionDocument | null): boolean {
      const sectionRecord: SectionRecord = record.sections[section.name];
      if (document === null) {
        sectionRecord.remoteUpdateTime = null;
        return true;
      }
      const ceiling = isoToMs(document.updateTime) ?? deps.now();
      const payload = document.payload;
      const outcome: MergeOutcome = payload !== null && document.schema === 1
        ? applying(() => section.mergeRemote(payload, ceiling))
        : {kind: 'newer-schema'};
      if (outcome.kind === 'newer-schema') {
        failures.set(section.name, 'newer-schema');
        return false;
      }
      sectionRecord.remoteUpdateTime = document.updateTime;
      if (outcome.clean) sectionRecord.syncedRev = outcome.rev;
      return true;
    }

    async function pullStep(): Promise<void> {
      const listed = await authed((value) => deps.rest.listSections(account, value));
      for (const section of deps.sections) {
        const remoteTime = listed.get(section.name) ?? null;
        if (remoteTime === record.sections[section.name].remoteUpdateTime) continue;
        if (remoteTime === null) {
          record.sections[section.name].remoteUpdateTime = null;
          saveRecord(account, record);
          continue;
        }
        const document = await fetchSection(section);
        if (document === 'too-large') {
          failures.set(section.name, 'oversized');
          continue;
        }
        absorb(section, document);
        saveRecord(account, record);
      }
    }

    async function pushSection(section: SectionHandle): Promise<void> {
      for (let attempt = 1; ; attempt += 1) {
        const {rev, payload} = section.snapshot();
        const sectionRecord = record.sections[section.name];
        if (rev <= sectionRecord.syncedRev) return;
        if (utf8Bytes(payload) > section.budgetBytes) {
          failures.set(section.name, 'oversized');
          return;
        }
        const precondition: Precondition = sectionRecord.remoteUpdateTime === null ? {exists: false} : {updateTime: sectionRecord.remoteUpdateTime};
        try {
          const result = await authed((value) => deps.rest.commitSection(account, section.name, value, payload, precondition));
          sectionRecord.syncedRev = rev;
          sectionRecord.remoteUpdateTime = result.updateTime;
          saveRecord(account, record);
          const ceiling = isoToMs(result.commitTime);
          if (ceiling !== null) applying(() => section.clampLocal(ceiling));
          return;
        } catch (error) {
          if (!(error instanceof FirestoreError) || error.failure !== 'conflict') throw error;
          if (attempt >= COMMIT_MAX_ATTEMPTS) {
            failures.set(section.name, 'server');
            retryNeeded = true;
            return;
          }
          const document = await fetchSection(section);
          if (document === 'too-large') {
            failures.set(section.name, 'oversized');
            return;
          }
          const usable = absorb(section, document);
          saveRecord(account, record);
          if (!usable) return;
        }
      }
    }

    try {
      await importStep();
      await pullStep();
      for (const section of deps.sections) {
        if (failures.get(section.name) === 'newer-schema' || failures.get(section.name) === 'oversized') continue;
        await pushSection(section);
      }
      check();
      record.lastSyncedAt = deps.now();
      saveRecord(account, record);
      lastSuccessAt = record.lastSyncedAt;
      lastRunFailed = retryNeeded;
      if (!retryNeeded) retryAttempt = 0;
      if (stashToDelete === account && !pendingFor(record)) {
        deps.kv.remove(KEYS.stash(account));
        stashToDelete = null;
      }
      setStatus(isolatedStatus(record, failures));
      if (retryNeeded) scheduleRetry();
    } catch (error) {
      if (error instanceof Abandoned) return;
      saveRecord(account, record);
      const stop = stopFor(error);
      if (stop === null) throw error;
      lastRunFailed = true;
      if (stop.outcome === 'deleted') {
        record.deleted = true;
        saveRecord(account, record);
        cancelTimers();
        setStatus({state: 'deleted'});
        return;
      }
      setStatus({state: 'error', failure: stop.outcome, sections: [], ...baseStatus(record)});
      if (stop.outcome === 'offline' || stop.outcome === 'server') scheduleRetry();
    }
  }

  function runAll(trigger: SyncTrigger): Promise<void> {
    if (trigger !== 'retry') retryAttempt = 0;
    if (running !== null) {
      rerun = true;
      return running;
    }
    running = (async () => {
      do {
        rerun = false;
        await runOnce();
      } while (rerun && uid !== null && !paused);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  function onLocalChange(): void {
    if (applyingDepth > 0 || uid === null) return;
    refreshPending();
    if (paused) return;
    if (debounce !== null) deps.clearTimer(debounce);
    debounce = deps.setTimer(() => {
      debounce = null;
      void runAll('local');
    }, LOCAL_CHANGE_DEBOUNCE_MS);
  }

  const unsubscribers = deps.sections.map((section) => section.subscribe(onLocalChange));

  return {
    status: () => status,
    importStatus: () => importStatus,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setUid(next) {
      if (next === null) settleSignedOut();
      if (next === uid) return;
      generation += 1;
      cancelTimers();
      uid = next;
      signingOut = null;
      meta = null;
      lastSuccessAt = null;
      lastRunFailed = false;
      if (next === null) {
        setImportStatus({lastImportedAt: null, running: false});
        setStatus({state: 'signed-out'});
        return;
      }
      adopt(next);
      const record = loadRecord(next);
      setStatus(record.deleted ? {state: 'deleted'} : {state: 'idle', ...baseStatus(record)});
      void runAll('uid');
    },
    trigger(trigger) {
      if (uid === null || paused) return Promise.resolve();
      if (trigger === 'foreground' && lastSuccessAt !== null && deps.now() - lastSuccessAt <= FOREGROUND_MIN_INTERVAL_MS) return Promise.resolve();
      if (trigger === 'online' && !lastRunFailed && !isPending()) return Promise.resolve();
      if (trigger === 'background' && !isPending()) return Promise.resolve();
      return runAll(trigger);
    },
    async pause() {
      paused = true;
      generation += 1;
      cancelTimers();
      if (running !== null) await running.catch(() => undefined);
    },
    resume() {
      if (!paused) return;
      paused = false;
      void runAll('manual');
    },
    async prepareSignOut(account, deadlineMs) {
      if (uid === account && !paused) {
        let timer: unknown = null;
        const deadline = new Promise<void>((resolve) => {
          timer = deps.setTimer(resolve, deadlineMs);
        });
        await Promise.race([runAll('sign-out').catch(() => undefined), deadline]);
        if (timer !== null) deps.clearTimer(timer);
      }
      generation += 1;
      cancelTimers();
      signingOut = account;
      const owner = readOwner();
      if (owner === null || owner.uid === account) {
        if (pendingFor(loadRecord(account))) writeStash(account);
        resetSections();
      }
      writeOwner({uid: null, settled: true});
      meta = null;
    },
    clearLocal(account) {
      generation += 1;
      cancelTimers();
      const owner = readOwner();
      if (owner === null || owner.uid === account || owner.uid === null) resetSections();
      deps.kv.remove(KEYS.syncState(account));
      deps.kv.remove(KEYS.stash(account));
      writeOwner({uid: null, settled: true});
      meta = null;
      if (stashToDelete === account) stashToDelete = null;
      if (uid === account) setStatus({state: 'signed-out'});
    },
    markDeleted(account) {
      const record = loadRecord(account);
      if (!record.deleted) saveRecord(account, {...record, deleted: true});
      if (uid === account) setStatus({state: 'deleted'});
    },
    async importAgain() {
      if (uid === null || paused) return 'failed';
      importResult = null;
      forceImport = true;
      await runAll('manual');
      if (forceImport) {
        forceImport = false;
        await runAll('manual');
      }
      return importResult ?? 'failed';
    },
    pending: isPending,
    async whenIdle() {
      while (running !== null) await running.catch(() => undefined);
    },
    dispose() {
      generation += 1;
      cancelTimers();
      for (const stop of unsubscribers) stop();
      listeners.clear();
    },
  };
}
