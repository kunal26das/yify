import type {EntryKey} from '../keys';
import {isEntryKey} from '../keys';
import type {RecentEntry, RecentState, TitleSnapshot} from '../library';
import {LIMITS} from '../library';
import {asRecord, canonicalJson, compareText, readSectionPayload, utf8Bytes} from './canonical';
import {clampStamp, clampStamps} from './clamp';
import {cleanSnapshot, decodeSnapshot, joinSnapshots} from './snapshot';
import {isStamp, maxOf, nextStamp, stampOr} from './stamps';
import {fitSnapshots} from './trim';

export const RECENT_SCHEMA = 2;
export const RECENT_BUDGET_BYTES = 150_000;

export type KeyedRecentEntry = RecentEntry & {key: EntryKey};

export function empty(): RecentState {
  return {entries: {}, removed: {}, clearedAt: 0};
}

function decodeEntry(value: unknown): RecentEntry | null {
  const data = asRecord(value);
  if (data === null || !isStamp(data.viewedAt)) return null;
  const snapshot = decodeSnapshot(data.snapshot);
  return snapshot === null ? null : {viewedAt: data.viewedAt, snapshot};
}

export function decodeState(value: unknown): RecentState {
  const data = asRecord(value) ?? {};
  const entries: Partial<Record<EntryKey, RecentEntry>> = {};
  const removed: Partial<Record<EntryKey, number>> = {};
  for (const [key, item] of Object.entries(asRecord(data.entries) ?? {})) {
    if (!isEntryKey(key)) continue;
    const entry = decodeEntry(item);
    if (entry !== null) entries[key] = entry;
  }
  for (const [key, item] of Object.entries(asRecord(data.removed) ?? {})) {
    if (isEntryKey(key) && isStamp(item)) removed[key] = item;
  }
  return merge({entries, removed, clearedAt: stampOr(data.clearedAt, 0)}, empty());
}

export function decode(payload: string): RecentState | null {
  const data = readSectionPayload(payload, RECENT_SCHEMA);
  return data === null ? null : decodeState(data);
}

function encodeAll(state: RecentState): string {
  return canonicalJson({clearedAt: state.clearedAt, entries: state.entries, removed: state.removed, v: RECENT_SCHEMA});
}

export function fit(state: RecentState, budgetBytes: number = RECENT_BUDGET_BYTES): RecentState {
  const ordered = liveEntries(state);
  const kept = fitSnapshots(ordered.map((entry) => entry.snapshot), budgetBytes, utf8Bytes(encodeAll(state)));
  let entries: Partial<Record<EntryKey, RecentEntry>> | null = null;
  for (let index = 0; index < ordered.length; index += 1) {
    const entry = ordered[index];
    if (kept[index] === entry.snapshot) continue;
    entries ??= {...state.entries};
    entries[entry.key] = {viewedAt: entry.viewedAt, snapshot: kept[index]};
  }
  return entries === null ? state : {entries, removed: state.removed, clearedAt: state.clearedAt};
}

export function encode(state: RecentState): string {
  return encodeAll(fit(state));
}

export function same(a: RecentState, b: RecentState): boolean {
  return a === b || encodeAll(a) === encodeAll(b);
}

function newerEntry(a: RecentEntry | undefined, b: RecentEntry | undefined): RecentEntry | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (a.viewedAt !== b.viewedAt) return a.viewedAt > b.viewedAt ? a : b;
  const snapshot = joinSnapshots(a.snapshot, b.snapshot);
  if (snapshot === a.snapshot) return a;
  return snapshot === b.snapshot ? b : {viewedAt: a.viewedAt, snapshot};
}

function newerTombstone(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Math.max(a, b);
}

export function merge(local: RecentState, remote: RecentState): RecentState {
  const clearedAt = Math.max(local.clearedAt, remote.clearedAt);
  const keys = new Set<EntryKey>([
    ...(Object.keys(local.entries) as EntryKey[]),
    ...(Object.keys(local.removed) as EntryKey[]),
    ...(Object.keys(remote.entries) as EntryKey[]),
    ...(Object.keys(remote.removed) as EntryKey[]),
  ]);
  const entries: Partial<Record<EntryKey, RecentEntry>> = {};
  const removed: Partial<Record<EntryKey, number>> = {};
  for (const key of [...keys].sort()) {
    const entry = newerEntry(local.entries[key], remote.entries[key]);
    const tombstone = newerTombstone(local.removed[key], remote.removed[key]);
    const floor = Math.max(clearedAt, tombstone ?? 0);
    if (entry !== undefined && entry.viewedAt > floor) entries[key] = entry;
    else if (tombstone !== undefined && tombstone > clearedAt) removed[key] = tombstone;
  }
  return {entries, removed, clearedAt};
}

export function clamp(state: RecentState, ceiling: number): RecentState {
  const entries: Partial<Record<EntryKey, RecentEntry>> = {};
  for (const key of Object.keys(state.entries) as EntryKey[]) {
    const entry = state.entries[key];
    if (entry !== undefined) entries[key] = {...entry, viewedAt: clampStamp(entry.viewedAt, ceiling)};
  }
  return merge({entries, removed: clampStamps(state.removed, ceiling), clearedAt: clampStamp(state.clearedAt, ceiling)}, empty());
}

export function normalize(state: RecentState): RecentState {
  return state;
}

export function prune(state: RecentState, now: number): RecentState {
  const removed: Partial<Record<EntryKey, number>> = {};
  let changed = false;
  for (const key of Object.keys(state.removed) as EntryKey[]) {
    const at = state.removed[key];
    if (at === undefined) continue;
    if (now - at > LIMITS.tombstoneHorizonMs) changed = true;
    else removed[key] = at;
  }
  return changed ? {...state, removed} : state;
}

export function latestStamp(state: RecentState): number {
  return Math.max(state.clearedAt, maxOf(Object.values(state.entries).map((entry) => entry?.viewedAt)), maxOf(Object.values(state.removed)));
}

export function liveEntries(state: RecentState): KeyedRecentEntry[] {
  const entries: KeyedRecentEntry[] = [];
  for (const key of Object.keys(state.entries) as EntryKey[]) {
    const entry = state.entries[key];
    if (entry !== undefined) entries.push({key, viewedAt: entry.viewedAt, snapshot: entry.snapshot});
  }
  return entries.sort((a, b) => b.viewedAt - a.viewedAt || compareText(a.key, b.key));
}

export function record(state: RecentState, key: EntryKey, snapshot: TitleSnapshot, now: number): RecentState {
  const stamp = nextStamp(now, latestStamp(state));
  const entries: Partial<Record<EntryKey, RecentEntry>> = {...state.entries, [key]: {viewedAt: stamp, snapshot: cleanSnapshot(snapshot)}};
  const removed: Partial<Record<EntryKey, number>> = {...state.removed};
  delete removed[key];
  const ordered = liveEntries({entries, removed, clearedAt: state.clearedAt});
  for (const stale of ordered.slice(LIMITS.recent)) {
    delete entries[stale.key];
    removed[stale.key] = stamp;
  }
  return {entries, removed, clearedAt: state.clearedAt};
}

export function remove(state: RecentState, key: EntryKey, now: number): RecentState {
  if (state.entries[key] === undefined) return state;
  const entries = {...state.entries};
  delete entries[key];
  return {entries, removed: {...state.removed, [key]: nextStamp(now, latestStamp(state))}, clearedAt: state.clearedAt};
}

export function clear(state: RecentState, now: number): RecentState {
  return {entries: {}, removed: {}, clearedAt: nextStamp(now, latestStamp(state))};
}
