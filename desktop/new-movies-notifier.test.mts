import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import lists from '../src/server/fixtures/v2/lists.json' with {type: 'json'};
import type {NewMoviesNotifierModule, NotificationSettings, NotifierCache, NotifierTimers} from './new-movies-notifier.cts';

const require = createRequire(import.meta.url);
const notifierModule: NewMoviesNotifierModule = require('./new-movies-notifier.cts');

interface FakeResponse {
    status: number;
    contentType: string;
    json?: unknown;
    text?: string;
}

interface NotificationOptions {
    title: string;
    body: string;
}

interface ShownNotification {
    options?: NotificationOptions;
    handlers?: Record<string, () => void>;
    show(): void;
}

interface SetupOptions {
    settings?: Partial<NotificationSettings>;
    cache?: NotifierCache;
    now?: Date;
    supported?: boolean;
    response?: FakeResponse;
    apiOrigin?: string;
}

const NEWEST = lists['page=1&limit=50&sort_by=date_added&order_by=desc'];
const LATEST: FakeResponse = {status: 200, contentType: 'application/json; charset=utf-8', json: NEWEST};
const RECORDED_IDS = NEWEST.results.map((movie) => movie.id);
const EVENING = new Date(2026, 11, 22, 18, 30);
const DISCOVER = 'https://yify.expo.app/api/v2/discover';

function setup(t: TestContext, {settings, cache, now = EVENING, supported = true, response = LATEST, apiOrigin}: SetupOptions = {}) {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-notifier-'));
    t.after(() => fs.rmSync(userData, {recursive: true, force: true}));
    if (settings) fs.writeFileSync(path.join(userData, 'notification-settings.json'), JSON.stringify(settings));
    if (cache) fs.writeFileSync(path.join(userData, 'new-movies-cache.json'), JSON.stringify(cache));
    const shown: ShownNotification[] = [];
    const requests: {url: string; init: RequestInit}[] = [];
    class Notification {
        declare options: NotificationOptions;
        declare handlers: Record<string, () => void>;
        static isSupported() {
            return supported;
        }
        constructor(options: NotificationOptions) {
            this.options = options;
            this.handlers = {};
        }
        on(event: string, handler: () => void) {
            this.handlers[event] = handler;
        }
        show() {
            shown.push(this);
        }
    }
    const notifier = notifierModule.createNewMoviesNotifier({
        Notification,
        userDataPath: () => userData,
        ...(apiOrigin === undefined ? {} : {apiOrigin}),
        now: () => now,
        warn: () => undefined,
        fetch: async (url, init) => {
            requests.push({url, init});
            const body = response.text ?? JSON.stringify(response.json);
            return new Response(body, {status: response.status, headers: {'Content-Type': response.contentType}});
        },
    });
    const readCache = (): NotifierCache => JSON.parse(fs.readFileSync(path.join(userData, 'new-movies-cache.json'), 'utf8'));
    return {notifier, shown, requests, readCache, userData};
}

const knownExceptNewest = (signature = 'q:all') => ({ids: RECORDED_IDS.slice(1), lastRunDate: '2026-12-21', signature});
const knownOldest = (count: number) => ({ids: RECORDED_IDS.slice(-count), lastRunDate: '2026-12-21', signature: 'q:all'});

test('a title new since the last poll raises one native notification that opens the movie', async (t) => {
    const s = setup(t, {settings: {quality: ''}, cache: knownExceptNewest()});
    const opened: (number | undefined)[] = [];
    assert.equal(await s.notifier.checkForNewMovies((id) => opened.push(id)), 1);
    assert.deepEqual(s.requests.map((request) => request.url), [`${DISCOVER}?order=desc&page=1&sort=date_added`]);
    assert.deepEqual(s.requests[0].init.headers, {Accept: 'application/json'});
    assert.equal(s.requests[0].init.redirect, 'error');
    assert.ok(s.requests[0].init.signal instanceof AbortSignal);
    assert.equal(s.shown.length, 1);
    assert.deepEqual(s.shown[0].options, {title: 'New movie added', body: 'Club Kid'});
    s.shown[0].handlers!.click();
    assert.deepEqual(opened, [80691]);
    assert.deepEqual(s.readCache(), {ids: RECORDED_IDS, lastRunDate: '2026-12-22', signature: 'q:all'});
});

test('several new titles collapse into one summary unless each title is asked for', async (t) => {
    const summary = setup(t, {settings: {quality: ''}, cache: knownOldest(2)});
    assert.equal(await summary.notifier.checkForNewMovies(() => undefined), 4);
    assert.deepEqual(summary.shown.map((n) => n.options), [{title: '4 new movies', body: 'Club Kid, Días de agosto, Blades in the Darkness'}]);

    const perTitle = setup(t, {settings: {quality: '', perTitle: true}, cache: knownOldest(2)});
    assert.equal(await perTitle.notifier.checkForNewMovies(() => undefined), 4);
    assert.deepEqual(perTitle.shown.map((n) => n.options!.body), ['Club Kid', 'Días de agosto', 'Blades in the Darkness', 'Rassvet']);

    const burst = setup(t, {settings: {quality: '', perTitle: true}, cache: {ids: [1], lastRunDate: '2026-12-21', signature: 'q:all'}});
    assert.equal(await burst.notifier.checkForNewMovies(() => undefined), 6);
    assert.deepEqual(burst.shown.map((n) => n.options), [{title: '6 new movies', body: 'Club Kid, Días de agosto, Blades in the Darkness'}]);
});

test('the first poll and a changed quality filter only seed the cache', async (t) => {
    const first = setup(t, {settings: {quality: ''}});
    assert.equal(await first.notifier.checkForNewMovies(() => undefined), 0);
    assert.equal(first.shown.length, 0);
    assert.deepEqual(first.readCache(), {ids: RECORDED_IDS, lastRunDate: '2026-12-22', signature: 'q:all'});

    const changed = setup(t, {settings: {quality: '1080p'}, cache: knownExceptNewest('q:2160p')});
    assert.equal(await changed.notifier.checkForNewMovies(() => undefined), 0);
    assert.equal(changed.shown.length, 0);
    assert.equal(changed.requests[0].url, `${DISCOVER}?order=desc&page=1&quality=1080p&sort=date_added`);
    assert.equal(changed.readCache().signature, 'q:1080p');
});

test('a cache without a signature is treated as the default 2160p filter', async (t) => {
    const s = setup(t, {cache: {ids: RECORDED_IDS.slice(1), lastRunDate: '2026-12-21'}});
    assert.equal(await s.notifier.checkForNewMovies(() => undefined), 1);
    assert.equal(s.requests[0].url, `${DISCOVER}?order=desc&page=1&quality=2160p&sort=date_added`);
});

test('the newest movies come from the configured app API origin, never an upstream host', async (t) => {
    const local = setup(t, {settings: {quality: '1080p.x265'}, apiOrigin: 'http://127.0.0.1:18790'});
    await local.notifier.checkForNewMovies(() => undefined);
    assert.deepEqual(local.requests.map((request) => request.url), ['http://127.0.0.1:18790/api/v2/discover?order=desc&page=1&quality=1080p.x265&sort=date_added']);
    assert.equal(notifierModule.listUrl('https://yify.expo.app', '3D'), `${DISCOVER}?order=desc&page=1&quality=3D&sort=date_added`);
    assert.equal(notifierModule.DISCOVER_PATH, '/api/v2/discover');
});

test('only well-formed movie summaries are kept from the API page', () => {
    const [first] = NEWEST.results;
    const movies = notifierModule.moviesFrom({
        ...NEWEST,
        results: [first, {...first, id: 0}, {...first, id: '80691'}, {...first, title: ''}, {...first, type: 'tv', key: 'tv:1'}, null, {...first, id: 7, rating: null, genres: 'Drama'}],
    });
    assert.deepEqual(movies, [
        {id: 80691, title: 'Club Kid', rating: 8.1, genres: first.genres},
        {id: 7, title: 'Club Kid', rating: 0, genres: []},
    ]);
    assert.throws(() => notifierModule.moviesFrom({status: 'ok', data: {movies: [first]}}), /unexpected response/);
    assert.throws(() => notifierModule.moviesFrom({v: 1, results: []}), /unexpected response/);
});

test('rating and genre filters apply to the new titles', async (t) => {
    const rated = setup(t, {settings: {quality: '', minimumRating: 8}, cache: {ids: [1], lastRunDate: '2026-12-21', signature: 'q:all'}});
    assert.equal(await rated.notifier.checkForNewMovies(() => undefined), 1);
    assert.equal(rated.shown[0].options!.body, 'Club Kid');

    const horror = setup(t, {settings: {quality: '', genre: ' Horror '}, cache: {ids: [1], lastRunDate: '2026-12-21', signature: 'q:all'}});
    assert.equal(await horror.notifier.checkForNewMovies(() => undefined), 2);
    assert.deepEqual(horror.shown[0].options, {title: '2 new movies', body: 'Blades in the Darkness, Rassvet'});

    const slug = setup(t, {settings: {quality: '', genre: 'documentary'}, cache: {ids: [1], lastRunDate: '2026-12-21', signature: 'q:all'}});
    assert.equal(await slug.notifier.checkForNewMovies(() => undefined), 2);
    assert.deepEqual(slug.shown[0].options, {title: '2 new movies', body: 'Matrix: Generation, The Living Matrix'});
    assert.equal(notifierModule.matchesFilter({rating: 7, genres: [{name: 'Science Fiction', slug: 'sci-fi'}]}, {minimumRating: 0, genre: 'sci-fi'}), true);
    assert.equal(notifierModule.matchesFilter({rating: 7, genres: [{name: 'Music', slug: null}]}, {minimumRating: 0, genre: 'music'}), true);
    assert.equal(notifierModule.matchesFilter({rating: 7, genres: ['Horror']}, {minimumRating: 0, genre: 'horror'}), true);
});

test('one poll a day, quiet hours and disabled alerts stay silent unless the check is forced', async (t) => {
    const done = setup(t, {settings: {quality: ''}, cache: {...knownExceptNewest(), lastRunDate: '2026-12-22'}});
    assert.equal(await done.notifier.checkForNewMovies(() => undefined), 0);
    assert.equal(done.requests.length, 0);
    assert.equal(await done.notifier.checkForNewMovies(() => undefined, true), 1);

    const quiet = setup(t, {settings: {quality: '', quietHours: true, quietStartHour: 22, quietEndHour: 8}, cache: knownExceptNewest(), now: new Date(2026, 11, 22, 23, 15)});
    assert.equal(await quiet.notifier.checkForNewMovies(() => undefined), 0);
    assert.equal(quiet.requests.length, 0);
    assert.equal(await quiet.notifier.checkForNewMovies(() => undefined, true), 1);

    const off = setup(t, {settings: {enabled: false}, cache: knownExceptNewest()});
    assert.equal(await off.notifier.checkForNewMovies(() => undefined, true), 0);
    const rendererDaily = setup(t, {settings: {dailyPicks: true, rendererDailyDelivery: true}, cache: knownExceptNewest()});
    assert.equal(await rendererDaily.notifier.checkForNewMovies(() => undefined, true), 0);
    const unsupported = setup(t, {cache: knownExceptNewest(), supported: false});
    assert.equal(await unsupported.notifier.checkForNewMovies(() => undefined, true), 0);
    assert.equal(off.requests.length + rendererDaily.requests.length + unsupported.requests.length, 0);
});

test('an API failure is reported and leaves the cache untouched', async (t) => {
    const failing = setup(t, {settings: {quality: ''}, cache: knownExceptNewest(), response: {status: 503, contentType: 'text/plain', text: 'down'}});
    await assert.rejects(failing.notifier.checkForNewMovies(() => undefined), /API error: 503/);
    assert.deepEqual(failing.readCache(), knownExceptNewest());
    const rejected = setup(t, {settings: {quality: ''}, cache: knownExceptNewest(), response: {status: 400, contentType: 'application/json', json: {error: {code: 'bad_request', message: 'Unknown parameter.'}}}});
    await assert.rejects(rejected.notifier.checkForNewMovies(() => undefined), /API error: 400/);
    const unexpected = setup(t, {settings: {quality: ''}, cache: knownExceptNewest(), response: {status: 200, contentType: 'application/json', json: {status: 'ok', data: {movies: []}}}});
    await assert.rejects(unexpected.notifier.checkForNewMovies(() => undefined), /unexpected response/);
    assert.deepEqual(unexpected.readCache(), knownExceptNewest());
});

test('settings from the renderer keep only known keys with the right types', (t) => {
    const s = setup(t);
    assert.equal(s.notifier.writeSettings(JSON.stringify({enabled: false, quality: '1080p', minimumRating: '9', genre: 'Drama', extra: 1})), true);
    assert.deepEqual(s.notifier.readSettings(), {...notifierModule.DEFAULT_SETTINGS, enabled: false, quality: '1080p', genre: 'Drama'});
    assert.equal(s.notifier.writeSettings('not json'), false);
    assert.equal(s.notifier.writeSettings('[1,2]'), false);
    assert.equal(s.notifier.writeSettings('x'.repeat(9000)), false);
    assert.equal(s.notifier.writeSettings(42), false);
    assert.equal(s.notifier.readSettings().quality, '1080p');
});

test('polling starts ten seconds after launch, repeats hourly and stops cleanly', async (t) => {
    const s = setup(t, {settings: {quality: ''}, cache: knownExceptNewest()});
    const timers: {kind: string; fn: () => void; ms: number}[] = [];
    const cleared: unknown[] = [];
    const fakeTimers: NotifierTimers = {
        setTimeout: (fn, ms) => {
            timers.push({kind: 'timeout', fn, ms});
            return timers.length;
        },
        clearTimeout: (id) => cleared.push(id),
        setInterval: (fn, ms) => {
            timers.push({kind: 'interval', fn, ms});
            return timers.length;
        },
        clearInterval: (id) => cleared.push(id),
    };
    const scheduled = notifierModule.createNewMoviesNotifier({
        Notification: class {
            static isSupported() {
                return true;
            }
            on() {}
            show() {
                s.shown.push(this);
            }
        },
        userDataPath: () => s.userData,
        now: () => EVENING,
        timers: fakeTimers,
        fetch: async () => new Response(JSON.stringify(LATEST.json), {status: 200}),
    });
    const stop = scheduled.startNewMoviesNotifier(() => undefined);
    assert.deepEqual(timers.map(({kind, ms}) => [kind, ms]), [['timeout', 10_000], ['interval', 60 * 60 * 1000]]);
    timers[0].fn();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(s.shown.length, 1);
    assert.deepEqual(timers.slice(2).map(({kind, ms}) => [kind, ms]), [['timeout', 15_000]]);
    assert.deepEqual(cleared, [3]);
    stop();
    assert.deepEqual(cleared, [3, 1, 2]);
});

test('quiet hours wrap past midnight and an empty window never matches', () => {
    const at = (hour: number) => new Date(2026, 11, 22, hour, 0);
    assert.equal(notifierModule.isWithinQuietHours(at(23), 22, 8), true);
    assert.equal(notifierModule.isWithinQuietHours(at(7), 22, 8), true);
    assert.equal(notifierModule.isWithinQuietHours(at(8), 22, 8), false);
    assert.equal(notifierModule.isWithinQuietHours(at(13), 12, 14), true);
    assert.equal(notifierModule.isWithinQuietHours(at(14), 12, 14), false);
    assert.equal(notifierModule.isWithinQuietHours(at(10), 9, 9), false);
});
