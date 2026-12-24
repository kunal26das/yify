import {useCallback} from 'react';
import type {EntryKey} from '@/core/domain/keys';
import type {ListsState, TitleSnapshot, UserList} from '@/core/domain/library';
import {LIMITS} from '@/core/domain/library';
import {liveListCount} from '@/core/domain/sync/lists';
import type {Revisioned} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {LIMIT_COPY} from '../copy';
import {createUserList, findLiveList, liveUserLists, listsStore, removeUserList, renameUserList, restoreUserList, setUserListItem} from '../stores/listsStore';

export type ListResult = {ok: true; list: UserList} | {ok: false; reason: 'empty' | 'duplicate' | 'max'};

function selectCount(record: Revisioned<ListsState>): number {
  return liveListCount(record.state);
}

function reportMax(): void {
  const atMaximum = liveListCount(listsStore.state()) >= LIMITS.listsMax;
  showSnackbar({message: atMaximum ? LIMIT_COPY.listsMax : LIMIT_COPY.listLimit});
}

export function useLists<T>(select: (lists: readonly UserList[]) => T, equals?: (a: T, b: T) => boolean): T {
  const derive = useCallback((record: Revisioned<ListsState>) => select(liveUserLists(record.state)), [select]);
  return useStore(listsStore.store, derive, equals);
}

export function useList(id: string): UserList | null {
  const derive = useCallback((record: Revisioned<ListsState>) => findLiveList(record.state, id), [id]);
  return useStore(listsStore.store, derive);
}

export function useCustomListCount(): number {
  return useStore(listsStore.store, selectCount);
}

export function createList(name: string): ListResult {
  const result = createUserList(name);
  if (!result.ok && result.reason === 'max') reportMax();
  return result;
}

export function renameList(id: string, name: string): ListResult {
  const result = renameUserList(id, name);
  if (!result.ok && result.reason === 'max') reportMax();
  return result;
}

export function removeList(id: string): UserList | null {
  return removeUserList(id);
}

export function restoreList(list: UserList): void {
  restoreUserList(list);
}

export function setListItem(id: string, key: EntryKey, snapshot: TitleSnapshot, included: boolean): void {
  if (setUserListItem(id, key, snapshot, included) === 'limit') showSnackbar({message: LIMIT_COPY.listLimit});
}
