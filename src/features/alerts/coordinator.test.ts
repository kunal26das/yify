import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AlertPreferences} from '@/core/domain/alerts';
import {DEFAULT_ALERT_PREFERENCES} from '@/core/domain/alerts';
import type {CatalogQuality} from '@/core/domain/catalog';
import type {TitleSnapshot} from '@/core/domain/library';
import {writeValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {AlertCoordinatorOptions, AlertDelivery, ScheduledAlert} from './coordinator';
import {batchIdentifier, createAlertCoordinator} from './coordinator';
import {localNotificationDateKey} from './dailyPicks';
import {readWatchlistMovies} from './library';
import type {AlertMovie} from './newMovies';
import type {AlertStore} from './store';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

interface State {
  enabled: boolean;
  preferences: AlertPreferences;
  now: Date;
  movies: AlertMovie[];
  watchlist: AlertMovie[];
  watched: Set<number>;
  permission: boolean;
  pending: Map<string, ScheduledAlert | Record<string, never>>;
  scheduled: ScheduledAlert[];
  cancelled: string[];
  fetches: (CatalogQuality | null)[];
  events: string[];
  fetch: ((quality: CatalogQuality | null) => AlertMovie[] | Promise<AlertMovie[]>) | null;
  schedule: ((item: ScheduledAlert) => void | Promise<void>) | null;
}

function movie(id: number, extra: Partial<AlertMovie> = {}): AlertMovie {
  return {id, title: `Movie ${id}`, year: 2026, rating: 8, genres: ['Drama'], ...extra};
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return {promise, resolve, reject};
}

function movieIdOf(item: ScheduledAlert | Record<string, never> | undefined): number | undefined {
  if (item === undefined || !('content' in item)) return undefined;
  return 'movieId' in item.content.data ? item.content.data.movieId : undefined;
}

function fixture(notify: Partial<AlertPreferences> = {}) {
  const values = new Map<string, string>();
  const store: AlertStore = {
    getString: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
    delete: (key) => {
      values.delete(key);
    },
  };
  const state: State = {
    enabled: true,
    preferences: {...DEFAULT_ALERT_PREFERENCES, quality: null, ...notify},
    now: new Date(2026, 8, 18, 10),
    movies: Array.from({length: 16}, (_, index) => movie(index + 1)),
    watchlist: [],
    watched: new Set(),
    permission: true,
    pending: new Map(),
    scheduled: [],
    cancelled: [],
    fetches: [],
    events: [],
    fetch: null,
    schedule: null,
  };
  const delivery: AlertDelivery = {
    async hasPermission() {
      state.events.push('permission');
      return state.permission;
    },
    async pending() {
      state.events.push('pending');
      return [...state.pending.keys()];
    },
    async cancel(identifier) {
      state.events.push(`cancel:${identifier}`);
      state.cancelled.push(identifier);
      state.pending.delete(identifier);
    },
    async schedule(item) {
      state.events.push(`schedule:${item.identifier}`);
      if (state.schedule !== null) await state.schedule(item);
      state.pending.set(item.identifier, item);
      state.scheduled.push(item);
    },
  };
  const options: AlertCoordinatorOptions = {
    store,
    delivery,
    settings: () => ({enabled: state.enabled, preferences: state.preferences}),
    fetchMovies: async (quality) => {
      state.events.push('fetch');
      state.fetches.push(quality);
      return state.fetch !== null ? state.fetch(quality) : state.movies;
    },
    watchlist: () => state.watchlist,
    watched: () => state.watched,
    now: () => state.now,
  };
  const coordinator = createAlertCoordinator(options);
  const setNotify = (patch: Partial<AlertPreferences>) => {
    state.preferences = {...state.preferences, ...patch};
    coordinator.invalidate();
  };
  const seedArrivals = async () => {
    state.movies = [movie(1)];
    assert.equal(await coordinator.check(), 0);
    state.movies = [movie(1), movie(2), movie(3)];
  };
  return {state, store, values, options, delivery, coordinator, setNotify, seedArrivals};
}

test('disabled alerts cancel every owned pending request before permission or fetching', async () => {
  const f = fixture();
  f.state.enabled = false;
  f.state.permission = false;
  f.state.pending.set('yify-daily-pick:2026-09-18', {});
  f.state.pending.set('yify-new-movies:old', {});
  f.state.pending.set('legacy-owned-identifier', {});
  assert.equal(await f.coordinator.check(), 0);
  assert.equal(f.state.pending.size, 0);
  assert.equal(f.state.fetches.length, 0);
  assert.ok(!f.state.events.includes('permission'));
});

test('disabling during a fetch prevents scheduling and cancels the existing queue', async () => {
  const f = fixture();
  const started = deferred<void>();
  const network = deferred<AlertMovie[]>();
  f.state.pending.set('yify-daily-pick:2026-09-19', {});
  f.state.fetch = () => {
    started.resolve();
    return network.promise;
  };
  const checking = f.coordinator.check();
  await started.promise;
  f.state.enabled = false;
  f.coordinator.invalidate();
  network.resolve(f.state.movies);
  assert.equal(await checking, 0);
  assert.equal(f.state.pending.size, 0);
  assert.equal(f.state.scheduled.length, 0);
});

test('a preference change during scheduling cancels the request it just created', async () => {
  const f = fixture();
  const started = deferred<void>();
  const scheduling = deferred<void>();
  f.state.schedule = () => {
    started.resolve();
    return scheduling.promise;
  };
  const checking = f.coordinator.check();
  await started.promise;
  f.setNotify({dailyHour: 20});
  scheduling.resolve();
  assert.equal(await checking, 0);
  assert.equal(f.state.scheduled.length, 1);
  assert.ok(f.state.cancelled.includes(f.state.scheduled[0].identifier));
  assert.equal(f.state.pending.size, 0);
});

test('daily checks schedule future picks only, cancel arrival requests and leave an unchanged plan alone', async () => {
  const f = fixture();
  f.state.pending.set('yify-new-movies:old', {});
  assert.equal(await f.coordinator.check(), 7);
  assert.ok(f.state.cancelled.includes('yify-new-movies:old'));
  assert.ok(f.state.scheduled.every((item) => item.identifier.startsWith('yify-daily-pick:') && item.date !== null && item.date > f.state.now));
  const before = f.state.scheduled.length;
  assert.equal(await f.coordinator.check(), 0);
  assert.equal(await f.coordinator.refresh(), 0);
  assert.equal(f.state.scheduled.length, before);
  assert.equal(f.state.fetches.length, 1);
});

test('daily picks defer through a DATE at the chosen hour and skip a day the app was opened', async () => {
  const f = fixture({dailyHour: 21});
  assert.equal(await f.coordinator.refresh(true), 7);
  const dates = f.state.scheduled.map((item) => item.date);
  assert.ok(dates.every((date) => date !== null && date.getHours() === 21 && date.getMinutes() === 0));
  assert.deepEqual(f.state.scheduled.map((item) => item.identifier.slice('yify-daily-pick:'.length)), [
    '2026-09-19', '2026-09-20', '2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25',
  ]);
  assert.deepEqual(f.state.scheduled[0].content.data, {movieId: f.state.scheduled[0].content.data.movieId, kind: 'daily-pick', dateKey: '2026-09-19'});
});

test('permission denial skips catalog work and daily scheduling', async () => {
  const f = fixture();
  f.state.permission = false;
  assert.equal(await f.coordinator.check(true), 0);
  assert.equal(f.state.fetches.length, 0);
  assert.equal(f.state.scheduled.length, 0);
});

test('arrival alerts post immediately outside quiet hours and defer to the end of quiet hours inside them', async () => {
  const f = fixture({dailyPicks: false, quietHours: true, quietStartHour: 22, quietEndHour: 8});
  await f.seedArrivals();
  assert.equal(await f.coordinator.check(true), 2);
  assert.equal(f.state.scheduled.length, 1);
  assert.equal(f.state.scheduled[0].date, null);
  assert.deepEqual(f.state.scheduled[0].content, {title: '2 new movies', body: 'Movie 2, Movie 3', data: {count: 2}});
  const late = fixture({dailyPicks: false, quietHours: true, quietStartHour: 22, quietEndHour: 8});
  await late.seedArrivals();
  late.state.now = new Date(2026, 8, 18, 23, 15);
  assert.equal(await late.coordinator.check(true), 2);
  assert.equal(late.state.scheduled[0].date?.getTime(), new Date(2026, 8, 19, 8).getTime());
});

test('movies already notified are never announced again and the first run seeds quietly', async () => {
  const f = fixture({dailyPicks: false});
  f.state.movies = [movie(1), movie(2)];
  assert.equal(await f.coordinator.check(), 0);
  assert.equal(f.state.scheduled.length, 0);
  assert.deepEqual(JSON.parse(f.values.get('cached-ids') ?? '[]'), [1, 2]);
  f.state.movies = [movie(3), movie(1), movie(2)];
  assert.equal(await f.coordinator.check(true), 1);
  assert.deepEqual(f.state.scheduled.map((item) => item.content), [{title: 'New movie added', body: 'Movie 3', data: {movieId: 3}}]);
  f.state.pending.clear();
  assert.equal(await f.coordinator.check(true), 0);
  assert.equal(f.state.scheduled.length, 1);
  assert.deepEqual(JSON.parse(f.values.get('cached-ids') ?? '[]').sort(), [1, 2, 3]);
});

test('ids seen by v1 under the same quality carry over, so an upgrade does not replay the catalog', async () => {
  const f = fixture({dailyPicks: false, quality: '2160p'});
  f.values.set('cached-ids', JSON.stringify([1, 2, 3]));
  f.values.set('query-signature', 'q:2160p');
  f.values.set('last-run-date', '2026-09-17');
  f.state.movies = [movie(4), movie(1), movie(2), movie(3)];
  assert.equal(await f.coordinator.check(), 1);
  assert.deepEqual(f.state.fetches, ['2160p']);
  assert.equal(movieIdOf(f.state.scheduled[0]), 4);
  assert.equal(f.state.scheduled[0].identifier, batchIdentifier('2160p', [4]));
  assert.equal(f.values.get('last-run-date'), '2026-09-18');
  assert.equal(await f.coordinator.check(), 0);
  assert.equal(f.state.fetches.length, 1);
});

test('a changed quality reseeds instead of announcing the other catalog', async () => {
  const f = fixture({dailyPicks: false});
  await f.seedArrivals();
  f.setNotify({quality: '1080p'});
  f.state.movies = [movie(7), movie(8)];
  assert.equal(await f.coordinator.check(true), 0);
  assert.equal(f.values.get('query-signature'), 'q:1080p');
  assert.deepEqual(JSON.parse(f.values.get('cached-ids') ?? '[]'), [7, 8]);
});

test('per-title arrivals follow the rating and genre filters and skip watched movies', async () => {
  const f = fixture({dailyPicks: false, perTitle: true, minimumRating: 7, genre: 'sci-fi'});
  f.state.movies = [movie(1)];
  assert.equal(await f.coordinator.check(), 0);
  f.state.watched.add(5);
  f.state.movies = [
    movie(2, {rating: 8, genres: ['Sci-Fi']}),
    movie(3, {rating: 6, genres: ['Sci-Fi']}),
    movie(4, {rating: 9, genres: ['Drama']}),
    movie(5, {rating: 9, genres: ['Sci-Fi']}),
    movie(6, {rating: 7, genres: ['Action', 'Sci-Fi']}),
    movie(1),
  ];
  assert.equal(await f.coordinator.check(true), 2);
  assert.deepEqual(f.state.scheduled.map(movieIdOf), [2, 6]);
  assert.deepEqual(f.state.scheduled.map((item) => item.content.title), ['New movie added', 'New movie added']);
});

test('a failed arrival keeps the delivered titles and retries only the failed one', async () => {
  const f = fixture({dailyPicks: false, perTitle: true});
  await f.seedArrivals();
  let fail = true;
  f.state.schedule = (item) => {
    if (movieIdOf(item) === 3 && fail) throw new Error('delivery failed');
  };
  await assert.rejects(f.coordinator.check(true), /delivery failed/);
  assert.deepEqual(f.state.scheduled.map(movieIdOf), [2]);
  assert.equal(f.values.get('last-run-date'), undefined);
  assert.ok(!JSON.parse(f.values.get('cached-ids') ?? '[]').includes(3));
  fail = false;
  assert.equal(await f.coordinator.check(), 1);
  assert.deepEqual(f.state.scheduled.map(movieIdOf), [2, 3]);
  assert.equal(f.values.get('last-run-date'), localNotificationDateKey(f.state.now));
});

test('a failed daily slot is retried without rescheduling the picks that succeeded', async () => {
  const f = fixture();
  let fail = true;
  f.state.schedule = (item) => {
    if (item.identifier.endsWith('2026-09-20') && fail) throw new Error('daily failed');
  };
  await assert.rejects(f.coordinator.check(), /daily failed/);
  assert.equal(f.state.pending.size, 6);
  const old = new Map(f.state.pending);
  fail = false;
  assert.equal(await f.coordinator.check(), 1);
  assert.equal(f.state.pending.size, 7);
  for (const [identifier, item] of old) assert.equal(f.state.pending.get(identifier), item);
});

test('concurrent checks share one fetch and never duplicate a request', async () => {
  const f = fixture();
  const gate = deferred<AlertMovie[]>();
  const started = deferred<void>();
  f.state.fetch = () => {
    started.resolve();
    return gate.promise;
  };
  const first = f.coordinator.check();
  const second = f.coordinator.check();
  await started.promise;
  gate.resolve(f.state.movies);
  assert.deepEqual(await Promise.all([first, second]), [7, 0]);
  assert.equal(f.state.fetches.length, 1);
  assert.equal(new Set(f.state.scheduled.map((item) => item.identifier)).size, 7);
});

test('opening the app cancels today and keeps later picks stable', async () => {
  const f = fixture();
  await f.coordinator.check();
  const today = `yify-daily-pick:${localNotificationDateKey(f.state.now)}`;
  const tomorrow = 'yify-daily-pick:2026-09-19';
  const retained = f.state.pending.get(tomorrow);
  const refresh = f.coordinator.refresh(true);
  assert.equal(f.values.get('daily-last-active-date'), localNotificationDateKey(f.state.now));
  await refresh;
  assert.ok(!f.state.pending.has(today));
  assert.equal(f.state.pending.get(tomorrow), retained);
  assert.equal(await f.coordinator.refresh(true), 0);
  assert.equal(f.state.fetches.length, 1);
});

test('the visited-day cancellation also runs with permission denied', async () => {
  const f = fixture();
  await f.coordinator.check();
  f.state.permission = false;
  await f.coordinator.refresh(true);
  assert.ok(!f.state.pending.has(`yify-daily-pick:${localNotificationDateKey(f.state.now)}`));
  assert.equal(f.state.fetches.length, 1);
});

test('a watched pick is replaced and is not counted as recommended', async () => {
  const f = fixture();
  await f.coordinator.check();
  const today = `yify-daily-pick:${localNotificationDateKey(f.state.now)}`;
  const first = movieIdOf(f.state.pending.get(today));
  assert.ok(first !== undefined);
  f.state.watched.add(first);
  f.coordinator.invalidate();
  await f.coordinator.refresh();
  assert.ok([...f.state.pending.values()].every((item) => movieIdOf(item) !== first));
  const history: {movieId: number}[] = JSON.parse(f.values.get('daily-pick-history') ?? '[]');
  assert.ok(history.every((item) => item.movieId !== first));
  f.state.watched.delete(first);
  f.setNotify({dailyHour: 20});
  await f.coordinator.refresh();
  assert.ok([...f.state.pending.values()].some((item) => movieIdOf(item) === first));
});

test('elapsed picks become recent while unchanged future picks stay', async () => {
  const f = fixture();
  await f.coordinator.check();
  const firstId = movieIdOf(f.state.pending.get('yify-daily-pick:2026-09-18'));
  const retained = f.state.pending.get('yify-daily-pick:2026-09-19');
  f.state.pending.delete('yify-daily-pick:2026-09-18');
  f.state.now = new Date(2026, 8, 19, 10);
  await f.coordinator.check();
  assert.equal(f.state.pending.get('yify-daily-pick:2026-09-19'), retained);
  assert.ok([...f.state.pending.values()].every((item) => movieIdOf(item) !== firstId));
  const fresh = createAlertCoordinator(f.options);
  assert.equal(await fresh.check(), 0);
  assert.ok([...f.state.pending.values()].every((item) => movieIdOf(item) !== firstId));
});

test('an offline daily refresh uses the saved catalog and the watchlist', async () => {
  const f = fixture();
  await f.coordinator.check();
  f.state.now = new Date(2026, 8, 18, 17);
  f.state.fetch = () => {
    throw new Error('offline');
  };
  f.state.watchlist = [movie(100)];
  f.setNotify({dailyHour: 20});
  const fresh = createAlertCoordinator(f.options);
  assert.equal(await fresh.refresh(), 7);
  assert.ok([...f.state.pending.values()].some((item) => movieIdOf(item) === 100));
  assert.ok([...f.state.pending.values()].some((item) => (movieIdOf(item) ?? 100) < 100));
});

test('an offline first run can schedule watchlist picks without seeding the arrival ids', async () => {
  const f = fixture();
  f.state.fetch = () => {
    throw new Error('offline');
  };
  f.state.watchlist = [movie(100)];
  assert.equal(await f.coordinator.check(), 1);
  assert.equal(movieIdOf(f.state.scheduled[0]), 100);
  assert.equal(f.state.scheduled[0].content.title, 'One from your Watchlist');
  assert.equal(f.values.get('cached-ids'), undefined);
});

test('watchlist entries without catalog facts borrow them from the latest catalog page', async () => {
  const f = fixture({minimumRating: 7, genre: 'drama'});
  f.state.movies = [movie(5, {rating: 7.5, genres: ['Drama']}), movie(6, {rating: 5, genres: ['Drama']})];
  f.state.watchlist = [movie(5, {rating: 0, genres: []}), movie(9, {rating: 0, genres: []})];
  assert.equal(await f.coordinator.check(), 1);
  assert.equal(movieIdOf(f.state.scheduled[0]), 5);
  assert.match(f.state.scheduled[0].content.body, /^Movie 5 · 7\.5\/10 · Drama\./);
});

function savedWatchlist(snapshots: Record<number, TitleSnapshot>): AlertMovie[] {
  const data = new Map<string, string>();
  const kv: KeyValueStore = {
    getString: (key) => data.get(key),
    setString: (key, value) => {
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
  const entries = Object.fromEntries(Object.entries(snapshots).map(([id, snapshot], index) => [`movie:${id}`, {addedAt: 100 - index, snapshot}]));
  writeValue(kv, KEYS.watchlist, CODECS.watchlist, {rev: 1, state: {entries, removed: {}}});
  return readWatchlistMovies(kv);
}

test('saved titles off the latest catalog page pass the rating and genre filters on the facts in their snapshots', async () => {
  const f = fixture({minimumRating: 7, genre: 'sci-fi'});
  f.state.movies = [movie(1, {rating: 6, genres: ['Drama']}), movie(2, {rating: 9, genres: ['Comedy']})];
  const bare = (title: string): TitleSnapshot => ({title, year: 2016, posterPath: null, slug: ''});
  f.state.watchlist = savedWatchlist({
    101: {...bare('Arrival'), rating: 7.9, genres: ['Drama', 'Sci-Fi']},
    102: {...bare('Low rated'), rating: 6.5, genres: ['Sci-Fi']},
    103: {...bare('Other genre'), rating: 9, genres: ['Drama']},
    104: bare('Saved before the facts'),
  });
  assert.equal(await f.coordinator.check(), 1);
  assert.equal(movieIdOf(f.state.scheduled[0]), 101);
  assert.equal(f.state.scheduled[0].content.title, 'One from your Watchlist');
  assert.match(f.state.scheduled[0].content.body, /^Arrival · 7\.9\/10 · Sci-Fi\./);
});

test('without filters, saved titles rank by their snapshot genres and rating like v1 did', async () => {
  const f = fixture({minimumRating: 0, genre: null});
  f.state.movies = [];
  const bare = (title: string): TitleSnapshot => ({title, year: 2016, posterPath: null, slug: ''});
  f.state.watchlist = savedWatchlist({
    201: {...bare('Lower'), rating: 6.1, genres: ['Drama']},
    202: {...bare('Higher'), rating: 8.2, genres: ['Drama']},
    203: bare('Unrated'),
  });
  assert.equal(await f.coordinator.check(), 3);
  assert.deepEqual(f.state.scheduled.map((item) => movieIdOf(item)), [202, 201, 203]);
  assert.match(f.state.scheduled[0].content.body, /^Higher · 8\.2\/10 · Drama\./);
  assert.match(f.state.scheduled[2].content.body, /^Unrated\. Take a closer look\.$/);
});

test('the catalog cache is kept per quality and refreshed after six hours', async () => {
  const f = fixture();
  await f.coordinator.check();
  f.setNotify({minimumRating: 7});
  await f.coordinator.refresh();
  assert.deepEqual(f.state.fetches, [null]);
  f.setNotify({quality: '1080p'});
  await f.coordinator.refresh();
  assert.deepEqual(f.state.fetches, [null, '1080p']);
  f.state.now = new Date(2026, 8, 18, 16);
  await f.coordinator.check();
  assert.deepEqual(f.state.fetches, [null, '1080p', '1080p']);
  assert.ok(f.values.has('notification-catalog:all'));
  assert.ok(f.values.has('notification-catalog:1080p'));
});

test('switching daily picks off cancels the daily requests and seeds arrivals quietly', async () => {
  const f = fixture();
  await f.coordinator.check();
  f.setNotify({dailyPicks: false});
  assert.equal(await f.coordinator.refresh(), 0);
  assert.equal(f.state.pending.size, 0);
  assert.equal(f.state.scheduled.length, 7);
  assert.equal(f.values.get('last-run-date'), localNotificationDateKey(f.state.now));
});

test('turning alerts off cancels queued reminders while an older fetch is unresolved', {timeout: 1000}, async () => {
  const f = fixture();
  const started = deferred<void>();
  const network = deferred<AlertMovie[]>();
  const cancelled = deferred<void>();
  f.state.pending.set('yify-daily-pick:2026-09-19', {});
  f.state.fetch = () => {
    started.resolve();
    return network.promise;
  };
  const cancel = f.delivery.cancel;
  f.delivery.cancel = async (identifier) => {
    await cancel(identifier);
    cancelled.resolve();
  };
  const checking = f.coordinator.check();
  await started.promise;
  f.state.enabled = false;
  const refreshing = f.coordinator.refresh();
  await cancelled.promise;
  assert.equal(f.state.pending.size, 0);
  network.resolve(f.state.movies);
  assert.deepEqual(await Promise.all([checking, refreshing]), [0, 0]);
  assert.equal(f.state.scheduled.length, 0);
});

test('revoked permission cancels future owned requests without fetching', async () => {
  const f = fixture();
  f.state.pending.set('yify-daily-pick:2026-09-19', {});
  f.state.pending.set('yify-new-movies:old', {});
  f.state.permission = false;
  assert.equal(await f.coordinator.check(), 0);
  assert.equal(f.state.pending.size, 0);
  assert.equal(f.state.fetches.length, 0);
  assert.equal(f.state.scheduled.length, 0);
});

test('a slow daily fetch that crosses the delivery hour cannot schedule the past slot', async () => {
  const f = fixture();
  f.state.now = new Date(2026, 8, 18, 18, 59);
  f.state.fetch = async () => {
    f.state.now = new Date(2026, 8, 18, 19, 1);
    return f.state.movies;
  };
  assert.equal(await f.coordinator.check(), 7);
  assert.ok(f.state.scheduled.every((item) => item.date !== null && item.date > f.state.now));
  assert.ok(!f.state.pending.has('yify-daily-pick:2026-09-18'));
});

test('a slow arrival fetch uses the current quiet period and the current run date', async () => {
  const f = fixture({dailyPicks: false, quietHours: true, quietStartHour: 22, quietEndHour: 8});
  await f.seedArrivals();
  f.state.now = new Date(2026, 8, 18, 21, 59);
  f.state.fetch = async () => {
    f.state.now = new Date(2026, 8, 19, 0, 1);
    return f.state.movies;
  };
  assert.equal(await f.coordinator.check(true), 2);
  assert.equal(f.state.scheduled[0].date?.getTime(), new Date(2026, 8, 19, 8).getTime());
  assert.equal(f.values.get('last-run-date'), '2026-09-19');
});

test('opening the app cancels today before an older fetch completes', {timeout: 1000}, async () => {
  const f = fixture();
  await f.coordinator.check();
  const today = `yify-daily-pick:${localNotificationDateKey(f.state.now)}`;
  const started = deferred<void>();
  const network = deferred<AlertMovie[]>();
  const cancelled = deferred<void>();
  f.state.fetch = () => {
    started.resolve();
    return network.promise;
  };
  const cancel = f.delivery.cancel;
  f.delivery.cancel = async (identifier) => {
    await cancel(identifier);
    if (identifier === today) cancelled.resolve();
  };
  const checking = f.coordinator.check(true);
  await started.promise;
  const refreshing = f.coordinator.refresh(true);
  await cancelled.promise;
  assert.ok(!f.state.pending.has(today));
  network.resolve(f.state.movies);
  await Promise.all([checking, refreshing]);
  assert.ok(!f.state.pending.has(today));
});

test('a changed settings snapshot stops obsolete work even without an explicit invalidation', async () => {
  const f = fixture();
  const started = deferred<void>();
  const network = deferred<AlertMovie[]>();
  f.state.fetch = () => {
    started.resolve();
    return network.promise;
  };
  const checking = f.coordinator.check();
  await started.promise;
  f.state.preferences = {...f.state.preferences, quality: '1080p'};
  network.resolve(f.state.movies);
  assert.equal(await checking, 0);
  assert.equal(f.state.scheduled.length, 0);
  f.state.fetch = null;
  assert.equal(await f.coordinator.check(), 7);
  assert.deepEqual(f.state.fetches, [null, '1080p']);
});

test('pick history expires after thirty days so a small catalog is not exhausted forever', async () => {
  const f = fixture();
  f.state.movies = [movie(1)];
  assert.equal(await f.coordinator.check(), 1);
  f.state.pending.clear();
  f.state.now = new Date(2026, 8, 19, 10);
  assert.equal(await f.coordinator.check(), 0);
  f.state.now = new Date(2026, 9, 20, 10);
  assert.equal(await f.coordinator.check(), 1);
  assert.equal(movieIdOf(f.state.scheduled.at(-1)), 1);
});

test('a failed cancellation while off does not block the others and stays retryable', async () => {
  const f = fixture();
  f.state.enabled = false;
  f.state.pending.set('yify-daily-pick:2026-09-19', {});
  f.state.pending.set('yify-new-movies:old', {});
  const cancel = f.delivery.cancel;
  let fail = true;
  f.delivery.cancel = async (identifier) => {
    if (fail && identifier.startsWith('yify-daily-pick:')) throw new Error('cancel failed');
    await cancel(identifier);
  };
  await assert.rejects(f.coordinator.check(), /cancel failed/);
  assert.ok(f.state.pending.has('yify-daily-pick:2026-09-19'));
  assert.ok(!f.state.pending.has('yify-new-movies:old'));
  fail = false;
  assert.equal(await f.coordinator.check(), 0);
  assert.equal(f.state.pending.size, 0);
  assert.equal(f.state.fetches.length, 0);
});

test('startup keeps only the alert fields of a cached catalog and drops a malformed one', () => {
  const f = fixture();
  const cached = {...movie(42), posterPath: 'https://example.com/poster.jpg', overview: 'long text', extra: {nested: true}};
  f.values.set('notification-catalog:1080p', JSON.stringify({fetchedAt: f.state.now.getTime(), movies: [cached], raw: {id: 1}}));
  f.values.set('notification-catalog:720p', '{broken');
  f.values.set('daily-pick-history', '[42]');
  createAlertCoordinator(f.options);
  assert.deepEqual(JSON.parse(f.values.get('notification-catalog:1080p') ?? 'null'), {
    fetchedAt: f.state.now.getTime(),
    movies: [{id: 42, title: 'Movie 42', year: 2026, rating: 8, genres: ['Drama']}],
  });
  assert.equal(f.values.get('notification-catalog:720p'), undefined);
  assert.equal(f.values.get('daily-pick-history'), '[42]');
});
