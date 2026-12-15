import type {LegacyIndex} from '@/core/domain/legacy/convert';
import {
  buildLegacyIndex,
  convertCollections,
  convertConsent,
  convertHistory,
  convertJournal,
  convertPreferences,
  convertWatchedMarks,
  convertWatchlist,
  journalMovieIds,
  mergeTerms,
} from '@/core/domain/legacy/convert';
import type {Resolutions} from '@/core/domain/legacy/rekey';
import type {V1History, V1Journal, V1Library} from '@/core/domain/legacy/v1Formats';
import {
  parseHistory,
  parseJournal,
  parseLibrary,
  parseLibraryTransition,
  parseLocalSettings,
  parsePrivacyChoices,
  parseRecentSearches,
  parseStampString,
  parseWatchlistItems,
  parseWatchlistState,
} from '@/core/domain/legacy/v1Formats';
import type {DiaryState, ListsState, RecentState, WatchlistState} from '@/core/domain/library';
import {LIMITS} from '@/core/domain/library';
import type {PreferencesSectionState} from '@/core/domain/preferences';
import * as diary from '@/core/domain/sync/diary';
import * as lists from '@/core/domain/sync/lists';
import * as preferences from '@/core/domain/sync/preferences';
import * as recent from '@/core/domain/sync/recent';
import * as watchlist from '@/core/domain/sync/watchlist';
import type {Codec} from '@/core/storage/json';
import {readValue, writeValue} from '@/core/storage/json';
import type {AccountStash, MigrationState, Revisioned, SyncRecord} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {V1Snapshot} from '@/core/storage/legacyV1';
import {hasV1Data, readV1Snapshot, removeRetiredV1Keys, removeV1Backup} from '@/core/storage/legacyV1';
import {emptySyncRecord} from './syncRecord';

export const V1_BACKUP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

interface SectionCodec<S> {
  empty(): S;
  encode(state: S): string;
  merge(local: S, remote: S): S;
  normalize(state: S, resolutions: Resolutions): S;
}

export interface ConvertedLibrary {
  watchlist: WatchlistState | null;
  diary: DiaryState | null;
  lists: ListsState | null;
  recent: RecentState | null;
}

interface Writer {
  readonly store: KeyValueStore;
  ok: boolean;
  write<T>(key: string, codec: Codec<T>, value: T): void;
}

function createWriter(store: KeyValueStore): Writer {
  const writer: Writer = {
    store,
    ok: true,
    write(key, codec, value) {
      if (!writeValue(store, key, codec, value)) writer.ok = false;
    },
  };
  return writer;
}

function mergeSection<S>(writer: Writer, key: string, codec: Codec<Revisioned<S>>, section: SectionCodec<S>, converted: S, resolutions: Resolutions): void {
  const existing = readValue(writer.store, key, codec);
  const current = existing?.state ?? section.empty();
  const merged = section.normalize(section.merge(current, converted), resolutions);
  if (existing !== null && section.encode(merged) === section.encode(current)) return;
  writer.write(key, codec, {rev: (existing?.rev ?? 0) + 1, state: merged});
}

function mergeOptional<S>(section: SectionCodec<S>, current: S | undefined, converted: S | null, resolutions: Resolutions): S | undefined {
  if (converted === null) return current;
  return section.normalize(section.merge(current ?? section.empty(), converted), resolutions);
}

function sameOptional<S>(section: SectionCodec<S>, a: S | undefined, b: S | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return section.encode(a) === section.encode(b);
}

function mergeDiaries(...states: (DiaryState | null)[]): DiaryState | null {
  const present = states.filter((state): state is DiaryState => state !== null);
  if (present.length === 0) return null;
  return present.reduce((a, b) => diary.merge(a, b));
}

function nonEmpty(value: string | undefined): string | null {
  return value !== undefined && value.length > 0 ? value : null;
}

function journalFor(snapshot: V1Snapshot, uid: string | null): V1Journal | null {
  if (uid === null) return null;
  const record = snapshot.journals.find((journal) => journal.uid === uid);
  return record === undefined ? null : parseJournal(record.value);
}

function libraryAccountFor(snapshot: V1Snapshot, uid: string): V1Library | null {
  const record = snapshot.libraryAccounts.find((account) => account.uid === uid);
  return record === undefined ? null : parseLibrary(record.value);
}

export function convertAccountLibrary(journal: V1Journal | null, library: V1Library | null, index: LegacyIndex): Pick<ConvertedLibrary, 'diary' | 'lists'> {
  const journalDiary = journal === null ? null : convertJournal(journal, index);
  const marks = library === null ? null : convertWatchedMarks(library, journalMovieIds(journal === null ? [] : [journal]), index);
  return {diary: mergeDiaries(journalDiary, marks), lists: library === null ? null : convertCollections(library, index)};
}

function ownerOf(snapshot: V1Snapshot): {uid: string | null; library: V1Library | null} {
  const transition = parseLibraryTransition(snapshot.values.libraryTransition);
  if (transition !== null) return {uid: transition.uid, library: parseLibrary(transition.state)};
  const uid = nonEmpty(snapshot.values.libraryUid) ?? nonEmpty(snapshot.values.linkedUid);
  return {uid, library: parseLibrary(snapshot.values.library)};
}

function convertOwner(snapshot: V1Snapshot, ownerUid: string | null, library: V1Library | null, history: V1History | null, index: LegacyIndex): ConvertedLibrary {
  const items = parseWatchlistItems(snapshot.values.watchlistItems);
  const marks = parseWatchlistState(snapshot.values.watchlistMarks);
  const watchlistState = items === null && marks === null ? null : convertWatchlist({items: items ?? [], marks: marks?.marks ?? {}}, index);
  const account = convertAccountLibrary(journalFor(snapshot, ownerUid), library, index);
  return {
    watchlist: watchlistState,
    diary: account.diary,
    lists: account.lists,
    recent: history === null ? null : convertHistory(history, index),
  };
}

function migratePreferences(writer: Writer, snapshot: V1Snapshot): void {
  const values = snapshot.values;
  const parsed = parseLocalSettings({
    theme: values.theme,
    watchRegion: values.watchRegion,
    streamingServices: values.streamingServices,
    historyPaused: values.historyPaused,
    playback: values.playback,
  });
  if (Object.keys(parsed).length === 0) return;
  const converted: PreferencesSectionState = convertPreferences(parsed, parseStampString(values.preferencesUpdatedAt) ?? 1);
  const existing = readValue(writer.store, KEYS.prefs, CODECS.prefs);
  const merged = preferences.merge(existing ?? preferences.empty(), converted);
  if (existing !== null && preferences.encode(merged) === preferences.encode(existing)) return;
  writer.write(KEYS.prefs, CODECS.prefs, merged);
}

function migrateConsent(writer: Writer, snapshot: V1Snapshot): void {
  const choices = parsePrivacyChoices(snapshot.values.privacyChoices);
  if (choices === null || readValue(writer.store, KEYS.consent, CODECS.consent) !== null) return;
  writer.write(KEYS.consent, CODECS.consent, convertConsent(choices));
}

function migrateSearches(writer: Writer, snapshot: V1Snapshot): void {
  const terms = parseRecentSearches(snapshot.values.recentSearches);
  if (terms === null || terms.length === 0) return;
  const existing = readValue(writer.store, KEYS.recentSearches, CODECS.recentSearches);
  const merged = mergeTerms(existing?.terms ?? [], terms, LIMITS.recentSearches);
  if (existing !== null && JSON.stringify(existing.terms) === JSON.stringify(merged)) return;
  writer.write(KEYS.recentSearches, CODECS.recentSearches, {terms: merged});
}

function migrateStash(writer: Writer, uid: string, converted: Pick<ConvertedLibrary, 'diary' | 'lists'>, resolutions: Resolutions, now: number): void {
  const key = KEYS.stash(uid);
  const existing = readValue(writer.store, key, CODECS.stash);
  const nextDiary = mergeOptional(diary, existing?.diary, converted.diary, resolutions);
  const nextLists = mergeOptional(lists, existing?.lists, converted.lists, resolutions);
  if (existing !== null && sameOptional(diary, existing.diary, nextDiary) && sameOptional(lists, existing.lists, nextLists)) return;
  if (existing === null && nextDiary === undefined && nextLists === undefined) return;
  const stash: AccountStash = {...(existing ?? {}), savedAt: existing?.savedAt ?? now};
  if (nextDiary !== undefined) stash.diary = nextDiary;
  if (nextLists !== undefined) stash.lists = nextLists;
  writer.write(key, CODECS.stash, stash);
}

function markDeleted(writer: Writer, uid: string): void {
  const key = KEYS.syncState(uid);
  const existing = readValue(writer.store, key, CODECS.syncState);
  if (existing?.deleted === true) return;
  const record: SyncRecord = {...(existing ?? emptySyncRecord()), deleted: true};
  writer.write(key, CODECS.syncState, record);
}

export function runPhaseA(store: KeyValueStore, current: MigrationState, resolutions: Resolutions, now: number): MigrationState {
  if (current.localV1 !== 'pending') return current;
  if (!hasV1Data(store)) return {...current, localV1: 'none'};
  removeRetiredV1Keys(store);
  const snapshot = readV1Snapshot(store);
  const owner = ownerOf(snapshot);
  const watchlistItems = parseWatchlistItems(snapshot.values.watchlistItems) ?? [];
  const journals = snapshot.journals.map((record) => parseJournal(record.value)).filter((journal): journal is V1Journal => journal !== null);
  const history = parseHistory(snapshot.values.history);
  const index = buildLegacyIndex({watchlist: watchlistItems, journals, histories: history === null ? [] : [history]});
  const writer = createWriter(store);
  const deleted = new Set([...snapshot.deletedJournals, ...snapshot.deletedAccounts]);
  const others = new Set([...snapshot.journals.map((record) => record.uid), ...snapshot.libraryAccounts.map((record) => record.uid)]);
  for (const uid of [...others].sort()) {
    if (uid === owner.uid || deleted.has(uid)) continue;
    migrateStash(writer, uid, convertAccountLibrary(journalFor(snapshot, uid), libraryAccountFor(snapshot, uid), index), resolutions, now);
  }
  const converted = convertOwner(snapshot, owner.uid, owner.library, history, index);
  if (converted.watchlist !== null) mergeSection(writer, KEYS.watchlist, CODECS.watchlist, watchlist, converted.watchlist, resolutions);
  if (converted.diary !== null) mergeSection(writer, KEYS.diary, CODECS.diary, diary, converted.diary, resolutions);
  if (converted.lists !== null) mergeSection(writer, KEYS.lists, CODECS.lists, lists, converted.lists, resolutions);
  if (converted.recent !== null) mergeSection(writer, KEYS.recent, CODECS.recent, recent, converted.recent, resolutions);
  migratePreferences(writer, snapshot);
  migrateConsent(writer, snapshot);
  migrateSearches(writer, snapshot);
  if (owner.uid !== null && deleted.has(owner.uid)) markDeleted(writer, owner.uid);
  if (readValue(store, KEYS.libraryOwner, CODECS.libraryOwner) === null) writer.write(KEYS.libraryOwner, CODECS.libraryOwner, {uid: owner.uid, settled: false});
  if (!writer.ok) return current;
  return {...current, localV1: 'done', completedAt: now, v1CleanupAt: now + V1_BACKUP_DAYS * DAY_MS};
}

export function runV1Cleanup(store: KeyValueStore, current: MigrationState, now: number): MigrationState {
  if (current.localV1 !== 'done' || current.v1CleanupAt === null || now < current.v1CleanupAt) return current;
  removeV1Backup(store);
  return {...current, v1CleanupAt: null};
}
