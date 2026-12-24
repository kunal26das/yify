import type {EntryKey} from '../keys';
import {isEntryKey} from '../keys';
import type {ListItem, ListsState, TitleSnapshot, UserList} from '../library';
import {LIMITS} from '../library';
import {hasOwn} from '../objects';
import {asRecord, canonicalJson, compareText, readSectionPayload, utf8Bytes} from './canonical';
import {clampStamp} from './clamp';
import {decodeSnapshot, joinSnapshots, removedSnapshot} from './snapshot';
import {isStamp, stampOr} from './stamps';
import {fitSnapshots} from './trim';

export const LISTS_SCHEMA = 2;
export const LISTS_BUDGET_BYTES = 300_000;
export const LIST_ID = /^[A-Za-z0-9_-]{1,100}$/;
export const REMOVED_LIST_NAME = 'Removed list';
export const UNTITLED_LIST_NAME = 'Untitled list';

const RESERVED_IDS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL = /[\u0000-\u001f\u007f]/;
const CONTROL_ALL = /[\u0000-\u001f\u007f]/g;

export interface ListItemEntry extends ListItem {
  key: EntryKey;
}

export function empty(): ListsState {
  return {lists: {}, clearedAt: 0};
}

export function isListId(value: unknown): value is string {
  return typeof value === 'string' && LIST_ID.test(value) && !RESERVED_IDS.has(value);
}

export function normalizeListName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function isValidListName(name: string): boolean {
  const normalized = normalizeListName(name);
  return normalized.length > 0 && normalized.length <= LIMITS.listName && !CONTROL.test(normalized);
}

function cleanName(value: unknown): string {
  if (typeof value !== 'string') return UNTITLED_LIST_NAME;
  const name = normalizeListName(value.replace(CONTROL_ALL, ' ')).slice(0, LIMITS.listName).trim();
  return name.length > 0 ? name : UNTITLED_LIST_NAME;
}

function decodeItem(value: unknown): ListItem | null {
  const data = asRecord(value);
  if (data === null || !isStamp(data.at) || typeof data.value !== 'boolean') return null;
  const snapshot = decodeSnapshot(data.snapshot);
  if (snapshot === null) return data.value ? null : {at: data.at, value: false, snapshot: removedSnapshot()};
  return {at: data.at, value: data.value, snapshot};
}

function decodeList(id: string, value: unknown): UserList | null {
  const data = asRecord(value);
  if (data === null || (data.id !== undefined && data.id !== id)) return null;
  if (!isStamp(data.updatedAt) || !(data.removedAt === undefined || isStamp(data.removedAt))) return null;
  const items: Partial<Record<EntryKey, ListItem>> = {};
  for (const [key, item] of Object.entries(asRecord(data.items) ?? {})) {
    if (!isEntryKey(key)) continue;
    const decoded = decodeItem(item);
    if (decoded !== null) items[key] = decoded;
  }
  return {
    id,
    name: cleanName(data.name),
    createdAt: stampOr(data.createdAt, data.updatedAt),
    updatedAt: data.updatedAt,
    removedAt: data.removedAt ?? 0,
    items,
  };
}

export function decodeState(value: unknown): ListsState {
  const data = asRecord(value) ?? {};
  const lists: Record<string, UserList> = {};
  for (const [id, item] of Object.entries(asRecord(data.lists) ?? {})) {
    if (!isListId(id)) continue;
    const list = decodeList(id, item);
    if (list !== null) lists[id] = list;
  }
  return merge({lists, clearedAt: stampOr(data.clearedAt, 0)}, empty());
}

export function decode(payload: string): ListsState | null {
  const data = readSectionPayload(payload, LISTS_SCHEMA);
  return data === null ? null : decodeState(data);
}

function encodeAll(state: ListsState): string {
  return canonicalJson({clearedAt: state.clearedAt, lists: state.lists, v: LISTS_SCHEMA});
}

interface PlacedItem {
  listId: string;
  key: EntryKey;
  item: ListItem;
}

export function fit(state: ListsState, budgetBytes: number = LISTS_BUDGET_BYTES): ListsState {
  const placed: PlacedItem[] = [];
  for (const [listId, list] of Object.entries(state.lists)) {
    for (const key of Object.keys(list.items) as EntryKey[]) {
      const item = list.items[key];
      if (item !== undefined) placed.push({listId, key, item});
    }
  }
  placed.sort((a, b) => b.item.at - a.item.at || compareText(b.listId, a.listId) || compareText(b.key, a.key));
  const kept = fitSnapshots(placed.map((entry) => entry.item.snapshot), budgetBytes, utf8Bytes(encodeAll(state)));
  let lists: Record<string, UserList> | null = null;
  for (let index = 0; index < placed.length; index += 1) {
    const {listId, key, item} = placed[index];
    if (kept[index] === item.snapshot) continue;
    lists ??= {...state.lists};
    const list = lists[listId];
    lists[listId] = {...list, items: {...list.items, [key]: {...item, snapshot: kept[index]}}};
  }
  return lists === null ? state : {lists, clearedAt: state.clearedAt};
}

export function encode(state: ListsState): string {
  return encodeAll(fit(state));
}

export function same(a: ListsState, b: ListsState): boolean {
  return a === b || encodeAll(a) === encodeAll(b);
}

export function encodedBytes(state: ListsState): number {
  return utf8Bytes(encode(state));
}

function newerItem(a: ListItem | undefined, b: ListItem | undefined): ListItem | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  if (a.value !== b.value) return a.value ? b : a;
  const snapshot = joinSnapshots(a.snapshot, b.snapshot);
  if (snapshot === a.snapshot) return a;
  return snapshot === b.snapshot ? b : {at: a.at, value: a.value, snapshot};
}

function mergeItems(a: Partial<Record<EntryKey, ListItem>>, b: Partial<Record<EntryKey, ListItem>>): Partial<Record<EntryKey, ListItem>> {
  const keys = new Set<EntryKey>([...(Object.keys(a) as EntryKey[]), ...(Object.keys(b) as EntryKey[])]);
  const items: Partial<Record<EntryKey, ListItem>> = {};
  for (const key of [...keys].sort()) {
    const item = newerItem(a[key], b[key]);
    if (item !== undefined) items[key] = item;
  }
  return items;
}

function mergeList(a: UserList, b: UserList): UserList {
  const name = b.updatedAt > a.updatedAt || (b.updatedAt === a.updatedAt && b.name > a.name) ? b.name : a.name;
  const created = [a.createdAt, b.createdAt].filter((value) => value > 0);
  return {
    id: a.id,
    name,
    createdAt: created.length > 0 ? Math.min(...created) : 0,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    removedAt: Math.max(a.removedAt, b.removedAt),
    items: mergeItems(a.items, b.items),
  };
}

function settle(list: UserList, clearedAt: number): UserList | null {
  if (Math.max(list.updatedAt, list.removedAt) <= clearedAt) return null;
  if (list.removedAt > 0) return {...list, name: REMOVED_LIST_NAME, items: {}};
  const items: Partial<Record<EntryKey, ListItem>> = {};
  for (const key of Object.keys(list.items) as EntryKey[]) {
    const item = list.items[key];
    if (item !== undefined && item.at > clearedAt) items[key] = item;
  }
  return {...list, items};
}

export function merge(local: ListsState, remote: ListsState): ListsState {
  const clearedAt = Math.max(local.clearedAt, remote.clearedAt);
  const ids = new Set([...Object.keys(local.lists), ...Object.keys(remote.lists)]);
  const lists: Record<string, UserList> = {};
  for (const id of [...ids].sort()) {
    const mine = hasOwn(local.lists, id) ? local.lists[id] : undefined;
    const theirs = hasOwn(remote.lists, id) ? remote.lists[id] : undefined;
    const combined = mine === undefined ? theirs : theirs === undefined ? mine : mergeList(mine, theirs);
    const settled = combined === undefined ? null : settle(combined, clearedAt);
    if (settled !== null) lists[id] = settled;
  }
  return {lists, clearedAt};
}

export function clamp(state: ListsState, ceiling: number): ListsState {
  const lists: Record<string, UserList> = {};
  for (const [id, list] of Object.entries(state.lists)) {
    const items: Partial<Record<EntryKey, ListItem>> = {};
    for (const key of Object.keys(list.items) as EntryKey[]) {
      const item = list.items[key];
      if (item !== undefined) items[key] = {...item, at: clampStamp(item.at, ceiling)};
    }
    lists[id] = {
      ...list,
      createdAt: clampStamp(list.createdAt, ceiling),
      updatedAt: clampStamp(list.updatedAt, ceiling),
      removedAt: clampStamp(list.removedAt, ceiling),
      items,
    };
  }
  return merge({lists, clearedAt: clampStamp(state.clearedAt, ceiling)}, empty());
}

export function normalize(state: ListsState): ListsState {
  return state;
}

export function prune(state: ListsState, now: number): ListsState {
  let changed = false;
  const lists: Record<string, UserList> = {};
  for (const [id, list] of Object.entries(state.lists)) {
    if (list.removedAt > 0 && now - list.removedAt > LIMITS.tombstoneHorizonMs) {
      changed = true;
      continue;
    }
    const items: Partial<Record<EntryKey, ListItem>> = {};
    let itemsChanged = false;
    for (const key of Object.keys(list.items) as EntryKey[]) {
      const item = list.items[key];
      if (item === undefined) continue;
      if (!item.value && now - item.at > LIMITS.tombstoneHorizonMs) itemsChanged = true;
      else items[key] = item;
    }
    if (itemsChanged) changed = true;
    lists[id] = itemsChanged ? {...list, items} : list;
  }
  return changed ? {lists, clearedAt: state.clearedAt} : state;
}

export function latestStamp(state: ListsState): number {
  let latest = state.clearedAt;
  for (const list of Object.values(state.lists)) {
    latest = Math.max(latest, list.createdAt, list.updatedAt, list.removedAt);
    for (const item of Object.values(list.items)) if (item !== undefined) latest = Math.max(latest, item.at);
  }
  return latest;
}

export function isLiveList(list: UserList): boolean {
  return list.removedAt === 0;
}

export function liveLists(state: ListsState): UserList[] {
  return Object.values(state.lists).filter(isLiveList).sort((a, b) => b.updatedAt - a.updatedAt || compareText(a.id, b.id));
}

export function liveItems(list: UserList): ListItemEntry[] {
  const items: ListItemEntry[] = [];
  for (const key of Object.keys(list.items) as EntryKey[]) {
    const item = list.items[key];
    if (item !== undefined && item.value) items.push({key, at: item.at, value: true, snapshot: item.snapshot});
  }
  return items.sort((a, b) => b.at - a.at || compareText(a.key, b.key));
}

export function liveListCount(state: ListsState): number {
  let count = 0;
  for (const list of Object.values(state.lists)) if (isLiveList(list)) count += 1;
  return count;
}

export function recordCount(state: ListsState): number {
  return Object.keys(state.lists).length;
}

export function listedTitleCount(state: ListsState): number {
  let count = 0;
  for (const list of Object.values(state.lists)) {
    if (!isLiveList(list)) continue;
    for (const item of Object.values(list.items)) if (item?.value) count += 1;
  }
  return count;
}

export function itemSnapshot(list: UserList, key: EntryKey): TitleSnapshot | null {
  const item = list.items[key];
  return item !== undefined && item.value ? item.snapshot : null;
}
