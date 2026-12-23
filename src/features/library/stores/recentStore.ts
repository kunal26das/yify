import type {EntryKey} from '@/core/domain/keys';
import type {RecentEntry, RecentState, TitleSnapshot} from '@/core/domain/library';
import {utf8Bytes} from '@/core/domain/sync/canonical';
import type {KeyedRecentEntry} from '@/core/domain/sync/recent';
import {clear, empty, encode, latestStamp, liveEntries, prune, record, RECENT_BUDGET_BYTES, remove} from '@/core/domain/sync/recent';
import {cleanSnapshot, fillSnapshot} from '@/core/domain/sync/snapshot';
import {nextStamp} from '@/core/domain/sync/stamps';
import {CODECS, KEYS} from '@/core/storage/keys';
import {clock} from './clock';
import {createSectionStore, keepsBudget, memoizeByState} from './sectionStore';

export const recentStore = createSectionStore<RecentState>({key: KEYS.recent, codec: CODECS.recent, empty});

export const liveRecent = memoizeByState((state: RecentState): readonly KeyedRecentEntry[] => liveEntries(state));

function trimToBudget(state: RecentState, stamp: number): RecentState {
  if (utf8Bytes(encode(state)) <= RECENT_BUDGET_BYTES) return state;
  const entries = {...state.entries};
  const removed = {...state.removed};
  const ordered = liveEntries(state);
  let next: RecentState = state;
  for (let index = ordered.length - 1; index > 0; index -= 1) {
    const oldest = ordered[index];
    delete entries[oldest.key];
    removed[oldest.key] = stamp;
    next = {entries: {...entries}, removed: {...removed}, clearedAt: state.clearedAt};
    if (utf8Bytes(encode(next)) <= RECENT_BUDGET_BYTES) break;
  }
  return next;
}

export function recordRecentView(key: EntryKey, snapshot: TitleSnapshot): void {
  recentStore.mutate((state) => {
    const now = clock.now();
    const next = prune(record(state, key, snapshot, now), now);
    return trimToBudget(next, next.entries[key]?.viewedAt ?? nextStamp(now, latestStamp(state)));
  });
}

export function removeRecentKey(key: EntryKey): RecentEntry | null {
  let removed: RecentEntry | null = null;
  recentStore.mutate((state) => {
    const current = state.entries[key];
    if (current === undefined) return state;
    removed = current;
    return remove(state, key, clock.now());
  });
  return removed;
}

export function restoreRecentKey(key: EntryKey, entry: RecentEntry): void {
  recentStore.mutate((state) => {
    if (state.entries[key] !== undefined) return state;
    const stamp = nextStamp(clock.now(), latestStamp(state));
    const removed = {...state.removed};
    delete removed[key];
    return trimToBudget({entries: {...state.entries, [key]: {viewedAt: stamp, snapshot: cleanSnapshot(entry.snapshot)}}, removed, clearedAt: state.clearedAt}, stamp);
  });
}

export function clearRecentState(): RecentState {
  const previous = recentStore.state();
  recentStore.mutate((state) => (Object.keys(state.entries).length === 0 ? state : clear(state, clock.now())));
  return previous;
}

export function restoreRecentSnapshot(previous: RecentState): void {
  recentStore.mutate((state) => {
    const missing = liveEntries(previous).filter((entry) => state.entries[entry.key] === undefined).reverse();
    if (missing.length === 0) return state;
    let stamp = nextStamp(clock.now(), latestStamp(state)) - 1;
    const entries = {...state.entries};
    const removed = {...state.removed};
    for (const entry of missing) {
      stamp += 1;
      entries[entry.key] = {viewedAt: stamp, snapshot: cleanSnapshot(entry.snapshot)};
      delete removed[entry.key];
    }
    return trimToBudget({entries, removed, clearedAt: state.clearedAt}, stamp);
  });
}

function payloadBytes(state: RecentState): number {
  return utf8Bytes(encode(state));
}

export function fillRecentSnapshot(key: EntryKey, fresh: TitleSnapshot): void {
  recentStore.mutate((state) => {
    const entry = state.entries[key];
    if (entry === undefined) return state;
    const snapshot = fillSnapshot(entry.snapshot, fresh);
    if (snapshot === entry.snapshot) return state;
    const next = {entries: {...state.entries, [key]: {viewedAt: entry.viewedAt, snapshot}}, removed: state.removed, clearedAt: state.clearedAt};
    return keepsBudget(next, state, payloadBytes, RECENT_BUDGET_BYTES) ? next : state;
  });
}
