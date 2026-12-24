import {isWatchDate} from '@/core/domain/dates';
import type {EntryKey} from '@/core/domain/keys';
import type {DiaryEntry, DiaryState, HalfStars, TitleSnapshot} from '@/core/domain/library';
import {LIMITS} from '@/core/domain/library';
import {hasOwn} from '@/core/domain/objects';
import {DIARY_BUDGET_BYTES, empty, encodedBytes, isHalfStars, isLive, latestStamp, liveCount, liveEntries, tombstone} from '@/core/domain/sync/diary';
import {cleanSnapshot, fillSnapshot} from '@/core/domain/sync/snapshot';
import {nextStamp} from '@/core/domain/sync/stamps';
import {CODECS, KEYS} from '@/core/storage/keys';
import {clock, newRecordId} from './clock';
import {createSectionStore, keepsBudget, memoizeByState} from './sectionStore';

export interface DiaryDraft {
  key: EntryKey;
  snapshot: TitleSnapshot;
  watchedOn: string | null;
  rating: HalfStars | null;
  note: string;
  rewatch: boolean;
}

export type DiaryChange = Partial<Pick<DiaryEntry, 'watchedOn' | 'rating' | 'note' | 'rewatch'>>;

export interface WatchedSummary {
  watched: boolean;
  latest: DiaryEntry | null;
  count: number;
}

export const diaryStore = createSectionStore<DiaryState>({key: KEYS.diary, codec: CODECS.diary, empty});

export const liveDiary = memoizeByState((state: DiaryState): readonly DiaryEntry[] => liveEntries(state));

const byKey = memoizeByState((state: DiaryState): ReadonlyMap<EntryKey, DiaryEntry[]> => {
  const groups = new Map<EntryKey, DiaryEntry[]>();
  for (const entry of liveDiary(state)) {
    const group = groups.get(entry.key);
    if (group === undefined) groups.set(entry.key, [entry]);
    else group.push(entry);
  }
  return groups;
});

const NOT_WATCHED: WatchedSummary = {watched: false, latest: null, count: 0};

export function watchedSummary(state: DiaryState, key: EntryKey): WatchedSummary {
  const group = byKey(state).get(key);
  if (group === undefined || group.length === 0) return NOT_WATCHED;
  return {watched: true, latest: group[0], count: group.length};
}

export const watchedKeys = memoizeByState((state: DiaryState): ReadonlySet<EntryKey> => new Set(byKey(state).keys()));

function cleanNote(note: string): string {
  return note.slice(0, LIMITS.note);
}

function validDate(value: string | null, now: number): boolean {
  return value === null || isWatchDate(value, now);
}

function validRating(value: HalfStars | null): boolean {
  return value === null || isHalfStars(value);
}

export function logDiaryEntry(draft: DiaryDraft): DiaryEntry | 'full' | 'invalid' {
  const now = clock.now();
  if (!validDate(draft.watchedOn, now) || !validRating(draft.rating) || typeof draft.note !== 'string') return 'invalid';
  let result: DiaryEntry | 'full' = 'full';
  diaryStore.mutate((state) => {
    if (liveCount(state) >= LIMITS.diary) return state;
    const stamp = nextStamp(now, latestStamp(state));
    const entry: DiaryEntry = {
      id: newRecordId('d', stamp),
      key: draft.key,
      snapshot: cleanSnapshot(draft.snapshot),
      watchedOn: draft.watchedOn,
      rating: draft.rating,
      note: cleanNote(draft.note),
      rewatch: draft.rewatch,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: 0,
    };
    const next: DiaryState = {entries: {...state.entries, [entry.id]: entry}, clearedAt: state.clearedAt};
    if (encodedBytes(next) > DIARY_BUDGET_BYTES) return state;
    result = entry;
    return next;
  });
  return result;
}

export function updateDiaryEntry(id: string, change: DiaryChange): DiaryEntry | null {
  const now = clock.now();
  if (change.watchedOn !== undefined && !validDate(change.watchedOn, now)) return null;
  if (change.rating !== undefined && !validRating(change.rating)) return null;
  let result: DiaryEntry | null = null;
  diaryStore.mutate((state) => {
    const current = hasOwn(state.entries, id) ? state.entries[id] : undefined;
    if (current === undefined || !isLive(current, state.clearedAt)) return state;
    const entry: DiaryEntry = {
      ...current,
      watchedOn: change.watchedOn !== undefined ? change.watchedOn : current.watchedOn,
      rating: change.rating !== undefined ? change.rating : current.rating,
      note: change.note !== undefined ? cleanNote(change.note) : current.note,
      rewatch: change.rewatch ?? current.rewatch,
      updatedAt: nextStamp(now, latestStamp(state)),
    };
    const next: DiaryState = {entries: {...state.entries, [id]: entry}, clearedAt: state.clearedAt};
    if (encodedBytes(next) > DIARY_BUDGET_BYTES) return state;
    result = entry;
    return next;
  });
  return result;
}

export function removeDiaryEntry(id: string): DiaryEntry | null {
  let removed: DiaryEntry | null = null;
  diaryStore.mutate((state) => {
    const current = hasOwn(state.entries, id) ? state.entries[id] : undefined;
    if (current === undefined || !isLive(current, state.clearedAt)) return state;
    removed = current;
    return {entries: {...state.entries, [id]: tombstone(current, nextStamp(clock.now(), latestStamp(state)))}, clearedAt: state.clearedAt};
  });
  return removed;
}

export function restoreDiaryEntry(entry: DiaryEntry): DiaryEntry | null {
  let restored: DiaryEntry | null = null;
  diaryStore.mutate((state) => {
    const current = hasOwn(state.entries, entry.id) ? state.entries[entry.id] : undefined;
    if (current !== undefined && isLive(current, state.clearedAt)) return state;
    const stamp = nextStamp(clock.now(), latestStamp(state));
    const next: DiaryEntry = {...entry, snapshot: cleanSnapshot(entry.snapshot), note: cleanNote(entry.note), updatedAt: stamp, deletedAt: 0};
    restored = next;
    return {entries: {...state.entries, [entry.id]: next}, clearedAt: state.clearedAt};
  });
  return restored;
}

export function fillDiarySnapshots(key: EntryKey, fresh: TitleSnapshot): void {
  diaryStore.mutate((state) => {
    let entries: Record<string, DiaryEntry> | null = null;
    for (const entry of byKey(state).get(key) ?? []) {
      const snapshot = fillSnapshot(entry.snapshot, fresh);
      if (snapshot === entry.snapshot) continue;
      entries ??= {...state.entries};
      entries[entry.id] = {...entry, snapshot};
    }
    if (entries === null) return state;
    const next = {entries, clearedAt: state.clearedAt};
    return keepsBudget(next, state, encodedBytes, DIARY_BUDGET_BYTES) ? next : state;
  });
}
