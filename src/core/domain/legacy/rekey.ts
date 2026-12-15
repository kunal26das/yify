import type {ResolvedTitle} from '../api';
import type {EntryKey, LegacyKey} from '../keys';
import {isLegacyKey} from '../keys';
import type {DiaryEntry, DiaryState, ListItem, ListsState, RecentEntry, RecentState, TitleSnapshot, UserList, WatchlistEntry, WatchlistState} from '../library';
import {cleanSnapshot} from '../sync/snapshot';

export type Resolutions = ReadonlyMap<LegacyKey, ResolvedTitle>;

export const NO_RESOLUTIONS: Resolutions = new Map();

export function resolvedSnapshot(title: ResolvedTitle): TitleSnapshot {
  return cleanSnapshot({title: title.title, year: title.year, posterPath: title.posterPath, slug: title.slug});
}

function legacyKeys(keys: Iterable<string>): LegacyKey[] {
  const found = new Set<LegacyKey>();
  for (const key of keys) if (isLegacyKey(key)) found.add(key);
  return [...found].sort();
}

function newestTombstone(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Math.max(a, b);
}

function rekeyStamped<T extends {snapshot: TitleSnapshot}>(
  entries: Partial<Record<EntryKey, T>>,
  removed: Partial<Record<EntryKey, number>>,
  legacy: LegacyKey,
  title: ResolvedTitle,
  stampOf: (entry: T) => number,
  pick: (a: number, b: number) => number,
  withStamp: (entry: T, stamp: number, snapshot: TitleSnapshot) => T,
): {entries: Partial<Record<EntryKey, T>>; removed: Partial<Record<EntryKey, number>>} {
  if (!Object.hasOwn(entries, legacy) && !Object.hasOwn(removed, legacy)) return {entries, removed};
  const target = title.key;
  const nextEntries = {...entries};
  const nextRemoved = {...removed};
  const tombstone = newestTombstone(removed[target], removed[legacy]);
  const live = [entries[legacy], entries[target]].filter((entry): entry is T => entry !== undefined);
  delete nextEntries[legacy];
  delete nextRemoved[legacy];
  delete nextEntries[target];
  delete nextRemoved[target];
  if (live.length > 0) {
    const stamp = live.map(stampOf).reduce((a, b) => pick(a, b));
    if (tombstone === undefined || stamp > tombstone) {
      nextEntries[target] = withStamp(live[0], stamp, resolvedSnapshot(title));
      return {entries: nextEntries, removed: nextRemoved};
    }
  }
  if (tombstone !== undefined) nextRemoved[target] = tombstone;
  return {entries: nextEntries, removed: nextRemoved};
}

export function watchlistLegacyKeys(state: WatchlistState): LegacyKey[] {
  return legacyKeys([...Object.keys(state.entries), ...Object.keys(state.removed)]);
}

function hasKey(state: {entries: object; removed: object}, key: string): boolean {
  return Object.hasOwn(state.entries, key) || Object.hasOwn(state.removed, key);
}

export function rekeyWatchlist(state: WatchlistState, legacy: LegacyKey, title: ResolvedTitle): WatchlistState {
  if (!hasKey(state, legacy)) return state;
  return rekeyStamped<WatchlistEntry>(state.entries, state.removed, legacy, title, (entry) => entry.addedAt, Math.min,
    (_entry, addedAt, snapshot) => ({addedAt, snapshot}));
}

export function recentLegacyKeys(state: RecentState): LegacyKey[] {
  return legacyKeys([...Object.keys(state.entries), ...Object.keys(state.removed)]);
}

export function rekeyRecent(state: RecentState, legacy: LegacyKey, title: ResolvedTitle): RecentState {
  if (!hasKey(state, legacy)) return state;
  const next = rekeyStamped<RecentEntry>(state.entries, state.removed, legacy, title, (entry) => entry.viewedAt, Math.max,
    (_entry, viewedAt, snapshot) => ({viewedAt, snapshot}));
  return {...next, clearedAt: state.clearedAt};
}

export function diaryLegacyKeys(state: DiaryState): LegacyKey[] {
  return legacyKeys(Object.values(state.entries).map((entry) => entry.key));
}

export function rekeyDiary(state: DiaryState, legacy: LegacyKey, title: ResolvedTitle): DiaryState {
  let changed = false;
  const entries: Record<string, DiaryEntry> = {};
  const snapshot = resolvedSnapshot(title);
  for (const [id, entry] of Object.entries(state.entries)) {
    if (entry.key !== legacy) {
      entries[id] = entry;
      continue;
    }
    changed = true;
    entries[id] = entry.deletedAt > 0 ? {...entry, key: title.key} : {...entry, key: title.key, snapshot};
  }
  return changed ? {entries, clearedAt: state.clearedAt} : state;
}

export function listsLegacyKeys(state: ListsState): LegacyKey[] {
  return legacyKeys(Object.values(state.lists).flatMap((list) => Object.keys(list.items)));
}

function newerItem(a: ListItem | undefined, b: ListItem | undefined): ListItem | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  if (a.value !== b.value) return a.value ? b : a;
  return a;
}

function rekeyList(list: UserList, legacy: LegacyKey, title: ResolvedTitle): UserList {
  if (!Object.hasOwn(list.items, legacy)) return list;
  const items = {...list.items};
  const merged = newerItem(items[legacy], items[title.key]);
  delete items[legacy];
  if (merged !== undefined) items[title.key] = {...merged, snapshot: resolvedSnapshot(title)};
  return {...list, items};
}

export function rekeyLists(state: ListsState, legacy: LegacyKey, title: ResolvedTitle): ListsState {
  let changed = false;
  const lists: Record<string, UserList> = {};
  for (const [id, list] of Object.entries(state.lists)) {
    const next = rekeyList(list, legacy, title);
    if (next !== list) changed = true;
    lists[id] = next;
  }
  return changed ? {lists, clearedAt: state.clearedAt} : state;
}

export function applyResolutions<S>(
  state: S,
  resolutions: Resolutions,
  keysOf: (state: S) => LegacyKey[],
  rekey: (state: S, legacy: LegacyKey, title: ResolvedTitle) => S,
): S {
  if (resolutions.size === 0) return state;
  let next = state;
  for (const legacy of keysOf(state)) {
    const title = resolutions.get(legacy);
    if (title !== undefined) next = rekey(next, legacy, title);
  }
  return next;
}
