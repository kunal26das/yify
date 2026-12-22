import type {LegacySources} from '@/core/domain/legacy/convert';
import {buildLegacyIndex, convertAccountLibrary, convertHistory, convertPreferences, convertWatchlist} from '@/core/domain/legacy/convert';
import type {V1History, V1Journal, V1Movie} from '@/core/domain/legacy/v1Formats';
import {parseHistory, parseJournal, parseLibrary, parseSyncedPreferences, parseWatchlistState} from '@/core/domain/legacy/v1Formats';
import type {DiaryState, ListsState, RecentState, WatchlistState} from '@/core/domain/library';
import type {PreferencesSectionState} from '@/core/domain/preferences';
import type {MetaState} from '@/core/domain/sync/meta';
import {decode as decodeMeta, encode as encodeMeta, importCurrent, META_BUDGET_BYTES, V1_IMPORT_VERSION} from '@/core/domain/sync/meta';
import type {FirestoreDocument, FirestoreRest, Precondition} from '@/core/platform/firestore/rest';
import {booleanField, FirestoreError, integerField, stringField, V1_DOCUMENT_RESPONSE_CAP} from '@/core/platform/firestore/rest';
import type {ImportOutcome, ImportRequest, MetaSnapshot, SectionAdapter} from './engine';

export interface ImportAdapters {
  watchlist: SectionAdapter<WatchlistState>;
  diary: SectionAdapter<DiaryState>;
  lists: SectionAdapter<ListsState>;
  recent: SectionAdapter<RecentState>;
  preferences: SectionAdapter<PreferencesSectionState>;
}

export interface ImportDeps {
  rest: FirestoreRest;
  adapters: ImportAdapters;
  localSources(): LegacySources;
}

export interface ConvertedV1 {
  watchlist: WatchlistState | null;
  diary: DiaryState | null;
  lists: ListsState | null;
  recent: RecentState | null;
  preferences: PreferencesSectionState | null;
}

export function convertV1Documents(users: FirestoreDocument | null, journal: FirestoreDocument | null, local: LegacySources): ConvertedV1 {
  const fields = users?.fields ?? {};
  const watchlist = parseWatchlistState(stringField(fields, 'watchlist') ?? undefined);
  const history = parseHistory(stringField(fields, 'history') ?? undefined);
  const library = parseLibrary(stringField(fields, 'library') ?? undefined);
  const preferences = parseSyncedPreferences(stringField(fields, 'preferences') ?? undefined);
  const journalData = journal === null ? null : parseJournal(stringField(journal.fields, 'payload') ?? undefined);
  const watchlistItems: V1Movie[] = [...(local.watchlist ?? []), ...(watchlist?.items ?? [])];
  const journals: V1Journal[] = [...(local.journals ?? []), ...(journalData === null ? [] : [journalData])];
  const histories: V1History[] = [...(local.histories ?? []), ...(history === null ? [] : [history])];
  const index = buildLegacyIndex({watchlist: watchlistItems, journals, histories});
  const account = convertAccountLibrary(journalData, library, index);
  return {
    watchlist: watchlist === null ? null : convertWatchlist(watchlist, index),
    diary: account.diary,
    lists: account.lists,
    recent: history === null ? null : convertHistory(history, index),
    preferences: preferences === null || Object.keys(preferences).length === 0 ? null : convertPreferences(preferences, integerField(fields, 'preferencesUpdatedAt') ?? 1),
  };
}

function mergeInto<S>(adapter: SectionAdapter<S>, converted: S | null): boolean {
  if (converted === null) return false;
  const local = adapter.read().state;
  const merged = adapter.normalize(adapter.merge(local, converted));
  if (adapter.encode(merged) === adapter.encode(local)) return false;
  adapter.apply(merged, {dirty: true});
  return true;
}

export function mergeConverted(adapters: ImportAdapters, converted: ConvertedV1): number {
  let changed = 0;
  if (mergeInto(adapters.watchlist, converted.watchlist)) changed += 1;
  if (mergeInto(adapters.diary, converted.diary)) changed += 1;
  if (mergeInto(adapters.lists, converted.lists)) changed += 1;
  if (mergeInto(adapters.recent, converted.recent)) changed += 1;
  if (mergeInto(adapters.preferences, converted.preferences)) changed += 1;
  return changed;
}

async function commitMeta(deps: ImportDeps, request: ImportRequest, state: MetaState): Promise<MetaSnapshot> {
  const payload = encodeMeta(state);
  let precondition: Precondition = request.meta === null ? {exists: false} : {updateTime: request.meta.updateTime};
  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await request.authed((token) => deps.rest.commitSection(request.uid, 'meta', token, payload, precondition));
      return {state, updateTime: result.updateTime};
    } catch (error) {
      if (!(error instanceof FirestoreError) || error.failure !== 'conflict' || attempt >= 3) throw error;
      const document = await request.authed((token) => deps.rest.getSection(request.uid, 'meta', token, META_BUDGET_BYTES));
      const remote = document === null || document.payload === null ? null : decodeMeta(document.payload);
      if (document !== null && remote !== null && importCurrent(remote) && request.meta === null) return {state: remote, updateTime: document.updateTime};
      precondition = document === null ? {exists: false} : {updateTime: document.updateTime};
    }
  }
}

export async function importV1(deps: ImportDeps, request: ImportRequest): Promise<ImportOutcome> {
  const users = await request.authed((token) => deps.rest.getDocument(`users/${request.uid}`, token, {cap: V1_DOCUMENT_RESPONSE_CAP}));
  const journal = await request.authed((token) => deps.rest.getDocument(`journals/${request.uid}`, token, {cap: V1_DOCUMENT_RESPONSE_CAP}));
  request.checkpoint();
  if (journal !== null && booleanField(journal.fields, 'deleting') === true) return {kind: 'deleted'};
  const converted = convertV1Documents(users, journal, deps.localSources());
  request.applying(() => mergeConverted(deps.adapters, converted));
  const state: MetaState = {
    v1Import: {at: request.now, version: V1_IMPORT_VERSION, usersUpdateTime: users?.updateTime ?? null, journalUpdateTime: journal?.updateTime ?? null},
  };
  const meta = await commitMeta(deps, request, state);
  return {kind: 'imported', meta};
}
