import type {EntryKey} from '../keys';
import {isEntryKey} from '../keys';
import type {LibraryEntry, WatchlistEntry, WatchlistState} from '../library';
import {LIMITS} from '../library';
import {asRecord, canonicalJson, compareText, readSectionPayload, utf8Bytes} from './canonical';
import {clampStamp, clampStamps} from './clamp';
import {decodeSnapshot, joinSnapshots} from './snapshot';
import {isStamp, maxOf} from './stamps';
import {fitSnapshots} from './trim';

export const WATCHLIST_SCHEMA = 2;
export const WATCHLIST_BUDGET_BYTES = 400_000;

export function empty(): WatchlistState {
  return {entries: {}, removed: {}};
}

function decodeEntry(value: unknown): WatchlistEntry | null {
  const data = asRecord(value);
  if (data === null || !isStamp(data.addedAt)) return null;
  const snapshot = decodeSnapshot(data.snapshot);
  return snapshot === null ? null : {addedAt: data.addedAt, snapshot};
}

export function decodeState(value: unknown): WatchlistState {
  const data = asRecord(value) ?? {};
  const entries: Partial<Record<EntryKey, WatchlistEntry>> = {};
  const removed: Partial<Record<EntryKey, number>> = {};
  for (const [key, item] of Object.entries(asRecord(data.entries) ?? {})) {
    if (!isEntryKey(key)) continue;
    const entry = decodeEntry(item);
    if (entry !== null) entries[key] = entry;
  }
  for (const [key, item] of Object.entries(asRecord(data.removed) ?? {})) {
    if (isEntryKey(key) && isStamp(item)) removed[key] = item;
  }
  return merge({entries, removed}, empty());
}

export function decode(payload: string): WatchlistState | null {
  const data = readSectionPayload(payload, WATCHLIST_SCHEMA);
  return data === null ? null : decodeState(data);
}

function encodeAll(state: WatchlistState): string {
  return canonicalJson({entries: state.entries, removed: state.removed, v: WATCHLIST_SCHEMA});
}

export function fit(state: WatchlistState, budgetBytes: number = WATCHLIST_BUDGET_BYTES): WatchlistState {
  const ordered = liveEntries(state);
  const kept = fitSnapshots(ordered.map((entry) => entry.snapshot), budgetBytes, utf8Bytes(encodeAll(state)));
  let entries: Partial<Record<EntryKey, WatchlistEntry>> | null = null;
  for (let index = 0; index < ordered.length; index += 1) {
    const entry = ordered[index];
    if (kept[index] === entry.snapshot) continue;
    entries ??= {...state.entries};
    entries[entry.key] = {addedAt: entry.addedAt, snapshot: kept[index]};
  }
  return entries === null ? state : {entries, removed: state.removed};
}

export function encode(state: WatchlistState): string {
  return encodeAll(fit(state));
}

export function same(a: WatchlistState, b: WatchlistState): boolean {
  return a === b || encodeAll(a) === encodeAll(b);
}

function newerEntry(a: WatchlistEntry | undefined, b: WatchlistEntry | undefined): WatchlistEntry | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (a.addedAt !== b.addedAt) return a.addedAt > b.addedAt ? a : b;
  const snapshot = joinSnapshots(a.snapshot, b.snapshot);
  if (snapshot === a.snapshot) return a;
  return snapshot === b.snapshot ? b : {addedAt: a.addedAt, snapshot};
}

function newerTombstone(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Math.max(a, b);
}

export function merge(local: WatchlistState, remote: WatchlistState): WatchlistState {
  const keys = new Set<EntryKey>([
    ...(Object.keys(local.entries) as EntryKey[]),
    ...(Object.keys(local.removed) as EntryKey[]),
    ...(Object.keys(remote.entries) as EntryKey[]),
    ...(Object.keys(remote.removed) as EntryKey[]),
  ]);
  const entries: Partial<Record<EntryKey, WatchlistEntry>> = {};
  const removed: Partial<Record<EntryKey, number>> = {};
  for (const key of [...keys].sort()) {
    const entry = newerEntry(local.entries[key], remote.entries[key]);
    const tombstone = newerTombstone(local.removed[key], remote.removed[key]);
    if (entry !== undefined && (tombstone === undefined || entry.addedAt > tombstone)) entries[key] = entry;
    else if (tombstone !== undefined) removed[key] = tombstone;
  }
  return {entries, removed};
}

export function clamp(state: WatchlistState, ceiling: number): WatchlistState {
  const entries: Partial<Record<EntryKey, WatchlistEntry>> = {};
  for (const key of Object.keys(state.entries) as EntryKey[]) {
    const entry = state.entries[key];
    if (entry !== undefined) entries[key] = {...entry, addedAt: clampStamp(entry.addedAt, ceiling)};
  }
  return merge({entries, removed: clampStamps(state.removed, ceiling)}, empty());
}

export function normalize(state: WatchlistState): WatchlistState {
  return state;
}

export function prune(state: WatchlistState, now: number): WatchlistState {
  const removed: Partial<Record<EntryKey, number>> = {};
  let changed = false;
  for (const key of Object.keys(state.removed) as EntryKey[]) {
    const at = state.removed[key];
    if (at === undefined) continue;
    if (now - at > LIMITS.tombstoneHorizonMs) changed = true;
    else removed[key] = at;
  }
  return changed ? {entries: state.entries, removed} : state;
}

export function latestStamp(state: WatchlistState): number {
  return Math.max(maxOf(Object.values(state.entries).map((entry) => entry?.addedAt)), maxOf(Object.values(state.removed)));
}

export function liveEntries(state: WatchlistState): LibraryEntry[] {
  const entries: LibraryEntry[] = [];
  for (const key of Object.keys(state.entries) as EntryKey[]) {
    const entry = state.entries[key];
    if (entry !== undefined) entries.push({key, addedAt: entry.addedAt, snapshot: entry.snapshot});
  }
  return entries.sort((a, b) => b.addedAt - a.addedAt || compareText(a.key, b.key));
}

export function liveCount(state: WatchlistState): number {
  return Object.keys(state.entries).length;
}
