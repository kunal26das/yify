import type {AlertPreferences} from '@/core/domain/alerts';
import {ALERT_FIELDS, DEFAULT_ALERT_PREFERENCES} from '@/core/domain/alerts';
import type {CatalogQuality} from '@/core/domain/catalog';
import {CATALOG_QUALITIES} from '@/core/domain/catalog';
import {hasOwn} from '@/core/domain/objects';
import {buildDailyMoviePicks, DAILY_PREFIX, localNotificationDateKey} from './dailyPicks';
import type {AlertContent, AlertMovie} from './newMovies';
import {
  buildNotificationBatch,
  catalogMovies,
  filterNotifiableMovies,
  isAlertMovieId,
  NOTIFICATION_BURST_LIMIT,
  notificationQuerySignature,
  qualityKey,
  quietHoursEndAt,
  selectNewMovies,
} from './newMovies';
import type {AlertSettings} from './settings';
import type {AlertStore} from './store';

export interface ScheduledAlert {
  identifier: string;
  content: AlertContent;
  date: Date | null;
}

export interface AlertDelivery {
  hasPermission(): Promise<boolean>;
  pending(): Promise<string[]>;
  schedule(item: ScheduledAlert): Promise<void>;
  cancel(identifier: string): Promise<void>;
}

export interface AlertCoordinatorOptions {
  store: AlertStore;
  delivery: AlertDelivery;
  settings: () => AlertSettings;
  fetchMovies: (quality: CatalogQuality | null) => Promise<AlertMovie[]>;
  watchlist: () => AlertMovie[];
  watched: () => ReadonlySet<number>;
  now?: () => Date;
}

export interface AlertCoordinator {
  invalidate(): void;
  check(force?: boolean): Promise<number>;
  refresh(active?: boolean): Promise<number>;
}

interface Snapshot {
  revision: number;
  key: string;
  enabled: boolean;
  preferences: AlertPreferences;
}

interface DailyLedgerEntry {
  identifier: string;
  movieId: number;
  date: number;
  content: AlertContent;
  saved: boolean;
}

interface RecentPick {
  movieId: number;
  date: number;
}

interface Catalog {
  fetchedAt: number;
  movies: AlertMovie[];
}

interface CatalogResult {
  movies: AlertMovie[];
  fetched: boolean;
  failed: boolean;
}

export const NEW_MOVIES_PREFIX = 'yify-new-movies:';
export const SEEN_IDS_KEY = 'cached-ids';
export const LAST_RUN_KEY = 'last-run-date';
export const SIGNATURE_KEY = 'query-signature';
export const DAILY_LEDGER_KEY = 'daily-pick-ledger';
export const DAILY_HISTORY_KEY = 'daily-pick-history';
export const LAST_ACTIVE_KEY = 'daily-last-active-date';
export const CATALOG_PREFIX = 'notification-catalog:';
const CACHE_MS = 6 * 60 * 60 * 1000;
const HISTORY_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LEDGER = 32;
const MAX_HISTORY = 300;
const MAX_SEEN = 2000;

function settingsKey(settings: AlertSettings): string {
  return JSON.stringify([settings.enabled, ALERT_FIELDS.map((field) => settings.preferences[field])]);
}

function readJson(store: AlertStore, key: string): unknown {
  try {
    const raw = store.getString(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function ledgerEntry(value: unknown): DailyLedgerEntry | null {
  const entry = record(value);
  const content = record(entry?.content);
  if (entry === null || content === null) return null;
  const {identifier, movieId, date, saved} = entry;
  if (typeof identifier !== 'string' || !identifier.startsWith(DAILY_PREFIX) || !isAlertMovieId(movieId) || !finite(date)) return null;
  if (typeof content.title !== 'string' || typeof content.body !== 'string' || record(content.data) === null) return null;
  return {identifier, movieId, date, saved: saved === true, content: content as unknown as AlertContent};
}

function samePick(a: DailyLedgerEntry | undefined, b: DailyLedgerEntry): boolean {
  return a !== undefined && a.date === b.date && a.movieId === b.movieId && JSON.stringify(a.content) === JSON.stringify(b.content);
}

export function batchIdentifier(quality: CatalogQuality | null, ids: readonly number[]): string {
  const value = JSON.stringify([quality ?? '', [...ids].sort((a, b) => a - b)]);
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return `${NEW_MOVIES_PREFIX}${(hash >>> 0).toString(16)}`;
}

export function readSeenIds(store: AlertStore): Set<number> {
  const raw = readJson(store, SEEN_IDS_KEY);
  return new Set(Array.isArray(raw) ? raw.filter(isAlertMovieId) : []);
}

export function createAlertCoordinator(options: AlertCoordinatorOptions): AlertCoordinator {
  const {store, delivery} = options;
  let revision = 0;
  let queue: Promise<unknown> = Promise.resolve();

  function currentTime(): Date {
    return new Date((options.now?.() ?? new Date()).getTime());
  }

  function invalidate(): void {
    revision += 1;
  }

  function enqueue(work: () => Promise<number>): Promise<number> {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  }

  function snapshot(): Snapshot {
    const settings = options.settings();
    return {revision, key: settingsKey(settings), enabled: settings.enabled, preferences: {...settings.preferences}};
  }

  function current(taken: Snapshot): boolean {
    return taken.revision === revision && taken.key === settingsKey(options.settings());
  }

  async function changed(taken: Snapshot): Promise<boolean> {
    if (current(taken)) return false;
    if (!options.settings().enabled) await cancelAll();
    return true;
  }

  function ledger(): DailyLedgerEntry[] {
    const raw = readJson(store, DAILY_LEDGER_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, MAX_LEDGER).map(ledgerEntry).filter((entry): entry is DailyLedgerEntry => entry !== null);
  }

  function writeLedger(entries: readonly DailyLedgerEntry[]): void {
    store.set(DAILY_LEDGER_KEY, JSON.stringify(entries.slice(0, MAX_LEDGER)));
  }

  function removeLedger(identifier: string): void {
    writeLedger(ledger().filter((entry) => entry.identifier !== identifier));
  }

  function remember(entry: DailyLedgerEntry): void {
    writeLedger([...ledger().filter((item) => item.identifier !== entry.identifier), entry]);
  }

  function recent(now: Date): number[] {
    const cutoff = now.getTime() - HISTORY_MS;
    const raw = readJson(store, DAILY_HISTORY_KEY);
    const history = new Map<number, number>();
    for (const value of Array.isArray(raw) ? raw.slice(-MAX_HISTORY) : []) {
      const item = record(value);
      if (item === null || !isAlertMovieId(item.movieId) || !finite(item.date)) continue;
      if (item.date >= cutoff && item.date <= now.getTime()) history.set(item.movieId, item.date);
    }
    const future: DailyLedgerEntry[] = [];
    for (const item of ledger()) {
      if (item.date > now.getTime()) future.push(item);
      else if (item.date >= cutoff) history.set(item.movieId, Math.max(history.get(item.movieId) ?? 0, item.date));
    }
    const entries: RecentPick[] = [...history].map(([movieId, date]) => ({movieId, date})).sort((a, b) => a.date - b.date).slice(-MAX_HISTORY);
    store.set(DAILY_HISTORY_KEY, JSON.stringify(entries));
    writeLedger(future);
    return entries.map((item) => item.movieId);
  }

  async function cancel(identifier: string): Promise<void> {
    await delivery.cancel(identifier);
    removeLedger(identifier);
  }

  async function cancelAll(): Promise<void> {
    recent(currentTime());
    const pending = await delivery.pending();
    let failure: unknown = null;
    for (const identifier of new Set([...pending, ...ledger().map((item) => item.identifier)])) {
      try {
        await cancel(identifier);
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure !== null) throw failure;
  }

  function cachedCatalog(quality: CatalogQuality | null): Catalog | null {
    const key = CATALOG_PREFIX + qualityKey(quality);
    const raw = record(readJson(store, key));
    if (raw === null || !hasOwn(raw, 'movies') || !finite(raw.fetchedAt)) {
      if (store.getString(key) !== undefined) store.delete(key);
      return null;
    }
    const catalog: Catalog = {fetchedAt: raw.fetchedAt, movies: catalogMovies(raw.movies)};
    const clean = JSON.stringify(catalog);
    if (store.getString(key) !== clean) store.set(key, clean);
    return catalog;
  }

  async function catalog(quality: CatalogQuality | null, now: Date, force: boolean): Promise<CatalogResult> {
    const cached = cachedCatalog(quality);
    const age = cached === null ? Number.POSITIVE_INFINITY : now.getTime() - cached.fetchedAt;
    if (!force && cached !== null && age >= 0 && age < CACHE_MS) return {movies: cached.movies, fetched: false, failed: false};
    try {
      return {movies: catalogMovies(await options.fetchMovies(quality)), fetched: true, failed: false};
    } catch {
      return {movies: cached?.movies ?? [], fetched: false, failed: true};
    }
  }

  async function run(force: boolean, forceFetch: boolean): Promise<number> {
    const taken = snapshot();
    if (!taken.enabled) {
      await cancelAll();
      return 0;
    }
    const now = currentTime();
    recent(now);
    const pending = new Set(await delivery.pending());
    if (await changed(taken)) return 0;
    const activeDate = store.getString(LAST_ACTIVE_KEY);
    const today = localNotificationDateKey(now);
    const todayId = DAILY_PREFIX + today;
    const obsolete = new Set([...pending, ...ledger().map((item) => item.identifier)].filter((identifier) => (taken.preferences.dailyPicks
      ? !identifier.startsWith(DAILY_PREFIX) || (activeDate === today && identifier === todayId)
      : identifier.startsWith(DAILY_PREFIX))));
    for (const identifier of obsolete) {
      await cancel(identifier);
      pending.delete(identifier);
      if (await changed(taken)) return 0;
    }
    const permission = await delivery.hasPermission();
    if (await changed(taken)) return 0;
    if (!permission) {
      await cancelAll();
      return 0;
    }
    const signature = notificationQuerySignature(taken.preferences.quality);
    const knownSignature = store.getString(SIGNATURE_KEY) ?? notificationQuerySignature(DEFAULT_ALERT_PREFERENCES.quality);
    if (!taken.preferences.dailyPicks && !force && signature === knownSignature && store.getString(LAST_RUN_KEY) === today) return 0;
    const result = await catalog(taken.preferences.quality, now, forceFetch);
    if (await changed(taken)) return 0;
    const planningNow = currentTime();
    const recentIds = recent(planningNow);
    if (result.fetched) {
      store.set(CATALOG_PREFIX + qualityKey(taken.preferences.quality), JSON.stringify({fetchedAt: planningNow.getTime(), movies: result.movies}));
    }
    if (taken.preferences.dailyPicks) return daily(taken, planningNow, result.movies, pending, recentIds);
    if (result.failed) return 0;
    return arrivals(taken, planningNow, result.movies, pending, signature, knownSignature);
  }

  async function daily(taken: Snapshot, now: Date, movies: AlertMovie[], pending: Set<string>, recentIds: number[]): Promise<number> {
    const known = new Map(movies.map((movie) => [movie.id, movie]));
    const watchlist = catalogMovies(options.watchlist()).map((movie) => known.get(movie.id) ?? movie);
    const watched = options.watched();
    const allMovies = [...watchlist, ...movies];
    const excludedIds = allMovies.filter((movie) => watched.has(movie.id)).map((movie) => movie.id);
    const input = {now, preferences: taken.preferences, movies, watchlist, excludedIds, recentIds, lastActiveDate: store.getString(LAST_ACTIVE_KEY)};
    const slots = buildDailyMoviePicks(input);
    const eligibleIds = new Set(filterNotifiableMovies(allMovies, taken.preferences)
      .filter((movie) => !watched.has(movie.id) && !recentIds.includes(movie.id)).map((movie) => movie.id));
    const savedIds = new Set(watchlist.map((movie) => movie.id));
    const previous = new Map(ledger().map((item) => [item.identifier, item]));
    const desired = new Map<string, DailyLedgerEntry>();
    const retainedIds = new Set<number>();
    for (const slot of slots) {
      const entry = previous.get(slot.identifier);
      if (entry === undefined || entry.date !== slot.date.getTime() || !eligibleIds.has(entry.movieId)
        || entry.saved !== savedIds.has(entry.movieId) || retainedIds.has(entry.movieId)) continue;
      desired.set(entry.identifier, entry);
      retainedIds.add(entry.movieId);
    }
    const replacements = buildDailyMoviePicks({...input, excludedIds: [...excludedIds, ...retainedIds]});
    for (const slot of slots) {
      if (desired.has(slot.identifier)) continue;
      const pick = replacements.shift();
      if (pick === undefined) continue;
      desired.set(slot.identifier, {
        identifier: slot.identifier,
        date: slot.date.getTime(),
        movieId: pick.movieId,
        saved: savedIds.has(pick.movieId),
        content: {...pick.content, data: {movieId: pick.movieId, kind: 'daily-pick', dateKey: localNotificationDateKey(slot.date)}},
      });
    }
    for (const identifier of new Set([...pending, ...previous.keys()])) {
      if (!identifier.startsWith(DAILY_PREFIX)) continue;
      const wanted = desired.get(identifier);
      if (wanted !== undefined && samePick(previous.get(identifier), wanted)) continue;
      await cancel(identifier);
      pending.delete(identifier);
      if (await changed(taken)) return 0;
    }
    let scheduled = 0;
    let failure: unknown = null;
    for (const entry of desired.values()) {
      if (pending.has(entry.identifier) && samePick(previous.get(entry.identifier), entry)) continue;
      if (await changed(taken)) return scheduled;
      if (entry.date <= currentTime().getTime()) continue;
      try {
        await delivery.schedule({identifier: entry.identifier, date: new Date(entry.date), content: entry.content});
      } catch (error) {
        failure ??= error;
        if (await changed(taken)) return scheduled;
        continue;
      }
      if (!current(taken)) {
        await cancel(entry.identifier);
        await changed(taken);
        return scheduled;
      }
      remember(entry);
      pending.add(entry.identifier);
      scheduled += 1;
    }
    if (failure !== null) throw failure;
    return scheduled;
  }

  async function arrivals(taken: Snapshot, now: Date, movies: AlertMovie[], pending: Set<string>, signature: string, knownSignature: string): Promise<number> {
    const today = localNotificationDateKey(now);
    const cachedIds = signature === knownSignature ? readSeenIds(store) : new Set<number>();
    if (cachedIds.size === 0) {
      store.set(SEEN_IDS_KEY, JSON.stringify(movies.map((movie) => movie.id)));
      store.set(SIGNATURE_KEY, signature);
      store.set(LAST_RUN_KEY, today);
      return 0;
    }
    const fresh = selectNewMovies(cachedIds, movies);
    const watched = options.watched();
    const matched = filterNotifiableMovies(fresh, taken.preferences).filter((movie) => !watched.has(movie.id));
    const matchedIds = new Set(matched.map((movie) => movie.id));
    const completed = new Set([...cachedIds, ...movies.filter((movie) => !matchedIds.has(movie.id)).map((movie) => movie.id)]);
    const persist = () => {
      store.set(SEEN_IDS_KEY, JSON.stringify([...completed].slice(-MAX_SEEN)));
      store.set(SIGNATURE_KEY, signature);
    };
    if (matched.length === 0) {
      persist();
      store.set(LAST_RUN_KEY, today);
      return 0;
    }
    store.delete(LAST_RUN_KEY);
    let scheduled = 0;
    let failure: unknown = null;
    for (const content of buildNotificationBatch(matched, taken.preferences.perTitle, NOTIFICATION_BURST_LIMIT)) {
      const ids = 'movieId' in content.data ? [content.data.movieId] : [...matchedIds];
      const identifier = batchIdentifier(taken.preferences.quality, ids);
      if (await changed(taken)) return scheduled;
      if (!pending.has(identifier)) {
        const {quietHours, quietStartHour, quietEndHour} = taken.preferences;
        const date = quietHours ? quietHoursEndAt(currentTime(), quietStartHour, quietEndHour) : null;
        try {
          await delivery.schedule({identifier, content, date});
        } catch (error) {
          failure ??= error;
          if (await changed(taken)) return scheduled;
          continue;
        }
        if (!current(taken)) {
          await cancel(identifier);
          await changed(taken);
          return scheduled;
        }
        pending.add(identifier);
        scheduled += ids.length;
      }
      for (const id of ids) completed.add(id);
      persist();
    }
    if (failure !== null) throw failure;
    store.set(LAST_RUN_KEY, today);
    return scheduled;
  }

  for (const quality of [null, ...CATALOG_QUALITIES]) cachedCatalog(quality);

  return {
    invalidate,
    check(force = false) {
      return enqueue(() => run(force, force));
    },
    refresh(active = false) {
      const now = currentTime();
      const today = localNotificationDateKey(now);
      if (active) {
        recent(now);
        store.set(LAST_ACTIVE_KEY, today);
      }
      invalidate();
      const cancellation = !options.settings().enabled ? cancelAll() : active ? cancel(DAILY_PREFIX + today) : null;
      const settled = cancellation?.then(() => null, (error: unknown) => ({error}));
      return enqueue(async () => {
        const failure = await settled;
        if (failure) throw failure.error;
        return run(true, false);
      });
    },
  };
}
