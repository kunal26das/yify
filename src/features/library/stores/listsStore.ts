import type {EntryKey} from '@/core/domain/keys';
import type {ListItem, ListsState, TitleSnapshot, UserList} from '@/core/domain/library';
import {LIMITS} from '@/core/domain/library';
import {hasOwn} from '@/core/domain/objects';
import {
  empty,
  encodedBytes,
  isLiveList,
  isValidListName,
  latestStamp,
  listedTitleCount,
  liveItems,
  liveListCount,
  liveLists,
  LISTS_BUDGET_BYTES,
  normalizeListName,
  prune,
  recordCount,
  REMOVED_LIST_NAME,
} from '@/core/domain/sync/lists';
import {cleanSnapshot, fillSnapshot} from '@/core/domain/sync/snapshot';
import {nextStamp} from '@/core/domain/sync/stamps';
import {CODECS, KEYS} from '@/core/storage/keys';
import {clock, newRecordId} from './clock';
import {createSectionStore, keepsBudget, memoizeByState} from './sectionStore';

export type ListFailure = 'empty' | 'duplicate' | 'max';
export type ListOutcome = {ok: true; list: UserList} | {ok: false; reason: ListFailure};
export type ItemOutcome = 'changed' | 'unchanged' | 'limit' | 'missing';

export const listsStore = createSectionStore<ListsState>({key: KEYS.lists, codec: CODECS.lists, empty});

export const liveUserLists = memoizeByState((state: ListsState): readonly UserList[] => liveLists(state));

export function findLiveList(state: ListsState, id: string): UserList | null {
  const list = hasOwn(state.lists, id) ? state.lists[id] : undefined;
  return list !== undefined && isLiveList(list) ? list : null;
}

function hasDuplicateName(state: ListsState, name: string, exceptId: string | null): boolean {
  const folded = name.toLowerCase();
  return liveUserLists(state).some((list) => list.id !== exceptId && list.name.toLowerCase() === folded);
}

function withinBudget(state: ListsState): boolean {
  return encodedBytes(state) <= LISTS_BUDGET_BYTES;
}

export function atListCapacity(state: ListsState): boolean {
  return liveListCount(state) >= LIMITS.listsMax || recordCount(state) >= LIMITS.listRecords;
}

export function createUserList(name: string): ListOutcome {
  const cleaned = normalizeListName(name);
  if (!isValidListName(cleaned)) return {ok: false, reason: 'empty'};
  let outcome: ListOutcome = {ok: false, reason: 'max'};
  listsStore.mutate((state) => {
    if (hasDuplicateName(state, cleaned, null)) {
      outcome = {ok: false, reason: 'duplicate'};
      return state;
    }
    if (atListCapacity(state)) return state;
    const now = clock.now();
    const stamp = nextStamp(now, latestStamp(state));
    const list: UserList = {id: newRecordId('l', stamp), name: cleaned, createdAt: stamp, updatedAt: stamp, removedAt: 0, items: {}};
    const next = prune({lists: {...state.lists, [list.id]: list}, clearedAt: state.clearedAt}, now);
    if (!withinBudget(next)) return state;
    outcome = {ok: true, list};
    return next;
  });
  return outcome;
}

export function renameUserList(id: string, name: string): ListOutcome {
  const cleaned = normalizeListName(name);
  if (!isValidListName(cleaned)) return {ok: false, reason: 'empty'};
  let outcome: ListOutcome = {ok: false, reason: 'max'};
  listsStore.mutate((state) => {
    const current = findLiveList(state, id);
    if (current === null) return state;
    if (hasDuplicateName(state, cleaned, id)) {
      outcome = {ok: false, reason: 'duplicate'};
      return state;
    }
    if (current.name === cleaned) {
      outcome = {ok: true, list: current};
      return state;
    }
    const list: UserList = {...current, name: cleaned, updatedAt: nextStamp(clock.now(), latestStamp(state))};
    const next: ListsState = {lists: {...state.lists, [id]: list}, clearedAt: state.clearedAt};
    if (!withinBudget(next)) return state;
    outcome = {ok: true, list};
    return next;
  });
  return outcome;
}

export function removeUserList(id: string): UserList | null {
  let removed: UserList | null = null;
  listsStore.mutate((state) => {
    const current = findLiveList(state, id);
    if (current === null) return state;
    removed = current;
    const stamp = nextStamp(clock.now(), latestStamp(state));
    return {lists: {...state.lists, [id]: {...current, name: REMOVED_LIST_NAME, removedAt: stamp, items: {}}}, clearedAt: state.clearedAt};
  });
  return removed;
}

export function restoreUserList(list: UserList): UserList | null {
  let restored: UserList | null = null;
  listsStore.mutate((state) => {
    if (findLiveList(state, list.id) !== null) return state;
    const now = clock.now();
    let stamp = nextStamp(now, latestStamp(state));
    const id = newRecordId('l', stamp);
    const items: Partial<Record<EntryKey, ListItem>> = {};
    const ordered = liveItems(list).reverse();
    const created = stamp;
    for (const item of ordered) {
      stamp += 1;
      items[item.key] = {at: stamp, value: true, snapshot: cleanSnapshot(item.snapshot)};
    }
    const next: UserList = {id, name: list.name, createdAt: created, updatedAt: stamp, removedAt: 0, items};
    restored = next;
    return {lists: {...state.lists, [id]: next}, clearedAt: state.clearedAt};
  });
  return restored;
}

export function setUserListItem(id: string, key: EntryKey, snapshot: TitleSnapshot, included: boolean): ItemOutcome {
  let outcome: ItemOutcome = 'missing';
  listsStore.mutate((state) => {
    const current = findLiveList(state, id);
    if (current === null) return state;
    const existing = current.items[key];
    if ((existing?.value ?? false) === included) {
      outcome = 'unchanged';
      return state;
    }
    if (included && listedTitleCount(state) >= LIMITS.listItemsTotal) {
      outcome = 'limit';
      return state;
    }
    const now = clock.now();
    const at = nextStamp(now, latestStamp(state));
    const list: UserList = {...current, items: {...current.items, [key]: {at, value: included, snapshot: cleanSnapshot(snapshot)}}};
    const next = prune({lists: {...state.lists, [id]: list}, clearedAt: state.clearedAt}, now);
    if (included && !withinBudget(next)) {
      outcome = 'limit';
      return state;
    }
    outcome = 'changed';
    return next;
  });
  return outcome;
}

export function fillListSnapshots(key: EntryKey, fresh: TitleSnapshot): void {
  listsStore.mutate((state) => {
    let lists: Record<string, UserList> | null = null;
    for (const list of liveUserLists(state)) {
      const item = list.items[key];
      if (item === undefined || !item.value) continue;
      const snapshot = fillSnapshot(item.snapshot, fresh);
      if (snapshot === item.snapshot) continue;
      lists ??= {...state.lists};
      lists[list.id] = {...list, items: {...list.items, [key]: {at: item.at, value: true, snapshot}}};
    }
    if (lists === null) return state;
    const next = {lists, clearedAt: state.clearedAt};
    return keepsBudget(next, state, encodedBytes, LISTS_BUDGET_BYTES) ? next : state;
  });
}
