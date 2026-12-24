import type {AlertPreferences} from '../alerts';
import {DEFAULT_ALERT_PREFERENCES, isAlertHour, isAlertRating} from '../alerts';
import {isSafeImageUrl, MAX_IMAGE_URL_LENGTH} from '../artwork';
import type {CatalogFilters} from '../catalog';
import {DEFAULT_CATALOG_FILTERS, isCatalogGenre, isCatalogOrder, isCatalogQuality, isCatalogSort, isMinimumRating} from '../catalog';
import {isLocalDate} from '../dates';
import {hasOwn} from '../objects';
import type {ThemePreference} from '../preferences';

export const V1_PRIVACY_NOTICE_VERSION = '2026-09-25-v2';
export const V1_RECENT_SEARCH_LIMIT = 8;

const IMDB_CODE = /^tt\d{7,10}$/;
const COLLECTION_ID = /^[a-zA-Z0-9_-]{1,80}$/;
const JOURNAL_ID = /^[a-zA-Z0-9_-]{1,100}$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL = /[\u0000-\u001f\u007f]/;
const REGION = /^[A-Z]{2}$/;
const SERVICE = /^tmdb:([1-9]\d{0,5})$/;
const V1_NAME_LIMIT = 60;
const V1_MAX_MARKS = 2000;
const V1_MAX_COLLECTION_RECORDS = 200;
const V1_HISTORY_LIMIT = 500;
const V1_MAX_STREAMING_COUNTRIES = 250;
const V1_MAX_SERVICES_PER_COUNTRY = 64;
const V1_MAX_GENRES = 20;
const V1_GENRE_LENGTH = 64;

type JsonRecord = Record<string, unknown>;

export interface V1Movie {
  id: number;
  imdbCode: string | null;
  title: string | null;
  year: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  rating: number | null;
  genres: string[];
}

export interface V1WatchlistMark {
  at: number;
  deleted: boolean;
}

export interface V1Watchlist {
  items: V1Movie[];
  marks: Record<string, V1WatchlistMark>;
}

export interface V1LibraryMark {
  at: number;
  value: boolean;
}

export interface V1Collection {
  name: string;
  updatedAt: number;
  removedAt: number;
}

export interface V1Library {
  watched: Record<string, V1LibraryMark>;
  collections: Record<string, V1Collection>;
  memberships: Record<string, Record<string, V1LibraryMark>>;
  clearedAt: number;
}

export interface V1HistoryEntry {
  key: string;
  title: string;
  watchedAt: number;
  year: number | null;
  imageUrl: string | null;
  rating: number | null;
}

export interface V1History {
  entries: V1HistoryEntry[];
  removed: Record<string, number>;
  clearedAt: number;
}

export interface V1JournalEntry {
  id: string;
  movieId: number;
  title: string | null;
  year: number | null;
  posterUrl: string | null;
  genres: string[];
  watchedOn: string;
  rating: number | null;
  note: string;
  updatedAt: number;
  deletedAt: number;
}

export interface V1Journal {
  entries: Record<string, V1JournalEntry>;
  clearedAt: number;
}

export interface V1Preferences {
  theme?: ThemePreference;
  watchRegion?: string | null;
  streamingServices?: Record<string, number[]>;
  historyPaused?: boolean;
  trailerCaptions?: boolean;
  browseDefaults?: CatalogFilters;
  alerts?: AlertPreferences;
}

export interface V1PrivacyChoices {
  adultConfirmed: boolean;
  analytics: boolean;
  youtube: boolean;
  updatedAt: string;
  noticeVersion: string;
}

export interface V1LibraryTransition {
  uid: string;
  state: string;
}

export interface V1LocalSettings {
  theme?: string;
  watchRegion?: string;
  streamingServices?: string;
  historyPaused?: string;
  playback?: string;
  browseDefaults?: string;
  notify?: string;
}

function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function parseJson(raw: string | undefined): unknown {
  if (raw === undefined || raw.length === 0) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function ownEntries(value: unknown): [string, unknown][] {
  const data = record(value);
  return data === null ? [] : Object.entries(data).filter(([key]) => !RESERVED.has(key));
}

function positiveId(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function idFromKey(key: string): number | null {
  return /^[1-9]\d{0,15}$/.test(key) ? positiveId(Number(key)) : null;
}

function timestamp(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function finiteStamp(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
}

function text(value: unknown, limit: number): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  return cleaned.length > 0 && cleaned.length <= limit ? cleaned : null;
}

function year(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1000 && value <= 9999 ? value : null;
}

function imageUrl(value: unknown): string | null {
  const url = text(value, MAX_IMAGE_URL_LENGTH);
  return url !== null && isSafeImageUrl(url) ? url : null;
}

function firstImage(value: unknown): string | null {
  return Array.isArray(value) ? value.map(imageUrl).find((url) => url !== null) ?? null : null;
}

function rating(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10 ? value : null;
}

function genres(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((genre) => {
    const name = text(genre, V1_GENRE_LENGTH);
    return name === null ? [] : [name];
  }).slice(0, V1_MAX_GENRES);
}

function movie(value: unknown): V1Movie | null {
  const data = record(value);
  const id = positiveId(data?.id);
  if (data === null || id === null) return null;
  const imdbCode = typeof data.imdbCode === 'string' && IMDB_CODE.test(data.imdbCode) ? data.imdbCode : null;
  return {
    id,
    imdbCode,
    title: text(data.title, 300),
    year: year(data.year),
    posterUrl: firstImage(data.posterUrls),
    backdropUrl: imageUrl(data.backgroundImageUrl),
    rating: rating(data.rating),
    genres: genres(data.genres),
  };
}

function movies(value: unknown): V1Movie[] {
  if (!Array.isArray(value)) return [];
  return value.map(movie).filter((item): item is V1Movie => item !== null);
}

function watchlistMarks(value: unknown): Record<string, V1WatchlistMark> {
  const marks: Record<string, V1WatchlistMark> = {};
  for (const [id, raw] of ownEntries(value)) {
    const mark = record(raw);
    const at = finiteStamp(mark?.at);
    if (mark === null || at === null || idFromKey(id) === null) continue;
    marks[id] = {at, deleted: mark.deleted === true};
  }
  return marks;
}

export function parseWatchlistItems(raw: string | undefined): V1Movie[] | null {
  const parsed = parseJson(raw);
  return Array.isArray(parsed) ? movies(parsed) : null;
}

export function parseWatchlistState(raw: string | undefined): V1Watchlist | null {
  const data = record(parseJson(raw));
  if (data === null) return null;
  return {items: movies(data.items), marks: watchlistMarks(data.marks)};
}

function libraryMarks(value: unknown, clearedAt: number): Record<string, V1LibraryMark> {
  const entries = ownEntries(value).flatMap(([id, raw]) => {
    const mark = record(raw);
    const at = timestamp(mark?.at);
    return idFromKey(id) !== null && at > clearedAt && typeof mark?.value === 'boolean' ? [[id, {at, value: mark.value}] as const] : [];
  });
  entries.sort(([a, x], [b, y]) => y.at - x.at || (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(entries.slice(0, V1_MAX_MARKS));
}

export function normalizeLibrary(value: unknown): V1Library | null {
  const raw = record(value);
  if (raw === null) return null;
  const clearedAt = timestamp(raw.clearedAt);
  const collections: Record<string, V1Collection> = {};
  const candidates = ownEntries(raw.collections).flatMap(([id, item]) => {
    const data = record(item);
    const updatedAt = timestamp(data?.updatedAt);
    const removedAt = timestamp(data?.removedAt);
    const name = typeof data?.name === 'string' ? data.name.trim().replace(/\s+/g, ' ') : '';
    const valid = COLLECTION_ID.test(id) && (removedAt > 0 || (name.length > 0 && name.length <= V1_NAME_LIMIT && !CONTROL.test(name)));
    return valid && Math.max(updatedAt, removedAt) > clearedAt ? [{id, name, updatedAt, removedAt}] : [];
  });
  candidates.sort((a, b) => Math.max(b.updatedAt, b.removedAt) - Math.max(a.updatedAt, a.removedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const candidate of candidates.slice(0, V1_MAX_COLLECTION_RECORDS)) {
    collections[candidate.id] = {name: candidate.name, updatedAt: candidate.updatedAt, removedAt: candidate.removedAt};
  }
  const memberships: Record<string, Record<string, V1LibraryMark>> = {};
  for (const [collectionId, marks] of ownEntries(raw.memberships)) {
    const collection = hasOwn(collections, collectionId) ? collections[collectionId] : undefined;
    if (collection === undefined || collection.removedAt > 0) continue;
    const parsed = libraryMarks(marks, clearedAt);
    if (Object.keys(parsed).length > 0) memberships[collectionId] = parsed;
  }
  return {watched: libraryMarks(raw.watched, clearedAt), collections, memberships, clearedAt};
}

export function parseLibrary(raw: string | undefined): V1Library | null {
  return normalizeLibrary(parseJson(raw));
}

function historyEntry(value: unknown): V1HistoryEntry | null {
  const data = record(value);
  if (data === null || typeof data.key !== 'string' || data.key.length === 0 || typeof data.title !== 'string') return null;
  const watchedAt = finiteStamp(data.watchedAt);
  if (watchedAt === null) return null;
  return {key: data.key, title: data.title, watchedAt, year: year(data.year), imageUrl: imageUrl(data.imageUrl), rating: rating(data.rating)};
}

export function parseHistory(raw: string | undefined): V1History | null {
  const data = record(parseJson(raw));
  if (data === null) return null;
  const newest = new Map<string, V1HistoryEntry>();
  for (const value of Array.isArray(data.entries) ? data.entries : []) {
    const entry = historyEntry(value);
    if (entry === null) continue;
    const existing = newest.get(entry.key);
    if (existing === undefined || entry.watchedAt > existing.watchedAt) newest.set(entry.key, entry);
  }
  const removed: Record<string, number> = {};
  for (const [key, at] of ownEntries(data.removed)) {
    const stamp = finiteStamp(at);
    if (stamp !== null) removed[key] = stamp;
  }
  const entries = [...newest.values()].sort((a, b) => b.watchedAt - a.watchedAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).slice(0, V1_HISTORY_LIMIT);
  return {entries, removed, clearedAt: finiteStamp(data.clearedAt) ?? 0};
}

function journalEntry(id: string, value: unknown): V1JournalEntry | null {
  const data = record(value);
  if (data === null || !JOURNAL_ID.test(id) || data.id !== id) return null;
  const updatedAt = timestamp(data.updatedAt);
  const deletedAt = finiteStamp(data.deletedAt);
  const subject = record(data.movie);
  const movieId = positiveId(subject?.id);
  if (updatedAt === 0 || deletedAt === null || movieId === null || !isLocalDate(data.watchedOn)) return null;
  const rating = typeof data.rating === 'number' && Number.isInteger(data.rating) && data.rating >= 1 && data.rating <= 10 ? data.rating : null;
  return {
    id,
    movieId,
    title: text(subject?.title, 300),
    year: year(subject?.year),
    posterUrl: imageUrl(subject?.posterUrl),
    genres: genres(subject?.genres),
    watchedOn: data.watchedOn,
    rating,
    note: typeof data.note === 'string' ? data.note.slice(0, 1000) : '',
    updatedAt,
    deletedAt,
  };
}

export function normalizeJournal(value: unknown): V1Journal | null {
  const data = record(value);
  if (data === null || (data.version !== undefined && data.version !== 1)) return null;
  const clearedAt = finiteStamp(data.clearedAt) ?? 0;
  const entries: Record<string, V1JournalEntry> = {};
  for (const [id, raw] of ownEntries(data.entries)) {
    const entry = journalEntry(id, raw);
    if (entry !== null && Math.max(entry.updatedAt, entry.deletedAt) > clearedAt) entries[id] = entry;
  }
  return {entries, clearedAt};
}

export function parseJournal(raw: string | undefined): V1Journal | null {
  return normalizeJournal(parseJson(raw));
}

function services(value: unknown): Record<string, number[]> | undefined {
  const entries = ownEntries(value);
  if (record(value) === null || entries.length > V1_MAX_STREAMING_COUNTRIES) return undefined;
  const result: Record<string, number[]> = {};
  for (const [country, list] of entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!REGION.test(country) || !Array.isArray(list)) continue;
    const ids = [...new Set(list.flatMap((service) => {
      const match = typeof service === 'string' ? SERVICE.exec(service) : null;
      return match === null ? [] : [Number(match[1])];
    }))].slice(0, V1_MAX_SERVICES_PER_COUNTRY);
    if (ids.length > 0) result[country] = ids;
  }
  return result;
}

function theme(value: unknown): ThemePreference | undefined {
  return value === 'system' || value === 'light' || value === 'dark' ? value : undefined;
}

function region(value: unknown): string | null | undefined {
  if (value === null || value === '') return null;
  return typeof value === 'string' && REGION.test(value) ? value : undefined;
}

export function parseBrowseDefaults(value: unknown): CatalogFilters | undefined {
  const data = record(value);
  if (data === null) return undefined;
  const {genre, quality, sort_by: sort, order_by: order} = data;
  const rating = data.minimum_rating;
  return {
    genre: isCatalogGenre(genre) ? genre : null,
    quality: isCatalogQuality(quality) ? quality : null,
    minimumRating: isMinimumRating(rating) ? rating : DEFAULT_CATALOG_FILTERS.minimumRating,
    sort: isCatalogSort(sort) ? sort : DEFAULT_CATALOG_FILTERS.sort,
    order: isCatalogOrder(order) ? order : DEFAULT_CATALOG_FILTERS.order,
  };
}

function notifyQuality(value: unknown): AlertPreferences['quality'] | undefined {
  if (value === '') return null;
  return isCatalogQuality(value) ? value : undefined;
}

function notifyGenre(value: unknown): AlertPreferences['genre'] | undefined {
  if (value === '') return null;
  return isCatalogGenre(value) ? value : undefined;
}

export function parseV1Notify(value: unknown): AlertPreferences | undefined {
  const data = record(value);
  if (data === null) return undefined;
  const alerts: AlertPreferences = {...DEFAULT_ALERT_PREFERENCES};
  if (typeof data.dailyPicks === 'boolean') alerts.dailyPicks = data.dailyPicks;
  if (isAlertHour(data.dailyHour)) alerts.dailyHour = data.dailyHour;
  const quality = notifyQuality(data.quality);
  if (quality !== undefined) alerts.quality = quality;
  if (isAlertRating(data.minimumRating)) alerts.minimumRating = data.minimumRating;
  const genre = notifyGenre(data.genre);
  if (genre !== undefined) alerts.genre = genre;
  if (typeof data.quietHours === 'boolean') alerts.quietHours = data.quietHours;
  if (isAlertHour(data.quietStartHour)) alerts.quietStartHour = data.quietStartHour;
  if (isAlertHour(data.quietEndHour)) alerts.quietEndHour = data.quietEndHour;
  if (typeof data.perTitle === 'boolean') alerts.perTitle = data.perTitle;
  return alerts;
}

export function parseV1NotificationsEnabled(raw: string | undefined): boolean | null {
  if (raw === undefined) return null;
  return raw !== 'false';
}

export function parseSyncedPreferences(raw: string | undefined): V1Preferences | null {
  const data = record(parseJson(raw));
  if (data === null) return null;
  const result: V1Preferences = {};
  const parsedTheme = theme(data.theme);
  if (parsedTheme !== undefined) result.theme = parsedTheme;
  const parsedRegion = region(data.watchRegion);
  if (parsedRegion !== undefined && hasOwn(data, 'watchRegion')) result.watchRegion = parsedRegion;
  const parsedServices = services(data.streamingServices);
  if (parsedServices !== undefined) result.streamingServices = parsedServices;
  if (typeof data.historyPaused === 'boolean') result.historyPaused = data.historyPaused;
  const playback = record(data.playback);
  if (typeof playback?.trailerCaptions === 'boolean') result.trailerCaptions = playback.trailerCaptions;
  const browse = parseBrowseDefaults(data.browseDefaults);
  if (browse !== undefined) result.browseDefaults = browse;
  const alerts = parseV1Notify(data.notify);
  if (alerts !== undefined) result.alerts = alerts;
  return result;
}

export function parseLocalSettings(settings: V1LocalSettings): V1Preferences {
  const result: V1Preferences = {};
  const parsedTheme = theme(settings.theme);
  if (parsedTheme !== undefined) result.theme = parsedTheme;
  if (settings.watchRegion !== undefined) {
    const parsedRegion = region(settings.watchRegion);
    if (parsedRegion !== undefined) result.watchRegion = parsedRegion;
  }
  const parsedServices = services(parseJson(settings.streamingServices));
  if (parsedServices !== undefined) result.streamingServices = parsedServices;
  if (settings.historyPaused === 'true' || settings.historyPaused === 'false') result.historyPaused = settings.historyPaused === 'true';
  const playback = record(parseJson(settings.playback));
  if (typeof playback?.trailerCaptions === 'boolean') result.trailerCaptions = playback.trailerCaptions;
  const browse = parseBrowseDefaults(parseJson(settings.browseDefaults));
  if (browse !== undefined) result.browseDefaults = browse;
  const alerts = parseV1Notify(parseJson(settings.notify));
  if (alerts !== undefined) result.alerts = alerts;
  return result;
}

export function parsePrivacyChoices(raw: string | undefined): V1PrivacyChoices | null {
  const data = record(parseJson(raw));
  if (data === null || data.noticeVersion !== V1_PRIVACY_NOTICE_VERSION) return null;
  const {adultConfirmed, analytics, youtube, updatedAt} = data;
  if (typeof adultConfirmed !== 'boolean' || typeof analytics !== 'boolean' || typeof youtube !== 'boolean') return null;
  if (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt)) || new Date(updatedAt).toISOString() !== updatedAt) return null;
  if (!adultConfirmed && (analytics || youtube)) return null;
  return {adultConfirmed, analytics, youtube, updatedAt, noticeVersion: V1_PRIVACY_NOTICE_VERSION};
}

export function parseRecentSearches(raw: string | undefined): string[] | null {
  const parsed = parseJson(raw);
  if (!Array.isArray(parsed)) return null;
  return parsed.filter((term): term is string => typeof term === 'string' && term.trim().length > 0).slice(0, V1_RECENT_SEARCH_LIMIT);
}

export function parseLibraryTransition(raw: string | undefined): V1LibraryTransition | null {
  const data = record(parseJson(raw));
  if (data === null || typeof data.uid !== 'string' || data.uid.length === 0 || typeof data.state !== 'string') return null;
  return {uid: data.uid, state: data.state};
}

export function parseStampString(raw: string | undefined): number | null {
  if (raw === undefined || !/^\d{1,16}$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
