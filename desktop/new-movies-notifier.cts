import type {SecurityModule} from './security.cts';

const fs: typeof import('fs') = require('fs');
const path: typeof import('path') = require('path');
const {CANONICAL_API_ORIGIN}: SecurityModule = require('./security.cts');

const DISCOVER_PATH = '/api/v2/discover';
const PAGE_SIZE = 50;
const REQUEST_TIMEOUT_MS = 15000;
const STARTUP_DELAY_MS = 10_000;
const POLL_MS = 60 * 60 * 1000;
const BURST_LIMIT = 5;
const MAX_SETTINGS_BYTES = 8192;

const DEFAULT_SETTINGS = {
    enabled: true,
    dailyPicks: false,
    dailyHour: 19,
    rendererDailyDelivery: false,
    quality: '2160p',
    minimumRating: 0,
    genre: '',
    quietHours: false,
    quietStartHour: 22,
    quietEndHour: 8,
    perTitle: false,
};

export type NotificationSettings = typeof DEFAULT_SETTINGS;

type SettingsRecord = Record<string, unknown>;

export interface NotifierMovie {
    id: number;
    title: string;
    rating: number;
    genres: unknown[];
}

export interface FilterableMovie {
    rating?: number;
    genres?: readonly unknown[];
}

interface GenreFields {
    name?: unknown;
    slug?: unknown;
}

interface DiscoverBody {
    readonly v?: unknown;
    readonly results?: unknown;
    readonly [key: string]: unknown;
}

interface DiscoverItem {
    readonly type?: unknown;
    readonly id?: unknown;
    readonly title?: unknown;
    readonly rating?: unknown;
    readonly genres?: unknown;
    readonly [key: string]: unknown;
}

export interface NotificationContent {
    title: string;
    body: string;
    movieId?: number;
}

export interface NotifierCache {
    ids: unknown[];
    lastRunDate?: string;
    signature?: string;
}

interface CacheFile {
    ids?: unknown;
    lastRunDate?: unknown;
    signature?: unknown;
}

export interface DesktopNotification {
    on(event: 'click', listener: () => void): unknown;
    show(): void;
}

export interface NotificationClass {
    new (options: {title: string; body: string}): DesktopNotification;
    isSupported(): boolean;
}

type TimerHandle = NodeJS.Timeout | number;

export interface NotifierTimers {
    setTimeout(callback: () => void, ms: number): TimerHandle;
    clearTimeout(handle: TimerHandle): void;
    setInterval(callback: () => void, ms: number): TimerHandle;
    clearInterval(handle: TimerHandle): void;
}

export type MovieClick = (movieId: number | undefined) => void;

export interface NotifierOptions {
    Notification: NotificationClass;
    userDataPath: () => string;
    apiOrigin?: string;
    fetch?: (url: string, init: RequestInit) => Promise<Response>;
    now?: () => Date;
    timers?: NotifierTimers;
    warn?: (...args: unknown[]) => void;
}

function settingsFrom(parsed: unknown): NotificationSettings {
    const settings: NotificationSettings & SettingsRecord = {...DEFAULT_SETTINGS};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return settings;
    Object.keys(DEFAULT_SETTINGS).forEach((key) => {
        if (typeof (parsed as SettingsRecord)[key] === typeof (DEFAULT_SETTINGS as SettingsRecord)[key]) settings[key] = (parsed as SettingsRecord)[key];
    });
    return settings;
}

function parseSettingsPayload(raw: unknown): NotificationSettings | null {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return settingsFrom(raw);
    if (typeof raw !== 'string' || raw.length > MAX_SETTINGS_BYTES) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? settingsFrom(parsed) : null;
    } catch {
        return null;
    }
}

function isWithinQuietHours(now: Date, startHour: number, endHour: number): boolean {
    if (startHour === endHour) return false;
    const hour = now.getHours();
    if (startHour < endHour) return hour >= startHour && hour < endHour;
    return hour >= startHour || hour < endHour;
}

function genreLabels(genre: unknown): string[] {
    if (typeof genre === 'string') return [genre];
    if (!genre || typeof genre !== 'object') return [];
    return [(genre as GenreFields).name, (genre as GenreFields).slug].filter((value) => typeof value === 'string');
}

function matchesFilter(movie: FilterableMovie, settings: Pick<NotificationSettings, 'minimumRating' | 'genre'>): boolean {
    if (settings.minimumRating > 0 && (movie.rating || 0) < settings.minimumRating) return false;
    const genre = settings.genre.trim().toLowerCase();
    if (!genre) return true;
    return (movie.genres || []).some((value) => genreLabels(value).some((label) => label.trim().toLowerCase() === genre));
}

function localDateKey(date: Date): string {
    const y = date.getFullYear();
    const m = `${date.getMonth() + 1}`.padStart(2, '0');
    const d = `${date.getDate()}`.padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function listUrl(apiOrigin: string, quality: string): string {
    const query = new URLSearchParams({order: 'desc', page: '1'});
    if (quality) query.set('quality', quality);
    query.set('sort', 'date_added');
    return `${apiOrigin}${DISCOVER_PATH}?${query}`;
}

function movieFrom(item: DiscoverItem | null | undefined): NotifierMovie | null {
    if (!item || typeof item !== 'object' || item.type !== 'movie') return null;
    if (!Number.isSafeInteger(item.id) || (item.id as number) <= 0 || typeof item.title !== 'string' || item.title === '') return null;
    return {
        id: item.id as number,
        title: item.title,
        rating: typeof item.rating === 'number' ? item.rating : 0,
        genres: Array.isArray(item.genres) ? item.genres : [],
    };
}

function moviesFrom(body: DiscoverBody | null | undefined): NotifierMovie[] {
    if (!body || typeof body !== 'object' || body.v !== 2 || !Array.isArray(body.results)) {
        throw new Error('API error: unexpected response');
    }
    return body.results.map(movieFrom).filter((movie) => movie !== null).slice(0, PAGE_SIZE);
}

function buildNotificationContent(newMovies: NotifierMovie[]): NotificationContent {
    if (newMovies.length === 1) {
        return {title: 'New movie added', body: newMovies[0].title, movieId: newMovies[0].id};
    }
    return {
        title: `${newMovies.length} new movies`,
        body: newMovies.slice(0, 3).map((m) => m.title).join(', '),
    };
}

function buildNotificationBatch(newMovies: NotifierMovie[], perTitle: boolean): NotificationContent[] {
    if (!perTitle || newMovies.length > BURST_LIMIT) return [buildNotificationContent(newMovies)];
    return newMovies.map((movie) => buildNotificationContent([movie]));
}

function createNewMoviesNotifier({
    Notification,
    userDataPath,
    apiOrigin = CANONICAL_API_ORIGIN,
    fetch: request = fetch,
    now = () => new Date(),
    timers = {setTimeout, clearTimeout, setInterval, clearInterval},
    warn = (...args) => console.warn(...args),
}: NotifierOptions) {
    const cacheFile = () => path.join(userDataPath(), 'new-movies-cache.json');
    const settingsFile = () => path.join(userDataPath(), 'notification-settings.json');

    function writeSettings(raw: unknown): boolean {
        const settings = parseSettingsPayload(raw);
        if (settings === null) return false;
        try {
            fs.writeFileSync(settingsFile(), JSON.stringify(settings));
            return true;
        } catch (e) {
            warn('[new-movies] failed to persist settings', e);
            return false;
        }
    }

    function readSettings(): NotificationSettings {
        try {
            return settingsFrom(JSON.parse(fs.readFileSync(settingsFile(), 'utf8')));
        } catch {
            return {...DEFAULT_SETTINGS};
        }
    }

    function readCache(): NotifierCache {
        try {
            const parsed: CacheFile = JSON.parse(fs.readFileSync(cacheFile(), 'utf8'));
            return {
                ids: Array.isArray(parsed.ids) ? parsed.ids : [],
                lastRunDate: typeof parsed.lastRunDate === 'string' ? parsed.lastRunDate : undefined,
                signature: typeof parsed.signature === 'string' ? parsed.signature : undefined,
            };
        } catch {
            return {ids: [], lastRunDate: undefined, signature: undefined};
        }
    }

    function writeCache(cache: NotifierCache): void {
        try {
            fs.writeFileSync(cacheFile(), JSON.stringify(cache));
        } catch (e) {
            warn('[new-movies] failed to persist cache', e);
        }
    }

    async function fetchFirstPage(quality: string): Promise<NotifierMovie[]> {
        const controller = new AbortController();
        const timeout = timers.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const res = await request(listUrl(apiOrigin, quality), {
                headers: {Accept: 'application/json'},
                redirect: 'error',
                signal: controller.signal,
            });
            if (!res.ok) throw new Error(`API error: ${res.status}`);
            return moviesFrom(await res.json());
        } finally {
            timers.clearTimeout(timeout);
        }
    }

    async function checkForNewMovies(onClick: MovieClick, force = false): Promise<number> {
        if (!Notification.isSupported()) return 0;

        const settings = readSettings();
        if (!settings.enabled || (settings.dailyPicks && settings.rendererDailyDelivery)) return 0;

        const current = now();
        const today = localDateKey(current);
        const cache = readCache();
        if (!force && cache.lastRunDate === today) return 0;
        if (!force && settings.quietHours && isWithinQuietHours(current, settings.quietStartHour, settings.quietEndHour)) {
            return 0;
        }

        const signature = `q:${settings.quality || 'all'}`;
        const knownSignature = cache.signature === undefined ? 'q:2160p' : cache.signature;
        const seeded = knownSignature === signature ? cache.ids : [];

        const movies = await fetchFirstPage(settings.quality);
        const ids = movies.map((m) => m.id);
        const cachedIds = new Set(seeded);

        if (seeded.length === 0) {
            writeCache({ids, lastRunDate: today, signature});
            return 0;
        }

        const fresh = movies.filter((m) => !cachedIds.has(m.id));
        writeCache({ids, lastRunDate: today, signature});

        const matched = fresh.filter((movie) => matchesFilter(movie, settings));
        if (matched.length === 0) return 0;

        buildNotificationBatch(matched, settings.perTitle).forEach((content) => {
            const notification = new Notification({title: content.title, body: content.body});
            notification.on('click', () => onClick(content.movieId));
            notification.show();
        });
        return matched.length;
    }

    function startNewMoviesNotifier(onClick: MovieClick): () => void {
        const run = () => {
            checkForNewMovies(onClick).catch((e) => warn('[new-movies] desktop check failed', e));
        };
        const startupTimer = timers.setTimeout(run, STARTUP_DELAY_MS);
        const pollTimer = timers.setInterval(run, POLL_MS);
        return () => {
            timers.clearTimeout(startupTimer);
            timers.clearInterval(pollTimer);
        };
    }

    return {checkForNewMovies, readSettings, startNewMoviesNotifier, writeSettings};
}

const newMoviesNotifier = {
    BURST_LIMIT,
    DEFAULT_SETTINGS,
    DISCOVER_PATH,
    PAGE_SIZE,
    POLL_MS,
    REQUEST_TIMEOUT_MS,
    STARTUP_DELAY_MS,
    buildNotificationBatch,
    createNewMoviesNotifier,
    isWithinQuietHours,
    listUrl,
    localDateKey,
    matchesFilter,
    moviesFrom,
    parseSettingsPayload,
};

module.exports = newMoviesNotifier;

export type NewMoviesNotifierModule = typeof newMoviesNotifier;
export type NewMoviesNotifier = ReturnType<typeof createNewMoviesNotifier>;
