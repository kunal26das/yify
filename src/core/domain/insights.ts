import type {MovieTitle} from './catalog';
import {isLocalDate} from './dates';
import type {EntryKey} from './keys';
import {titleKeyType} from './keys';
import type {DiaryEntry, TitleSnapshot} from './library';

export const INSIGHTS_TOP_GENRES = 5;
export const INSIGHTS_TOP_RATED = 10;
export const INSIGHTS_MAX_ENTRIES = 10_000;
const MAX_RUNTIME_MINUTES = 1440;
const MAX_GENRES = 20;
const MAX_GENRE_LENGTH = 60;
const CONTROL = /[\u0000-\u001f\u007f]/;

export interface TitleFacts {
  runtimeMinutes: number | null;
  genres: readonly string[];
}

export type FactsLookup = (key: EntryKey) => TitleFacts | null;

export function titleFacts(movie: MovieTitle): TitleFacts {
  return {runtimeMinutes: movie.runtimeMinutes, genres: movie.genres.map((genre) => genre.name)};
}

export interface InsightsWindow {
  year: number;
  month?: number | null;
}

export interface MonthCount {
  month: number;
  count: number;
}

export interface GenreCount {
  name: string;
  count: number;
}

export interface RatedTitle {
  key: EntryKey;
  snapshot: TitleSnapshot;
  rating: number;
  watches: number;
}

export interface DiaryInsights {
  year: number;
  month: number | null;
  watches: number;
  distinctTitles: number;
  repeatWatches: number;
  movies: number;
  tvShows: number;
  ratedWatches: number;
  averageRating: number | null;
  knownRuntimeMinutes: number;
  unknownRuntimeCount: number;
  months: MonthCount[];
  topGenres: GenreCount[];
  topRated: RatedTitle[];
  entriesTruncated: boolean;
}

const NO_FACTS: FactsLookup = () => null;

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isYear(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1900 && value <= 9999;
}

function isMonth(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12;
}

function isRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10;
}

function revision(entry: DiaryEntry): number {
  return Math.max(entry.updatedAt, entry.deletedAt);
}

function cleanGenre(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_GENRE_LENGTH || CONTROL.test(value)) return null;
  const name = value.trim().replace(/\s+/g, ' ');
  return name.length > 0 ? name : null;
}

function runtimeOf(facts: TitleFacts | null): number | null {
  const minutes = facts?.runtimeMinutes;
  return typeof minutes === 'number' && Number.isInteger(minutes) && minutes > 0 && minutes <= MAX_RUNTIME_MINUTES ? minutes : null;
}

function genresOf(facts: TitleFacts | null): string[] {
  if (facts === null || !Array.isArray(facts.genres)) return [];
  const genres = new Map<string, string>();
  for (const value of facts.genres.slice(0, MAX_GENRES)) {
    const name = cleanGenre(value);
    if (name === null) continue;
    const folded = name.toLowerCase();
    const previous = genres.get(folded);
    if (previous === undefined || compareText(name, previous) < 0) genres.set(folded, name);
  }
  return [...genres.values()];
}

function withoutCatalogRating(snapshot: TitleSnapshot): TitleSnapshot {
  const copy = {...snapshot};
  delete copy.rating;
  return copy;
}

function emptyInsights(year: number, month: number | null, entriesTruncated: boolean): DiaryInsights {
  return {
    year,
    month,
    watches: 0,
    distinctTitles: 0,
    repeatWatches: 0,
    movies: 0,
    tvShows: 0,
    ratedWatches: 0,
    averageRating: null,
    knownRuntimeMinutes: 0,
    unknownRuntimeCount: 0,
    months: month === null ? Array.from({length: 12}, (_, index) => ({month: index + 1, count: 0})) : [{month, count: 0}],
    topGenres: [],
    topRated: [],
    entriesTruncated,
  };
}

function latestRevisions(entries: readonly DiaryEntry[]): DiaryEntry[] {
  const byId = new Map<string, DiaryEntry>();
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object' || typeof entry.id !== 'string') continue;
    const previous = byId.get(entry.id);
    if (previous === undefined || revision(entry) > revision(previous)
      || (revision(entry) === revision(previous) && entry.deletedAt > previous.deletedAt)) byId.set(entry.id, entry);
  }
  return [...byId.values()];
}

function datedLive(entries: readonly DiaryEntry[]): DiaryEntry[] {
  return latestRevisions(entries).filter((entry) => entry.deletedAt === 0 && isLocalDate(entry.watchedOn));
}

function laterViewing(a: DiaryEntry, b: DiaryEntry): boolean {
  const left = a.watchedOn ?? '';
  const right = b.watchedOn ?? '';
  return left > right || (left === right && (a.updatedAt > b.updatedAt || (a.updatedAt === b.updatedAt && a.id > b.id)));
}

export function insightYears(entries: readonly DiaryEntry[]): number[] {
  if (!Array.isArray(entries) || entries.length > INSIGHTS_MAX_ENTRIES) return [];
  const years = new Set<number>();
  for (const entry of datedLive(entries)) years.add(Number((entry.watchedOn ?? '').slice(0, 4)));
  return [...years].sort((a, b) => b - a);
}

export function diaryInsights(entries: readonly DiaryEntry[], window: InsightsWindow, facts: FactsLookup = NO_FACTS): DiaryInsights {
  const month = window.month ?? null;
  const year = isYear(window.year) ? window.year : 1900;
  if (!isYear(window.year) || (month !== null && !isMonth(month)) || !Array.isArray(entries)) return emptyInsights(year, null, false);
  if (entries.length > INSIGHTS_MAX_ENTRIES) return emptyInsights(year, month, true);
  const result = emptyInsights(year, month, false);
  const prefix = month === null ? `${year}-` : `${year}-${String(month).padStart(2, '0')}-`;
  const watchesByKey = new Map<EntryKey, number>();
  const latestRated = new Map<EntryKey, DiaryEntry>();
  const genres = new Map<string, GenreCount>();
  const monthCounts = new Map<number, number>();
  let ratingTotal = 0;
  for (const entry of datedLive(entries)) {
    const watchedOn = entry.watchedOn ?? '';
    if (!watchedOn.startsWith(prefix)) continue;
    result.watches += 1;
    watchesByKey.set(entry.key, (watchesByKey.get(entry.key) ?? 0) + 1);
    const entryMonth = Number(watchedOn.slice(5, 7));
    monthCounts.set(entryMonth, (monthCounts.get(entryMonth) ?? 0) + 1);
    const type = titleKeyType(entry.key);
    if (type === 'tv') result.tvShows += 1;
    else result.movies += 1;
    const known = facts(entry.key);
    const runtime = type === 'movie' ? runtimeOf(known) : null;
    if (runtime === null) result.unknownRuntimeCount += 1;
    else result.knownRuntimeMinutes += runtime;
    for (const name of genresOf(known)) {
      const folded = name.toLowerCase();
      const previous = genres.get(folded);
      genres.set(folded, {name: previous !== undefined && compareText(previous.name, name) < 0 ? previous.name : name, count: (previous?.count ?? 0) + 1});
    }
    if (isRating(entry.rating)) {
      result.ratedWatches += 1;
      ratingTotal += entry.rating;
      const previous = latestRated.get(entry.key);
      if (previous === undefined || laterViewing(entry, previous)) latestRated.set(entry.key, entry);
    }
  }
  result.distinctTitles = watchesByKey.size;
  result.repeatWatches = result.watches - result.distinctTitles;
  result.averageRating = result.ratedWatches > 0 ? ratingTotal / result.ratedWatches / 2 : null;
  result.months = result.months.map((item) => ({month: item.month, count: monthCounts.get(item.month) ?? 0}));
  result.topGenres = [...genres.values()]
    .sort((a, b) => b.count - a.count || compareText(a.name, b.name))
    .slice(0, INSIGHTS_TOP_GENRES);
  result.topRated = [...latestRated.values()]
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)
      || compareText(a.snapshot.title.toLowerCase(), b.snapshot.title.toLowerCase())
      || compareText(a.key, b.key))
    .slice(0, INSIGHTS_TOP_RATED)
    .map((entry) => ({
      key: entry.key,
      snapshot: withoutCatalogRating(entry.snapshot),
      rating: (entry.rating ?? 0) / 2,
      watches: watchesByKey.get(entry.key) ?? 1,
    }));
  return result;
}
