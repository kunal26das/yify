import type {EntryKey, TitleKey} from '../keys';
import {MAX_TITLE_ID} from '../keys';
import {showNumberFromDigits} from '../legacyUrls';
import type {DiaryEntry, DiaryState, ListItem, ListsState, RecentEntry, RecentState, TitleSnapshot, UserList, WatchlistEntry, WatchlistState} from '../library';
import type {Consent, PreferencesSectionState} from '../preferences';
import {DEFAULT_PREFERENCES} from '../preferences';
import {compareText} from '../sync/canonical';
import {merge as mergeDiary, tombstone, WATCHED_MARK_PREFIX} from '../sync/diary';
import {merge as mergeLists, REMOVED_LIST_NAME} from '../sync/lists';
import {zeroStamps} from '../sync/preferences';
import {merge as mergeRecent} from '../sync/recent';
import type {LegacyFacts} from '../sync/snapshot';
import {legacySnapshot} from '../sync/snapshot';
import {merge as mergeWatchlist} from '../sync/watchlist';
import type {V1History, V1Journal, V1JournalEntry, V1Library, V1Movie, V1Preferences, V1PrivacyChoices, V1Watchlist} from './v1Formats';

export interface LegacyIndexEntry {
  imdbCode?: string;
  title?: string;
  year?: number;
  posterUrl?: string;
  backdropUrl?: string;
  rating?: number;
  genres?: readonly string[];
}

export type LegacyIndex = ReadonlyMap<number, LegacyIndexEntry>;

export interface LegacySources {
  watchlist?: readonly V1Movie[];
  journals?: readonly V1Journal[];
  histories?: readonly V1History[];
}

const IMDB_CODE = /^tt\d{7,10}$/;
const MOVIE_HISTORY = /^movie:([1-9]\d{0,15})$/;
const SHOW_HISTORY = /^show:(?:tt)?(\d{1,10})$/;
const WATCHLIST_ORDER_BASE = 1000;

interface IndexData {
  imdbCode?: string | null;
  title?: string | null;
  year?: number | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  rating?: number | null;
  genres?: readonly string[];
}

function addIndex(index: Map<number, LegacyIndexEntry>, id: number, data: IndexData): void {
  const current = index.get(id) ?? {};
  const next: LegacyIndexEntry = {...current};
  if (next.imdbCode === undefined && typeof data.imdbCode === 'string' && IMDB_CODE.test(data.imdbCode)) next.imdbCode = data.imdbCode;
  if (next.title === undefined && typeof data.title === 'string' && data.title.trim().length > 0) {
    next.title = data.title.trim();
    if (typeof data.year === 'number') next.year = data.year;
  }
  if (next.posterUrl === undefined && typeof data.posterUrl === 'string') next.posterUrl = data.posterUrl;
  if (next.backdropUrl === undefined && typeof data.backdropUrl === 'string') next.backdropUrl = data.backdropUrl;
  if (next.rating === undefined && typeof data.rating === 'number') next.rating = data.rating;
  if (next.genres === undefined && data.genres !== undefined && data.genres.length > 0) next.genres = data.genres;
  index.set(id, next);
}

export function buildLegacyIndex(sources: LegacySources): LegacyIndex {
  const index = new Map<number, LegacyIndexEntry>();
  for (const item of sources.watchlist ?? []) addIndex(index, item.id, item);
  const journalEntries = (sources.journals ?? []).flatMap((journal) => Object.values(journal.entries))
    .sort((a, b) => compareText(a.id, b.id));
  for (const entry of journalEntries) addIndex(index, entry.movieId, {title: entry.title, year: entry.year, posterUrl: entry.posterUrl, genres: entry.genres});
  for (const history of sources.histories ?? []) {
    for (const entry of history.entries) {
      const match = MOVIE_HISTORY.exec(entry.key);
      if (match !== null) addIndex(index, Number(match[1]), {title: entry.title, year: entry.year, posterUrl: entry.imageUrl, rating: entry.rating});
    }
  }
  return index;
}

function legacyFacts(own: IndexData, indexed: LegacyIndexEntry | undefined): LegacyFacts {
  return {
    backdropUrl: own.backdropUrl ?? indexed?.backdropUrl ?? null,
    rating: own.rating ?? indexed?.rating ?? null,
    genres: own.genres !== undefined && own.genres.length > 0 ? own.genres : indexed?.genres ?? [],
  };
}

function validV1Id(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0 && id <= MAX_TITLE_ID;
}

export function movieKeyFor(v1Id: number): TitleKey {
  return `movie:${v1Id}`;
}

export function showKeyFor(digits: string): TitleKey | null {
  const number = showNumberFromDigits(digits);
  return number === null ? null : `tv:${number}`;
}

export function historyKey(key: string): TitleKey | null {
  const movie = MOVIE_HISTORY.exec(key);
  if (movie !== null) {
    const id = Number(movie[1]);
    return validV1Id(id) ? movieKeyFor(id) : null;
  }
  const show = SHOW_HISTORY.exec(key);
  return show === null ? null : showKeyFor(show[1]);
}

export function snapshotFor(v1Id: number, index: LegacyIndex): TitleSnapshot {
  const entry = index.get(v1Id);
  return legacySnapshot(entry?.title, entry?.year, entry?.posterUrl ?? null, legacyFacts({}, entry));
}

export function convertWatchlist(source: V1Watchlist, index: LegacyIndex): WatchlistState {
  let state: WatchlistState = {entries: {}, removed: {}};
  source.items.forEach((item, position) => {
    if (!validV1Id(item.id)) return;
    const mark = source.marks[String(item.id)];
    const addedAt = mark !== undefined && mark.at > 0 ? mark.at : WATCHLIST_ORDER_BASE + (source.items.length - position);
    const key = movieKeyFor(item.id);
    const indexed = index.get(item.id);
    const snapshot = legacySnapshot(indexed?.title ?? item.title, indexed?.year ?? item.year, item.posterUrl ?? indexed?.posterUrl ?? null, legacyFacts(item, indexed));
    const entry: WatchlistEntry = {addedAt, snapshot};
    state = mergeWatchlist(state, {entries: {[key]: entry}, removed: {}});
  });
  for (const [id, mark] of Object.entries(source.marks)) {
    const v1Id = Number(id);
    if (!mark.deleted || !validV1Id(v1Id)) continue;
    state = mergeWatchlist(state, {entries: {}, removed: {[movieKeyFor(v1Id)]: mark.at}});
  }
  return state;
}

function journalSnapshot(entry: V1JournalEntry, index: LegacyIndex): TitleSnapshot {
  const indexed = index.get(entry.movieId);
  return legacySnapshot(indexed?.title ?? entry.title, indexed?.year ?? entry.year, entry.posterUrl ?? indexed?.posterUrl ?? null, legacyFacts({genres: entry.genres}, indexed));
}

export function convertJournal(journal: V1Journal, index: LegacyIndex): DiaryState {
  const entries: Record<string, DiaryEntry> = {};
  const live = Object.values(journal.entries).filter((entry) => entry.deletedAt === 0 && validV1Id(entry.movieId))
    .sort((a, b) => compareText(a.watchedOn, b.watchedOn) || a.updatedAt - b.updatedAt || compareText(a.id, b.id));
  const firstByKey = new Set<string>();
  const rewatches = new Set<string>();
  for (const entry of live) {
    const key = movieKeyFor(entry.movieId);
    if (firstByKey.has(key)) rewatches.add(entry.id);
    else firstByKey.add(key);
  }
  for (const entry of Object.values(journal.entries)) {
    if (!validV1Id(entry.movieId)) continue;
    const base: DiaryEntry = {
      id: entry.id,
      key: movieKeyFor(entry.movieId),
      snapshot: journalSnapshot(entry, index),
      watchedOn: entry.watchedOn,
      rating: entry.rating === null ? null : (entry.rating as DiaryEntry['rating']),
      note: entry.note,
      rewatch: rewatches.has(entry.id),
      createdAt: entry.updatedAt,
      updatedAt: entry.updatedAt,
      deletedAt: 0,
    };
    entries[entry.id] = entry.deletedAt > 0 ? tombstone(base, entry.deletedAt) : base;
  }
  return mergeDiary({entries, clearedAt: journal.clearedAt}, {entries: {}, clearedAt: 0});
}

export function journalMovieIds(journals: readonly V1Journal[]): Set<number> {
  const ids = new Set<number>();
  for (const journal of journals) {
    for (const entry of Object.values(journal.entries)) if (entry.deletedAt === 0) ids.add(entry.movieId);
  }
  return ids;
}

export function convertWatchedMarks(library: V1Library, journalIds: ReadonlySet<number>, index: LegacyIndex): DiaryState {
  const entries: Record<string, DiaryEntry> = {};
  for (const [id, mark] of Object.entries(library.watched)) {
    const v1Id = Number(id);
    if (!mark.value || mark.at <= library.clearedAt || !validV1Id(v1Id) || journalIds.has(v1Id)) continue;
    const entryId = `${WATCHED_MARK_PREFIX}${v1Id}`;
    entries[entryId] = {
      id: entryId,
      key: movieKeyFor(v1Id),
      snapshot: snapshotFor(v1Id, index),
      watchedOn: null,
      rating: null,
      note: '',
      rewatch: false,
      createdAt: mark.at,
      updatedAt: mark.at,
      deletedAt: 0,
    };
  }
  return {entries, clearedAt: 0};
}

export function convertCollections(library: V1Library, index: LegacyIndex): ListsState {
  const lists: Record<string, UserList> = {};
  for (const [id, collection] of Object.entries(library.collections)) {
    const items: Partial<Record<EntryKey, ListItem>> = {};
    if (collection.removedAt === 0) {
      for (const [movieId, mark] of Object.entries(library.memberships[id] ?? {})) {
        const v1Id = Number(movieId);
        if (!validV1Id(v1Id)) continue;
        const key = movieKeyFor(v1Id);
        const next: ListItem = {at: mark.at, value: mark.value, snapshot: snapshotFor(v1Id, index)};
        const previous = items[key];
        if (previous === undefined || next.at > previous.at || (next.at === previous.at && !next.value)) items[key] = next;
      }
    }
    lists[id] = {
      id,
      name: collection.removedAt > 0 ? REMOVED_LIST_NAME : collection.name,
      createdAt: collection.updatedAt,
      updatedAt: collection.updatedAt,
      removedAt: collection.removedAt,
      items,
    };
  }
  return mergeLists({lists, clearedAt: library.clearedAt}, {lists: {}, clearedAt: 0});
}

export interface ConvertedAccount {
  diary: DiaryState | null;
  lists: ListsState | null;
}

export function convertAccountLibrary(journal: V1Journal | null, library: V1Library | null, index: LegacyIndex): ConvertedAccount {
  const journalDiary = journal === null ? null : convertJournal(journal, index);
  const marks = library === null ? null : convertWatchedMarks(library, journalMovieIds(journal === null ? [] : [journal]), index);
  const diary = journalDiary !== null && marks !== null ? mergeDiary(journalDiary, marks) : (journalDiary ?? marks);
  return {diary, lists: library === null ? null : convertCollections(library, index)};
}

export function convertHistory(history: V1History, index: LegacyIndex): RecentState {
  let state: RecentState = {entries: {}, removed: {}, clearedAt: history.clearedAt};
  for (const entry of history.entries) {
    const key = historyKey(entry.key);
    if (key === null) continue;
    const movie = MOVIE_HISTORY.exec(entry.key);
    const indexed = movie === null ? undefined : index.get(Number(movie[1]));
    const recent: RecentEntry = {
      viewedAt: entry.watchedAt,
      snapshot: legacySnapshot(indexed?.title ?? entry.title, indexed?.year ?? entry.year, entry.imageUrl ?? indexed?.posterUrl ?? null, legacyFacts({rating: entry.rating}, indexed)),
    };
    state = mergeRecent(state, {entries: {[key]: recent}, removed: {}, clearedAt: 0});
  }
  for (const [legacy, at] of Object.entries(history.removed)) {
    const key = historyKey(legacy);
    if (key !== null) state = mergeRecent(state, {entries: {}, removed: {[key]: at}, clearedAt: 0});
  }
  return state;
}

export function convertPreferences(preferences: V1Preferences, stamp: number): PreferencesSectionState {
  const state: PreferencesSectionState = {values: {...DEFAULT_PREFERENCES, services: {}}, stamps: zeroStamps()};
  if (preferences.theme !== undefined) {
    state.values.theme = preferences.theme;
    state.stamps.theme = stamp;
  }
  if (preferences.watchRegion !== undefined) {
    state.values.region = preferences.watchRegion;
    state.stamps.region = stamp;
  }
  if (preferences.streamingServices !== undefined) {
    state.values.services = {...preferences.streamingServices};
    state.stamps.services = stamp;
  }
  if (preferences.historyPaused !== undefined) {
    state.values.recentPaused = preferences.historyPaused;
    state.stamps.recentPaused = stamp;
  }
  if (preferences.trailerCaptions !== undefined) {
    state.values.trailerCaptions = preferences.trailerCaptions;
    state.stamps.trailerCaptions = stamp;
  }
  if (preferences.browseDefaults !== undefined) {
    state.values.browseDefaults = {...preferences.browseDefaults};
    state.stamps.browseDefaults = stamp;
  }
  if (preferences.alerts !== undefined) {
    state.values.alerts = {...preferences.alerts};
    state.stamps.alerts = stamp;
  }
  return state;
}

export function convertConsent(choices: V1PrivacyChoices): Consent {
  return {analytics: choices.analytics, youtube: choices.youtube, noticeVersion: choices.noticeVersion, decidedAt: choices.updatedAt};
}

export function mergeTerms(current: readonly string[], migrated: readonly string[], limit: number): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const term of [...current, ...migrated]) {
    const folded = term.toLowerCase();
    if (seen.has(folded) || term.trim().length === 0) continue;
    seen.add(folded);
    terms.push(term);
    if (terms.length === limit) break;
  }
  return terms;
}
