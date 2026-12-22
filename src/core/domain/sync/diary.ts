import {isLocalDate} from '../dates';
import type {EntryKey} from '../keys';
import {isEntryKey, isLegacyKey} from '../keys';
import type {DiaryEntry, DiaryState, HalfStars} from '../library';
import {LIMITS} from '../library';
import type {Resolutions} from '../legacy/rekey';
import {applyResolutions, diaryLegacyKeys, rekeyDiary} from '../legacy/rekey';
import {asRecord, canonicalJson, compareText, postersToDrop, readSectionPayload, utf8Bytes} from './canonical';
import {clampStamp} from './clamp';
import {decodeSnapshot, removedSnapshot} from './snapshot';
import {isStamp, maxOf, stampOr} from './stamps';

export const DIARY_SCHEMA = 2;
export const DIARY_BUDGET_BYTES = 800_000;
export const DIARY_ID = /^[A-Za-z0-9_-]{1,100}$/;
export const WATCHED_MARK_PREFIX = 'w1_';

const RESERVED_IDS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export function empty(): DiaryState {
  return {entries: {}, clearedAt: 0};
}

export function isDiaryId(value: unknown): value is string {
  return typeof value === 'string' && DIARY_ID.test(value) && !RESERVED_IDS.has(value);
}

export function isHalfStars(value: unknown): value is HalfStars {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10;
}

export function revision(entry: DiaryEntry): number {
  return Math.max(entry.updatedAt, entry.deletedAt);
}

export function tombstone(entry: DiaryEntry, deletedAt: number): DiaryEntry {
  return {
    id: entry.id,
    key: entry.key,
    snapshot: removedSnapshot(),
    watchedOn: null,
    rating: null,
    note: '',
    rewatch: false,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    deletedAt,
  };
}

function decodeEntry(id: string, value: unknown): DiaryEntry | null {
  const data = asRecord(value);
  if (data === null || (data.id !== undefined && data.id !== id)) return null;
  const {key, watchedOn, rating, note, rewatch, updatedAt, deletedAt} = data;
  if (typeof key !== 'string' || !isEntryKey(key)) return null;
  if (!isStamp(updatedAt) || !(deletedAt === undefined || isStamp(deletedAt))) return null;
  const created = stampOr(data.createdAt, updatedAt);
  const deleted = deletedAt ?? 0;
  const base: DiaryEntry = {
    id,
    key,
    snapshot: removedSnapshot(),
    watchedOn: null,
    rating: null,
    note: '',
    rewatch: false,
    createdAt: created,
    updatedAt,
    deletedAt: deleted,
  };
  if (deleted > 0) return base;
  const snapshot = decodeSnapshot(data.snapshot);
  if (snapshot === null) return null;
  return {
    ...base,
    snapshot,
    watchedOn: isLocalDate(watchedOn) ? watchedOn : null,
    rating: isHalfStars(rating) ? rating : null,
    note: typeof note === 'string' ? note.slice(0, LIMITS.note) : '',
    rewatch: rewatch === true,
  };
}

export function decodeState(value: unknown): DiaryState {
  const data = asRecord(value) ?? {};
  const entries: Record<string, DiaryEntry> = {};
  for (const [id, item] of Object.entries(asRecord(data.entries) ?? {})) {
    if (!isDiaryId(id)) continue;
    const entry = decodeEntry(id, item);
    if (entry !== null) entries[id] = entry;
  }
  return merge({entries, clearedAt: stampOr(data.clearedAt, 0)}, empty());
}

export function decode(payload: string): DiaryState | null {
  const data = readSectionPayload(payload, DIARY_SCHEMA);
  return data === null ? null : decodeState(data);
}

function encodeAll(state: DiaryState): string {
  return canonicalJson({clearedAt: state.clearedAt, entries: state.entries, v: DIARY_SCHEMA});
}

export function fit(state: DiaryState, budgetBytes: number = DIARY_BUDGET_BYTES): DiaryState {
  const over = utf8Bytes(encodeAll(state)) - budgetBytes;
  if (over <= 0) return state;
  const oldestFirst = Object.values(state.entries).sort((a, b) => a.updatedAt - b.updatedAt || compareText(a.id, b.id));
  const dropped = new Set([...postersToDrop(oldestFirst, over, (entry) => entry.snapshot.posterPath)].map((entry) => entry.id));
  const entries: Record<string, DiaryEntry> = {};
  for (const [id, entry] of Object.entries(state.entries)) {
    entries[id] = dropped.has(id) ? {...entry, snapshot: {...entry.snapshot, posterPath: null}} : entry;
  }
  return {entries, clearedAt: state.clearedAt};
}

export function encode(state: DiaryState): string {
  return encodeAll(fit(state));
}

export function encodedBytes(state: DiaryState): number {
  return utf8Bytes(encode(state));
}

function preferred(a: DiaryEntry, b: DiaryEntry): DiaryEntry {
  const ra = revision(a);
  const rb = revision(b);
  if (ra !== rb) return ra > rb ? a : b;
  if (a.deletedAt !== b.deletedAt) return a.deletedAt > b.deletedAt ? a : b;
  const legacyA = isLegacyKey(a.key);
  const legacyB = isLegacyKey(b.key);
  if (legacyA !== legacyB) return legacyA ? b : a;
  return compareText(canonicalJson(a), canonicalJson(b)) >= 0 ? a : b;
}

export function merge(local: DiaryState, remote: DiaryState): DiaryState {
  const clearedAt = Math.max(local.clearedAt, remote.clearedAt);
  const ids = new Set([...Object.keys(local.entries), ...Object.keys(remote.entries)]);
  const entries: Record<string, DiaryEntry> = {};
  for (const id of [...ids].sort()) {
    const mine = Object.hasOwn(local.entries, id) ? local.entries[id] : undefined;
    const theirs = Object.hasOwn(remote.entries, id) ? remote.entries[id] : undefined;
    const entry = mine === undefined ? theirs : theirs === undefined ? mine : preferred(mine, theirs);
    if (entry !== undefined && revision(entry) > clearedAt) entries[id] = entry;
  }
  return {entries, clearedAt};
}

export function clamp(state: DiaryState, ceiling: number): DiaryState {
  const entries: Record<string, DiaryEntry> = {};
  for (const [id, entry] of Object.entries(state.entries)) {
    entries[id] = {
      ...entry,
      createdAt: clampStamp(entry.createdAt, ceiling),
      updatedAt: clampStamp(entry.updatedAt, ceiling),
      deletedAt: clampStamp(entry.deletedAt, ceiling),
    };
  }
  return merge({entries, clearedAt: clampStamp(state.clearedAt, ceiling)}, empty());
}

export function isLive(entry: DiaryEntry, clearedAt: number): boolean {
  return entry.deletedAt === 0 && revision(entry) > clearedAt;
}

export function isBareWatchedMark(entry: DiaryEntry): boolean {
  return entry.id.startsWith(WATCHED_MARK_PREFIX) && entry.watchedOn === null && entry.rating === null && entry.note === '';
}

function dropDuplicatedMarks(state: DiaryState): DiaryState {
  const byKey = new Map<EntryKey, DiaryEntry[]>();
  for (const entry of Object.values(state.entries)) {
    if (!isLive(entry, state.clearedAt)) continue;
    const group = byKey.get(entry.key);
    if (group === undefined) byKey.set(entry.key, [entry]);
    else group.push(entry);
  }
  let changed = false;
  const entries = {...state.entries};
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    for (const mark of group) {
      if (!isBareWatchedMark(mark)) continue;
      const others = group.filter((other) => other.id !== mark.id);
      if (!others.some((other) => !isBareWatchedMark(other) || compareText(other.id, mark.id) < 0)) continue;
      entries[mark.id] = tombstone(mark, maxOf([mark.updatedAt, ...others.map((other) => other.updatedAt)]));
      changed = true;
    }
  }
  return changed ? {entries, clearedAt: state.clearedAt} : state;
}

export function normalize(state: DiaryState, resolutions: Resolutions): DiaryState {
  return dropDuplicatedMarks(applyResolutions(state, resolutions, diaryLegacyKeys, rekeyDiary));
}

export function latestStamp(state: DiaryState): number {
  let latest = state.clearedAt;
  for (const entry of Object.values(state.entries)) latest = Math.max(latest, entry.updatedAt, entry.deletedAt, entry.createdAt);
  return latest;
}

function newestFirst(a: DiaryEntry, b: DiaryEntry): number {
  if (a.watchedOn !== b.watchedOn) {
    if (a.watchedOn === null) return 1;
    if (b.watchedOn === null) return -1;
    return compareText(b.watchedOn, a.watchedOn);
  }
  return b.createdAt - a.createdAt || b.updatedAt - a.updatedAt || compareText(a.id, b.id);
}

export function liveEntries(state: DiaryState): DiaryEntry[] {
  return Object.values(state.entries).filter((entry) => isLive(entry, state.clearedAt)).sort(newestFirst);
}

export function liveCount(state: DiaryState): number {
  let count = 0;
  for (const entry of Object.values(state.entries)) if (isLive(entry, state.clearedAt)) count += 1;
  return count;
}
