import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {afterEach, mock, test} from 'node:test';
import type {ComponentType} from 'react';
import type {CatalogHeroItem, CatalogHomeResponse, CatalogListResponse, CatalogRail, MovieRailId, MovieSummary, MovieTitle, MovieTitleResponse, ShowSummary} from '@/core/domain/catalog';
import type {DiaryEntry, LibraryEntry} from '@/core/domain/library';
import type {Video} from '@/core/domain/title';
import type {RailItem} from '@/core/ui/components/Rail';
import type {AnimeLink} from '@/features/anime/public/animeLink';
import type {TrailerFrameProps} from '@/features/player/public/TrailerFrame';
import {React, act, createKit, findByProp, hosts, press, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {Kit} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';

interface V1Goldens {
  shelves: {title: string; query: {genre?: string}}[];
}

interface LoadOptions {
  web?: boolean;
  watchlist?: LibraryEntry[];
  hydrated?: boolean;
  focused?: boolean;
  reduceMotion?: boolean;
  anime?: AnimeLink | null;
}

interface Rooted {
  root: TestInstance;
}

type Respond = (url: URL, init?: RequestInit) => Promise<Response>;
type MediaRailItem = Extract<RailItem, {kind: 'media'}>;

const require = createRequire(import.meta.url);
const {QueryClient, QueryClientProvider, onlineManager}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const HOUR = 60 * 60 * 1000;
const ROOT = join(import.meta.dirname, '../../../..');
const V1: V1Goldens = JSON.parse(readFileSync(join(ROOT, 'tests/contracts/v1-home/goldens.json'), 'utf8'));
const TRAILER: Video = {key: 'dQw4w9WgXcQ', type: 'Trailer', name: 'Official Trailer', official: true, language: 'en', publishedAt: null};
const DETAILS_TRAILER: Video = {key: 'aqz-KE-bpKQ', type: 'Trailer', name: 'Teaser', official: true, language: 'en', publishedAt: null};
const SCREENSHOT = 'https://images.filmhost.net/assets/images/movies/blade-runner-2099/medium-screenshot1.jpg';
const SHELF_TITLES = ['Just Added', 'Just Added Episodes', 'Top 10 of All Time', '4K Ultra HD', 'Critically Acclaimed', 'Loved by Viewers'];
const GENRE_TITLES = V1.shelves.slice(5).map((shelf) => shelf.title);
const GENRE_SLUGS: readonly (string | null | undefined)[] = V1.shelves.slice(5).map((shelf) => shelf.query.genre);
const originalFetch = globalThis.fetch;
const cleanups: (() => Promise<void>)[] = [];

function summary(id: number, name: string): MovieSummary {
  const slug = name.toLowerCase().replace(/\W+/g, '-');
  return {
    key: `movie:${id}`,
    type: 'movie',
    id,
    slug,
    title: name,
    originalTitle: name,
    year: 2026,
    releaseDate: null,
    overview: `${name} overview`,
    posterPath: `https://images.filmhost.net/assets/images/movies/${slug}/medium-cover.jpg`,
    backdropPath: `https://images.filmhost.net/assets/images/movies/${slug}/background.jpg`,
    rating: 7.9,
    voteCount: null,
    genres: [{name: 'Action', slug: 'action'}, {name: 'Drama', slug: 'drama'}],
    originalLanguage: 'en',
  };
}

function show(n: number): ShowSummary {
  const id = 9100000 + n;
  return {
    key: `tv:${id}`,
    type: 'tv',
    id,
    imdbId: `tt${id}`,
    slug: `harbor-lights-${n}`,
    title: `Harbor Lights ${n}`,
    episodeCount: 4,
    latestEpisode: {id: 2600000 + n, season: 1, episode: n, name: `Harbor Lights ${n} S01E0${n} 1080p WEB`, sizeBytes: 1610612736, seeds: 412, peers: 61, releasedAt: '2026-12-20T10:00:00.000Z'},
    updatedAt: '2026-12-20T10:00:00.000Z',
    thumbnailPath: null,
  };
}

const HERO: CatalogHeroItem[] = [{...summary(171802, 'Blade Runner 2099'), trailer: TRAILER}, {...summary(1458300, 'The Mosquito Bowl'), trailer: null}];

function rail(id: MovieRailId, prefix: number, extra: MovieSummary[] = []): CatalogRail {
  const kind = id === 'top-10' ? 'ranked' : id === 'just-added' ? 'landscape' : 'posters';
  return {id, kind, items: [...extra, ...[1, 2, 3, 4, 5].map((n) => summary(n + prefix, `${id} ${n}`))]};
}

function home(): CatalogHomeResponse {
  return {
    v: 2,
    generatedAt: '2026-12-15T10:00:00.000Z',
    hero: HERO,
    rails: [
      rail('just-added', 100),
      {id: 'latest-episodes', kind: 'shows', items: [1, 2, 3].map(show)},
      rail('top-10', 300),
      rail('uhd', 400),
      rail('top-rated', 500),
      rail('loved', 600),
    ],
  };
}

function listPage(page: number, items: MovieSummary[], hasMore: boolean): CatalogListResponse {
  return {v: 2, page, totalPages: hasMore ? page + 1 : page, totalResults: items.length, hasMore, results: items};
}

function titleResponse(base: MovieSummary, overrides: Partial<MovieTitle> = {}): MovieTitleResponse {
  return {
    v: 2,
    title: {
      ...base,
      posterLargePath: null,
      runtimeMinutes: 148,
      certification: 'R',
      imdbId: null,
      downloadCount: null,
      trailer: null,
      screenshots: [],
      cast: [],
      recommendations: [],
      ...overrides,
    },
  };
}

function seedSnapshot(kit: Kit, savedAt: number, data: CatalogHomeResponse = home()) {
  kit.kv.data.set('v2.cache.home', JSON.stringify({v: 1, d: {savedAt, data}}));
}

function serve(respond: Respond) {
  const calls: string[] = [];
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input));
    calls.push(url.pathname === '/api/v2/discover' ? `discover ${url.searchParams.get('genre')} ${url.searchParams.get('page')}` : url.pathname);
    return respond(url, init);
  };
  return calls;
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}}));
}

function pending(_url: URL, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  });
}

function notFound(): Promise<Response> {
  return json({error: {code: 'not_found', message: 'Not found'}}, 404);
}

function catalog(discover: (genre: string | null, page: number) => CatalogListResponse = () => listPage(1, [], false), title: (id: number) => Promise<Response> = notFound) {
  return (url: URL) => {
    if (url.pathname === '/api/v2/home') return json(home());
    if (url.pathname === '/api/v2/discover') return json(discover(url.searchParams.get('genre'), Number(url.searchParams.get('page'))));
    if (url.pathname.startsWith('/api/v2/title/movie/')) return title(Number(url.pathname.split('/').pop()));
    return notFound();
  };
}

function entry(id: number, name: string): LibraryEntry {
  const slug = name.toLowerCase().replace(/\W+/g, '-');
  return {key: `movie:${id}`, addedAt: 1, snapshot: {title: name, year: 1999, posterPath: null, slug}};
}

function loadHome(options: LoadOptions = {}) {
  const kit = createKit({web: options.web});
  const open = spy();
  const track = spy();
  const toggleWatchlist = spy(() => 'added');
  const entries = options.watchlist ?? [];
  const router = kit.mocks['expo-router'];
  const reanimated = kit.mocks['react-native-reanimated'];
  const hydration = options.hydrated === undefined ? {} : {'@/core/ui/layout/useWindowClass': {useHydrated: () => options.hydrated, useWindowClass: () => (options.hydrated ? 'expanded' : null)}};
  const mod = kit.load<typeof import('@/features/home/screens/HomeScreen')>('src/features/home/screens/HomeScreen.tsx', {
    ...hydration,
    'expo-router': {...router, useScrollToTop: spy(), useIsFocused: () => options.focused ?? true},
    'react-native-reanimated': {...reanimated, useReducedMotion: () => options.reduceMotion === true},
    '@/core/platform/telemetry/events': {track, contentId: (type: string, id: number) => `${type}:${id}`},
    '@/features/library/public/diary': {useDiary: <Selected,>(select: (entries: readonly DiaryEntry[]) => Selected) => select([])},
    '@/features/library/public/watchlist': {
      useWatchlist: <Selected,>(select: (entries: readonly LibraryEntry[]) => Selected) => select(entries),
      useInWatchlist: () => false,
      toggleWatchlist,
      removeFromWatchlist: spy(() => null),
      restoreWatchlistEntry: spy(),
    },
    '@/features/title/public/useOpenMedia': {useOpenMedia: () => open},
    '@/features/player/public/TrailerFrame': {TrailerFrame: (props: TrailerFrameProps) => React.createElement('TrailerFrame', props)},
    '@/features/anime/public/animeLink': {useAnimeLink: () => options.anime ?? null},
  });
  const {APP_NAME} = kit.load<typeof import('@/core/config/app')>('src/core/config/app.ts');
  return {kit, open, track, toggleWatchlist, appName: APP_NAME, HomeScreen: mod.HomeScreen};
}

function mount(HomeScreen: ComponentType) {
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = render(React.createElement(QueryClientProvider, {client}, React.createElement(HomeScreen)));
  cleanups.push(async () => {
    view.unmount();
    await client.cancelQueries();
    client.clear();
  });
  return Object.assign(view, {client});
}

async function settle(fakeTimers = false) {
  await act(async () => {
    for (let round = 0; round < 8; round += 1) {
      if (fakeTimers) mock.timers.tick(0);
      await new Promise((resolve) => setImmediate(resolve));
    }
  });
}

async function until(predicate: () => boolean, fakeTimers = false) {
  for (let round = 0; round < 60 && !predicate(); round += 1) await settle(fakeTimers);
  assert.ok(predicate(), 'the expected state never arrived');
  await settle(fakeTimers);
}

function headings(view: Rooted) {
  return hosts(view.root, 'Text').filter((node) => node.props.role === 'heading').map((node) => node.props.children);
}

function railData(view: Rooted, title: string): MediaRailItem[] | null {
  const region = findByProp(view.root, 'role', 'region').find((node) => headings({root: node})[0] === title);
  if (!region) return null;
  const [list] = hosts(region, 'FlatList');
  return list ? list.props.data : [];
}

function railTitles(view: Rooted, title: string): string[] | null {
  const data = railData(view, title);
  return data === null ? null : data.map((item) => (item.media.kind === 'title' ? item.media.title.title : item.media.snapshot.title));
}

function sectionSlots(view: Rooted) {
  return view.root.findAll((node) => typeof node.type === 'function' && node.type.name === 'SectionSlot');
}

function layoutSections(view: Rooted, height: number, viewport: number) {
  const [scroll] = hosts(view.root, 'ScrollView');
  act(() => {
    for (const slot of sectionSlots(view)) {
      const [host] = slot.findAll((node) => node.type === 'View' && typeof node.props.onLayout === 'function');
      host.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 360, height}}});
    }
    scroll.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 360, height: viewport}}});
  });
  return scroll;
}

function heroRegion(view: Rooted) {
  return findByProp(view.root, 'aria-label', 'Featured titles').find((node) => node.props.role === 'region');
}

function layoutHero(view: Rooted, width: number) {
  const [frame] = heroRegion(view)!.findAll((node) => node.type === 'View' && 'aria-live' in node.props);
  act(() => frame.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width, height: 400}}}));
}

function selectedSlides(view: Rooted) {
  return findByProp(view.root, 'role', 'group')
    .filter((node) => /^\d+ of \d+$/.test(node.props['aria-label']) && node.props['aria-hidden'] === false)
    .map((node) => `${node.props['aria-label']}: ${headings({root: node})[0]}`);
}

function button(view: Rooted, label: string) {
  return findByProp(view.root, 'role', 'button').find((node) => texts(node).includes(label) || node.props['aria-label'] === label);
}

afterEach(async () => {
  mock.timers.reset();
  for (const cleanup of cleanups.splice(0)) await cleanup();
  globalThis.fetch = originalFetch;
  onlineManager.setOnline(true);
});

test('loading: the first load shows the hero and every rail as skeletons under the wordmark bar, and asks only for /api/v2/home', async () => {
  const {appName, HomeScreen} = loadHome();
  const calls = serve(pending);
  const view = mount(HomeScreen);
  await settle();
  const shown = texts(view.root);
  assert.equal(findByProp(view.root, 'role', 'main').length, 1);
  assert.equal(headings(view)[0], appName);
  assert.ok(shown.includes('Loading Featured titles'));
  for (const title of [...SHELF_TITLES, ...GENRE_TITLES]) assert.ok(shown.includes(`Loading ${title}`), title);
  assert.equal(hosts(view.root, 'FlatList').length, 0);
  assert.equal(shown.includes("Couldn't load Home"), false);
  assert.equal(shown.includes("You're offline"), false);
  assert.deepEqual(calls, ['/api/v2/home']);
});

test('the Home anchor under a cold title page renders nothing until it hydrates, so the prerendered page carries no Home and asks for nothing', async () => {
  const calls = serve(pending);
  const hidden = mount(loadHome({focused: false, hydrated: false}).HomeScreen);
  await settle();
  assert.equal(hidden.root.findAll((node) => typeof node.type === 'string').length, 0);
  assert.deepEqual(calls, []);
  for (const [focused, hydrated] of [[true, false], [false, true]]) {
    const shown = mount(loadHome({focused, hydrated}).HomeScreen);
    await settle();
    assert.equal(findByProp(shown.root, 'role', 'main').length, 1, `focused ${focused}, hydrated ${hydrated}`);
  }
  assert.deepEqual(calls, ['/api/v2/home']);
});

test('for an entitled account the wordmark bar also carries v1\'s Anime entry as a top app bar action, at every width', async () => {
  for (const width of [390, 700]) {
    const {kit, HomeScreen} = loadHome({anime: {label: 'Anime', href: '/anime', icon: 'tv'}});
    kit.rn.setWindowDimensions({width});
    serve(pending);
    const view = mount(HomeScreen);
    await settle();
    const [action] = findByProp(view.root, 'aria-label', 'Anime').filter((node) => node.type === 'Pressable');
    assert.ok(action, String(width));
    assert.deepEqual(hosts(action, 'Glyph').map((node) => node.props.name), ['tv']);
    press(action);
    assert.deepEqual(kit.router.push.calls, [['/anime']]);
  }
  const {HomeScreen} = loadHome();
  serve(pending);
  const view = mount(HomeScreen);
  await settle();
  assert.equal(findByProp(view.root, 'aria-label', 'Anime').length, 0);
});

test('snapshot offline: a cold start without a connection renders the saved Home on the first frame with the offline copy', async () => {
  const {kit, appName, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now() - 3 * HOUR);
  onlineManager.setOnline(false);
  const calls = serve(catalog());
  const view = mount(HomeScreen);
  const first = texts(view.root);
  assert.ok(first.includes('Blade Runner 2099'));
  assert.ok(first.includes("You're offline. Showing picks from 3 hours ago."));
  assert.equal(first.includes('The Mosquito Bowl'), false);
  assert.equal(findByProp(view.root, 'role', 'status').filter((node) => node.props['aria-live'] === 'polite').length, 1);
  await settle();
  assert.deepEqual(calls, []);
  assert.ok(texts(view.root).includes("You're offline. Showing picks from 3 hours ago."));
  assert.deepEqual(headings(view), [appName, 'Blade Runner 2099', ...SHELF_TITLES, ...GENRE_TITLES]);
});

test('error with no snapshot: a failed first load shows the page error, and Try again refetches', async () => {
  const {appName, HomeScreen} = loadHome();
  const calls = serve(() => json({error: {code: 'upstream', message: 'Upstream failed'}}, 503));
  const view = mount(HomeScreen);
  await until(() => texts(view.root).includes("Couldn't load Home"));
  const shown = texts(view.root);
  assert.ok(shown.includes("Couldn't load Home"));
  assert.ok(shown.includes('Check your connection and try again.'));
  assert.equal(findByProp(view.root, 'role', 'alert').length, 1);
  assert.equal(shown.includes('Loading Featured titles'), false);
  assert.deepEqual(headings(view), ["Couldn't load Home"]);
  assert.ok(shown.includes(appName));
  press(button(view, 'Try again')!);
  await until(() => calls.length === 2);
  assert.deepEqual(calls, ['/api/v2/home', '/api/v2/home']);
});

test('the page error is the one level-1 heading on web too, inside the alert, in place of the page title and the wordmark heading', async () => {
  const {appName, HomeScreen} = loadHome({web: true});
  serve(() => json({error: {code: 'upstream', message: 'Upstream failed'}}, 503));
  const view = mount(HomeScreen);
  await until(() => texts(view.root).includes("Couldn't load Home"));
  const levelOne = hosts(view.root, 'Text').filter((node) => node.props.role === 'heading' && node.props['aria-level'] === 1);
  assert.deepEqual(levelOne.map((node) => node.props.children), ["Couldn't load Home"]);
  const [alert] = findByProp(view.root, 'role', 'alert');
  assert.equal(hosts(alert, 'Text')[0], levelOne[0]);
  assert.ok(texts(view.root).includes(appName));
  assert.equal(texts(view.root).includes('Home'), false);
});

test('offline with no snapshot: Home points to the library instead of loading forever', async () => {
  const {kit, HomeScreen} = loadHome();
  onlineManager.setOnline(false);
  const calls = serve(pending);
  const view = mount(HomeScreen);
  await settle();
  const shown = texts(view.root);
  assert.ok(shown.includes("You're offline"));
  assert.ok(shown.includes('Connect to the internet to browse. Your library is available offline.'));
  press(button(view, 'Open Library')!);
  assert.deepEqual(kit.router.push.calls, [['/library']]);
  assert.deepEqual(calls, []);
});

test('outage over a snapshot: the saved Home stays with the catalog copy and Try again', async () => {
  const {kit, appName, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now() - 2 * 24 * HOUR);
  const calls = serve(() => json({error: {code: 'upstream', message: 'Upstream failed'}}, 503));
  const view = mount(HomeScreen);
  await until(() => texts(view.root).includes(`${appName} can't reach its catalog right now. Showing picks from 2 days ago.`));
  assert.ok(texts(view.root).includes('Blade Runner 2099'));
  press(button(view, 'Try again')!);
  await until(() => calls.filter((path) => path === '/api/v2/home').length === 2);
  assert.equal(calls.filter((path) => path === '/api/v2/home').length, 2);
});

test('sections follow v1: hero, Just Added, the episodes strip, the four shelves, the 15 genre rails, then the watchlist', async () => {
  const {kit, appName, HomeScreen} = loadHome({web: true, watchlist: [entry(603, 'The Matrix')]});
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle();
  const shown = headings(view);
  assert.equal(shown[0], appName);
  assert.deepEqual(shown.slice(shown.indexOf('Blade Runner 2099')), ['Blade Runner 2099', ...SHELF_TITLES, ...GENRE_TITLES, 'Watchlist']);
  const seeAll = (title: string) => findByProp(view.root, 'aria-label', `See all ${title}`).map((node) => node.props.href);
  assert.deepEqual(seeAll('Just Added'), ['/search?sort=date_added']);
  assert.deepEqual(seeAll('Just Added Episodes'), ['/shows']);
  assert.deepEqual(seeAll('Top 10 of All Time'), ['/search?sort=download_count']);
  assert.deepEqual(seeAll('4K Ultra HD'), ['/search?quality=2160p&sort=download_count']);
  assert.deepEqual(seeAll('Critically Acclaimed'), ['/search?rating=7&sort=rating']);
  assert.deepEqual(seeAll('Loved by Viewers'), ['/search?sort=like_count']);
  assert.deepEqual(GENRE_TITLES.map((title) => seeAll(title)[0]), GENRE_SLUGS.map((slug) => `/search?genre=${slug}&sort=download_count`));
  assert.deepEqual(seeAll('Watchlist'), ['/library']);
  assert.equal(findByProp(view.root, 'aria-label', 'See all Featured titles').length, 0);
  assert.ok(texts(view.root).includes('Fresh from the catalog'));
  assert.ok(texts(view.root).includes('Pristine 2160p transfers'));
});

test('Just Added shows landscape cards with the New badge, and the episodes strip names the latest episode', async () => {
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle();
  const justAdded = railData(view, 'Just Added');
  assert.equal(justAdded!.length, 5);
  const cards = findByProp(view.root, 'aria-label', 'just-added 1, 2026, Movie, rated 7.9 out of 10, new');
  assert.equal(cards.length, 1);
  assert.equal(texts(view.root).filter((text) => text === 'New').length, 5);
  assert.deepEqual(railTitles(view, 'Just Added Episodes'), ['Harbor Lights 1', 'Harbor Lights 2', 'Harbor Lights 3']);
  for (const n of [1, 2, 3]) assert.ok(texts(view.root).includes(`Latest S01E0${n}`));
  assert.equal(findByProp(view.root, 'aria-label', 'Harbor Lights 2, TV show, Latest S01E02').length, 1);
});

test('the hero opens its title, plays the trailer only when tapped, and toggles the watchlist', async () => {
  const {kit, open, track, toggleWatchlist, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle();
  assert.equal(hosts(view.root, 'TrailerFrame').length, 0);
  press(button(view, 'More info')!);
  assert.equal(open.calls[0][0].title.key, 'movie:171802');
  assert.equal(hosts(view.root, 'TrailerFrame').length, 0);
  press(button(view, 'Watch trailer')!);
  const [frame] = hosts(view.root, 'TrailerFrame');
  assert.equal(frame.props.open, true);
  assert.equal(frame.props.surface, 'home');
  assert.equal(frame.props.titleKey, 'movie:171802');
  assert.equal(frame.props.video.key, TRAILER.key);
  act(() => frame.props.onClose());
  assert.equal(hosts(view.root, 'TrailerFrame')[0].props.open, false);
  press(findByProp(view.root, 'aria-label', 'Add Blade Runner 2099 to Watchlist')[0]);
  assert.equal(toggleWatchlist.calls[0][0], 'movie:171802');
  assert.deepEqual(track.calls.at(-1)![0], {name: 'watchlist_add', params: {content_type: 'movie', content_id: 'movie:171802', surface: 'home'}});
});

test('the hero shows its genres line and three-line overview at every width, and its button says Watch trailer, as v1\'s HeroBillboard did', async () => {
  for (const width of [390, 1280]) {
    const {kit, HomeScreen} = loadHome();
    kit.rn.setWindowDimensions({width, height: width < 600 ? 844 : 800});
    seedSnapshot(kit, Date.now());
    serve(catalog());
    const view = mount(HomeScreen);
    await settle();
    const [slide] = findByProp(view.root, 'role', 'group').filter((node) => /^1 of \d+$/.test(node.props['aria-label']));
    assert.ok(slide, `${width}px: no first slide`);
    const genres = hosts(slide, 'Text').find((node) => texts(node).join('') === 'Action / Drama');
    assert.ok(genres, `${width}px: no genres line`);
    assert.equal(genres.props.numberOfLines, 1, `${width}px`);
    const overview = hosts(slide, 'Text').find((node) => texts(node).join('') === 'Blade Runner 2099 overview');
    assert.ok(overview, `${width}px: no overview`);
    assert.equal(overview.props.numberOfLines, 3, `${width}px`);
    assert.ok(button({root: slide}, 'Watch trailer'), `${width}px: no Watch trailer`);
    assert.equal(texts(slide).includes('Play trailer'), false, `${width}px`);
  }
});

test('the active slide reads its title details for the trailer and the first screenshot, and shows the bare score', async () => {
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  const calls = serve(catalog(undefined, (id) => (id === 171802 ? json(titleResponse(HERO[0], {trailer: DETAILS_TRAILER, screenshots: [SCREENSHOT]})) : notFound())));
  const view = mount(HomeScreen);
  await until(() => texts(view.root).includes('2h 28m'));
  assert.deepEqual(calls.filter((path) => path.startsWith('/api/v2/title/')), ['/api/v2/title/movie/171802']);
  const shown = texts(view.root);
  assert.ok(shown.includes('7.9'));
  assert.equal(shown.includes('7.9/10'), false);
  assert.ok(shown.includes('2h 28m'));
  assert.equal(findByProp(view.root, 'aria-label', 'Rated 7.9 out of 10').length, 1);
  const art = heroRegion(view)!.findAll((node) => node.type === 'ExpoImage').map((node) => node.props.source.uri);
  assert.ok(art.some((uri) => uri.includes('medium-screenshot1.jpg')), art.join('\n'));
  press(button(view, 'Watch trailer')!);
  const [frame] = hosts(view.root, 'TrailerFrame');
  assert.equal(frame.props.video.key, DETAILS_TRAILER.key);
  assert.equal(frame.props.backdropPath, SCREENSHOT);
});

test('a details request in flight survives the slide strip mounting, so a cold Home asks once', async () => {
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  let answer = null as ((response: Response) => void) | null;
  const calls = serve(catalog(undefined, () => new Promise((resolve) => {
    answer = resolve;
  })));
  const view = mount(HomeScreen);
  await until(() => answer !== null);
  layoutHero(view, 360);
  await settle();
  answer!(new Response(JSON.stringify(titleResponse(HERO[0], {trailer: DETAILS_TRAILER, screenshots: [SCREENSHOT]})), {status: 200, headers: {'content-type': 'application/json'}}));
  await until(() => texts(view.root).includes('2h 28m'));
  assert.deepEqual(calls.filter((path) => path.startsWith('/api/v2/title/')), ['/api/v2/title/movie/171802']);
});

test('a slide whose details fail keeps the home trailer and asks once, even when the slide strip mounts', async () => {
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  const calls = serve(catalog());
  const view = mount(HomeScreen);
  await until(() => view.client.getQueryState(['v2', 'title', 'movie:171802'])?.status === 'error');
  layoutHero(view, 360);
  await settle();
  await settle();
  assert.deepEqual(calls.filter((path) => path.startsWith('/api/v2/title/')), ['/api/v2/title/movie/171802']);
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  press(button(view, 'Watch trailer')!);
  assert.equal(hosts(view.root, 'TrailerFrame')[0].props.video.key, TRAILER.key);
});

test('the hero rotates every 6.5 s with v1 timing, holds while paused, focused or hovered, and never opens a player on its own', async () => {
  mock.timers.enable({apis: ['setTimeout']});
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle(true);
  layoutHero(view, 360);
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  act(() => mock.timers.tick(6499));
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  act(() => mock.timers.tick(1));
  assert.deepEqual(selectedSlides(view), ['2 of 2: The Mosquito Bowl']);
  act(() => mock.timers.tick(520 + 6500));
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  press(button(view, 'Pause featured titles')!);
  act(() => mock.timers.tick(20_000));
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  press(button(view, 'Play featured titles')!);
  act(() => mock.timers.tick(6500));
  assert.deepEqual(selectedSlides(view), ['2 of 2: The Mosquito Bowl']);
  act(() => heroRegion(view)!.props.onFocus());
  act(() => mock.timers.tick(20_000));
  assert.deepEqual(selectedSlides(view), ['2 of 2: The Mosquito Bowl']);
  act(() => heroRegion(view)!.props.onBlur());
  act(() => heroRegion(view)!.props.onPointerEnter());
  act(() => mock.timers.tick(20_000));
  assert.deepEqual(selectedSlides(view), ['2 of 2: The Mosquito Bowl']);
  act(() => heroRegion(view)!.props.onPointerLeave());
  act(() => mock.timers.tick(520 + 6500));
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  press(button(view, 'Next featured movie')!);
  assert.deepEqual(selectedSlides(view), ['2 of 2: The Mosquito Bowl']);
  press(findByProp(view.root, 'aria-label', 'Featured: Blade Runner 2099')[0]);
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  assert.equal(hosts(view.root, 'TrailerFrame').length, 0);
});

test('the hero stops rotating once scrolled out of view', async () => {
  mock.timers.enable({apis: ['setTimeout']});
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle(true);
  layoutHero(view, 360);
  const scroll = layoutSections(view, 400, 700);
  act(() => scroll.props.onScroll({nativeEvent: {contentOffset: {x: 0, y: 401}}}));
  act(() => mock.timers.tick(20_000));
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  act(() => scroll.props.onScroll({nativeEvent: {contentOffset: {x: 0, y: 0}}}));
  act(() => mock.timers.tick(6500));
  assert.deepEqual(selectedSlides(view), ['2 of 2: The Mosquito Bowl']);
});

test('under reduced motion the hero never rotates and offers no pause control, but previous and next still work', async () => {
  mock.timers.enable({apis: ['setTimeout']});
  const {kit, HomeScreen} = loadHome({reduceMotion: true});
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle(true);
  layoutHero(view, 360);
  act(() => mock.timers.tick(60_000));
  assert.deepEqual(selectedSlides(view), ['1 of 2: Blade Runner 2099']);
  assert.equal(button(view, 'Pause featured titles'), undefined);
  press(button(view, 'Next featured movie')!);
  assert.deepEqual(selectedSlides(view), ['2 of 2: The Mosquito Bowl']);
  assert.equal(hosts(view.root, 'TrailerFrame').length, 0);
});

test('on web only the shown slide keeps its controls in the tab order, and the tab stops follow the selection', async () => {
  const {kit, HomeScreen} = loadHome({web: true});
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle();
  layoutHero(view, 360);
  await settle();
  const tabStops = () => findByProp(view.root, 'role', 'group')
    .filter((node) => /^\d+ of \d+$/.test(node.props['aria-label']))
    .map((slide) => {
      const controls = hosts(slide, 'Pressable');
      const reachable = controls.filter((node) => node.props.tabIndex !== -1).length;
      return `${slide.props['aria-label']}${slide.props['aria-hidden'] ? ' hidden' : ''}: ${reachable} of ${controls.length}`;
    });
  assert.deepEqual(tabStops(), ['1 of 2: 4 of 4', '2 of 2 hidden: 0 of 3', '1 of 2 hidden: 0 of 4']);
  press(button(view, 'Next featured movie')!);
  await settle();
  assert.deepEqual(tabStops(), ['1 of 2 hidden: 0 of 4', '2 of 2: 3 of 3', '1 of 2 hidden: 0 of 4']);
});

test('genre rails make no request until they near the viewport, then load one at a time in v1 order', async () => {
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  const calls = serve(catalog((genre) => listPage(1, [1, 2, 3, 4, 5, 6].map((n) => summary(9000 + GENRE_SLUGS.indexOf(genre) * 100 + n, `${genre} ${n}`)), false)));
  const view = mount(HomeScreen);
  await settle();
  const discover = () => calls.filter((path) => path.startsWith('discover'));
  assert.deepEqual(discover(), []);
  const scroll = layoutSections(view, 300, 700);
  await settle();
  assert.deepEqual(discover(), []);
  act(() => scroll.props.onScroll({nativeEvent: {contentOffset: {x: 0, y: 1500}}}));
  await until(() => railTitles(view, 'Animation')?.length === 6);
  assert.deepEqual(discover(), ['discover action 1', 'discover adventure 1', 'discover animation 1']);
  assert.deepEqual(railTitles(view, 'Action'), [1, 2, 3, 4, 5, 6].map((n) => `action ${n}`));
  assert.equal(railData(view, 'Comedy')!.length, 0);
  act(() => scroll.props.onScroll({nativeEvent: {contentOffset: {x: 0, y: 1800}}}));
  await until(() => railTitles(view, 'Comedy')?.length === 6);
  assert.deepEqual(discover().slice(3), ['discover comedy 1']);
});

test('every shelf skips titles shown above it, the hero included, and a thin genre rail reads more pages', async () => {
  const {kit, HomeScreen} = loadHome();
  const data = home();
  data.rails[0] = rail('just-added', 100, [HERO[0]]);
  data.rails[2] = rail('top-10', 300, [summary(101, 'just-added 1')]);
  seedSnapshot(kit, Date.now(), data);
  const echo = [HERO[1], summary(101, 'just-added 1'), summary(301, 'top-10 1'), summary(7001, 'Action new 1'), summary(7002, 'Action new 2')];
  const pages: Record<string, CatalogListResponse | undefined> = {
    'action 1': listPage(1, echo, true),
    'action 2': listPage(2, [summary(7001, 'Action new 1'), summary(7003, 'Action new 3'), summary(7004, 'Action new 4'), summary(7005, 'Action new 5')], false),
    'adventure 1': listPage(1, [summary(7004, 'Action new 4'), ...[1, 2, 3, 4, 5].map((n) => summary(7100 + n, `Adventure ${n}`))], false),
  };
  const calls = serve(catalog((genre, page) => pages[`${genre} ${page}`] ?? listPage(page, [], false)));
  const view = mount(HomeScreen);
  await settle();
  const scroll = layoutSections(view, 300, 700);
  assert.equal(railTitles(view, 'Just Added')!.includes('Blade Runner 2099'), false);
  assert.deepEqual(railTitles(view, 'Just Added'), [1, 2, 3, 4, 5].map((n) => `just-added ${n}`));
  assert.deepEqual(railTitles(view, 'Top 10 of All Time'), [1, 2, 3, 4, 5].map((n) => `top-10 ${n}`));
  act(() => scroll.props.onScroll({nativeEvent: {contentOffset: {x: 0, y: 1500}}}));
  await until(() => railTitles(view, 'Adventure')?.length === 5);
  assert.deepEqual(calls.filter((path) => path.startsWith('discover')).slice(0, 3), ['discover action 1', 'discover action 2', 'discover adventure 1']);
  assert.deepEqual(railTitles(view, 'Action'), ['Action new 1', 'Action new 2', 'Action new 3', 'Action new 4', 'Action new 5']);
  assert.deepEqual(railTitles(view, 'Adventure'), [1, 2, 3, 4, 5].map((n) => `Adventure ${n}`));
});

test('a failed genre rail shows an inline error, and Try again reads it again', async () => {
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  let fail = true;
  const calls = serve((url) => {
    if (url.pathname === '/api/v2/discover' && url.searchParams.get('genre') === 'action' && fail) return json({error: {code: 'upstream', message: 'Upstream failed'}}, 503);
    return catalog((genre) => listPage(1, [1, 2, 3, 4, 5].map((n) => summary(8000 + GENRE_SLUGS.indexOf(genre) * 100 + n, `${genre} ${n}`)), false))(url);
  });
  const view = mount(HomeScreen);
  await settle();
  const scroll = layoutSections(view, 300, 700);
  act(() => scroll.props.onScroll({nativeEvent: {contentOffset: {x: 0, y: 1500}}}));
  await until(() => texts(view.root).includes("Couldn't load Action."));
  fail = false;
  const region = findByProp(view.root, 'role', 'region').find((node) => headings({root: node})[0] === 'Action');
  press(findByProp(region!, 'role', 'button').find((node) => texts(node).includes('Try again'))!);
  await until(() => railTitles(view, 'Action')?.length === 5);
  assert.deepEqual(railTitles(view, 'Action'), [1, 2, 3, 4, 5].map((n) => `action ${n}`));
  assert.equal(calls.filter((path) => path === 'discover action 1').length, 2);
});

test('the watchlist rail uses v1 landscape cards for every entry, with the backdrop or else the poster in the wide frame', async () => {
  const backdropped = entry(603, 'The Matrix');
  backdropped.snapshot = {...backdropped.snapshot, posterPath: '/matrixposter1.jpg', backdropPath: '/matrixbackdrop.jpg', rating: 8.7, genres: ['Action', 'Sci-Fi']};
  const posterOnly = {...entry(604, 'The Matrix Reloaded'), snapshot: {...entry(604, 'The Matrix Reloaded').snapshot, posterPath: '/reloadedposter.jpg'}};
  const {kit, HomeScreen} = loadHome({watchlist: [backdropped, posterOnly]});
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle();
  layoutSections(view, 300, 20_000);
  await settle();
  const [rail] = view.root.findAll((node) => typeof node.type === 'function' && node.type.name === 'Rail' && node.props.title === 'Watchlist');
  assert.ok(rail, 'no watchlist rail');
  assert.equal(rail.props.variant, 'landscape');
  assert.equal('posterFallback' in rail.props, false);
  const region = findByProp(view.root, 'role', 'region').find((node) => headings({root: node})[0] === 'Watchlist');
  const frames = (ratio: number) => region!.findAll((node) => node.type === 'View' && [node.props.style].flat(Infinity).some((style) => style?.aspectRatio === ratio)).length;
  assert.equal(frames(16 / 9), 2);
  assert.equal(frames(2 / 3), 0);
  const uris = hosts(region!, 'ExpoImage').map((node) => node.props.source.uri);
  assert.ok(uris.some((uri) => uri.includes('matrixbackdrop')));
  assert.ok(uris.some((uri) => uri.includes('reloadedposter')));
  assert.equal(uris.some((uri) => uri.includes('matrixposter1')), false);
});

test('the watchlist rail reads the local library, stays hidden while empty, and comes last', async () => {
  const {kit, HomeScreen} = loadHome({watchlist: [entry(603, 'The Matrix'), entry(604, 'The Matrix Reloaded')]});
  seedSnapshot(kit, Date.now());
  serve(catalog());
  const view = mount(HomeScreen);
  await settle();
  assert.equal(headings(view).at(-1), 'Watchlist');
  layoutSections(view, 300, 20_000);
  await settle();
  assert.deepEqual(railTitles(view, 'Watchlist'), ['The Matrix', 'The Matrix Reloaded']);
  const empty = loadHome();
  seedSnapshot(empty.kit, Date.now());
  const second = mount(empty.HomeScreen);
  await settle();
  assert.equal(headings(second).includes('Watchlist'), false);
});
