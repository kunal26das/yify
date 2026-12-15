const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {QueryClient, QueryClientProvider, onlineManager} = require('@tanstack/react-query');
const {React, act, createKit, findByProp, hosts, press, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');

const HOUR = 60 * 60 * 1000;
const GENRES = [{id: 28, name: 'Action', types: ['movie']}, {id: 10765, name: 'Sci-Fi & Fantasy', types: ['tv']}];
const TRAILER = {key: 'dQw4w9WgXcQ', type: 'Trailer', name: 'Official Trailer', official: true, language: 'en', publishedAt: null};
const originalFetch = globalThis.fetch;
const cleanups = [];

function summary(id, name, type = 'movie') {
  return {
    key: `${type}:${id}`,
    type,
    id,
    slug: name.toLowerCase().replace(/\W+/g, '-'),
    title: name,
    originalTitle: name,
    year: 2026,
    releaseDate: null,
    overview: `${name} overview`,
    posterPath: '/poster12345.jpg',
    backdropPath: '/backdrop1234.jpg',
    rating: 7.9,
    voteCount: 900,
    genreIds: [],
    originalLanguage: 'en',
  };
}

function rail(id, prefix, type = 'movie') {
  return {id, kind: id === 'trending' ? 'ranked' : 'posters', items: [1, 2, 3].map((n) => summary(n + prefix, `${id} ${n}`, type))};
}

function home(region = 'IN') {
  return {
    v: 2,
    region,
    generatedAt: '2026-12-15T10:00:00.000Z',
    hero: [{...summary(171802, 'Blade Runner 2099', 'tv'), trailer: TRAILER}, {...summary(1458300, 'The Mosquito Bowl'), trailer: TRAILER}],
    rails: [
      rail('trending', 100),
      rail('popular-movies', 200),
      rail('in-theaters', 300),
      rail('streaming-now', 400),
      rail('popular-tv', 500, 'tv'),
      rail('acclaimed', 600),
      rail('new-episodes', 700, 'tv'),
    ],
  };
}

function seedSnapshot(kit, savedAt, data = home()) {
  kit.kv.data.set(`v2.cache.home.${data.region}`, JSON.stringify({v: 1, d: {savedAt, data}}));
}

function serve(respond) {
  const calls = [];
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    return respond(url, init);
  };
  return calls;
}

function json(body, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}}));
}

function pending(_url, init) {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal.reason));
  });
}

function loadHome(options = {}) {
  const kit = createKit({web: options.web});
  const open = spy();
  const track = spy();
  const toggleWatchlist = spy(() => 'added');
  const router = kit.mocks['expo-router'];
  const mod = kit.load('src/features/home/screens/HomeScreen.tsx', {
    'expo-router': {...router, useScrollToTop: spy(), useIsFocused: () => true},
    '@/core/platform/telemetry/events': {track, contentId: (type, id) => `${type}:${id}`},
    '@/features/settings/public/region': {useEffectiveRegion: () => 'IN'},
    '@/features/settings/public/streaming': {
      useMyServices: () => options.services ?? [],
      useProviderCatalog: () => ({providers: [], status: 'ready', retry: spy()}),
    },
    '@/features/search/public/useGenres': {useGenres: () => ({genres: GENRES, status: 'ready', retry: spy()})},
    '@/features/library/public/diary': {useDiary: (select) => select([])},
    '@/features/library/public/watchlist': {
      useInWatchlist: () => false,
      toggleWatchlist,
      removeFromWatchlist: spy(() => null),
      restoreWatchlistEntry: spy(),
    },
    '@/features/title/public/useOpenMedia': {useOpenMedia: () => open},
    '@/features/player/public/TrailerFrame': {TrailerFrame: (props) => React.createElement('TrailerFrame', props)},
  });
  const {APP_NAME} = kit.load('src/core/config/app.ts');
  return {kit, open, track, toggleWatchlist, appName: APP_NAME, HomeScreen: mod.HomeScreen};
}

function mount(HomeScreen) {
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = render(React.createElement(QueryClientProvider, {client}, React.createElement(HomeScreen)));
  cleanups.push(async () => {
    view.unmount();
    await client.cancelQueries();
    client.clear();
  });
  return view;
}

async function settle() {
  await act(async () => {
    for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function headings(view) {
  return hosts(view.root, 'Text').filter((node) => node.props.role === 'heading').map((node) => node.props.children);
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  globalThis.fetch = originalFetch;
  onlineManager.setOnline(true);
});

test('loading: the first load shows skeleton sections under the wordmark bar, with no error or offline state', async () => {
  const {appName, HomeScreen} = loadHome();
  const calls = serve(pending);
  const view = mount(HomeScreen);
  await settle();
  const shown = texts(view.root);
  assert.equal(findByProp(view.root, 'role', 'main').length, 1);
  assert.equal(headings(view)[0], appName);
  assert.ok(shown.includes('Loading Featured today'));
  for (const title of ['New on streaming', 'Trending this week', 'Popular movies', 'In theaters', 'New episodes', 'Critically acclaimed']) {
    assert.ok(shown.includes(`Loading ${title}`), title);
  }
  assert.ok(findByProp(view.root, 'aria-busy', true).length >= 7);
  assert.equal(hosts(view.root, 'FlatList').length, 0);
  assert.equal(shown.includes("Couldn't load Home"), false);
  assert.equal(shown.includes("You're offline"), false);
  assert.deepEqual(calls, ['/api/v2/home']);
});

test('snapshot offline: a cold start without a connection renders the saved Home on the first frame with the offline copy', async () => {
  const {kit, appName, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now() - 3 * HOUR);
  onlineManager.setOnline(false);
  const calls = serve((url) => json(home()));
  const view = mount(HomeScreen);
  const first = texts(view.root);
  assert.ok(first.includes('Blade Runner 2099'));
  assert.ok(first.includes("You're offline. Showing picks from 3 hours ago."));
  assert.equal(first.includes('The Mosquito Bowl'), false);
  assert.equal(findByProp(view.root, 'role', 'status').filter((node) => node.props['aria-live'] === 'polite').length, 1);
  await settle();
  assert.deepEqual(calls, []);
  assert.ok(texts(view.root).includes("You're offline. Showing picks from 3 hours ago."));
  assert.deepEqual(headings(view), [appName, 'Blade Runner 2099', 'New on streaming', 'Trending this week', 'Popular movies', 'In theaters', 'New episodes', 'Critically acclaimed', 'Browse by genre']);
});

test('error with no snapshot: a failed first load shows the page error, and Try again refetches', async () => {
  const {appName, HomeScreen} = loadHome();
  const calls = serve(() => json({error: {code: 'upstream', message: 'Upstream failed'}}, 503));
  const view = mount(HomeScreen);
  await settle();
  const shown = texts(view.root);
  assert.ok(shown.includes("Couldn't load Home"));
  assert.ok(shown.includes('Check your connection and try again.'));
  assert.equal(findByProp(view.root, 'role', 'alert').length, 1);
  assert.equal(shown.includes('Loading Featured today'), false);
  assert.deepEqual(headings(view), [appName]);
  const retry = hosts(view.root, 'Text').find((node) => node.props.children === 'Try again');
  assert.ok(retry);
  const button = findByProp(view.root, 'role', 'button').find((node) => texts(node).includes('Try again'));
  press(button);
  await settle();
  assert.deepEqual(calls, ['/api/v2/home', '/api/v2/home']);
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
  const library = findByProp(view.root, 'role', 'button').find((node) => texts(node).includes('Open Library'));
  press(library);
  assert.deepEqual(kit.router.push.calls, [['/library']]);
  assert.deepEqual(calls, []);
});

test('outage over a snapshot: the saved Home stays with the catalog copy and Try again', async () => {
  const {kit, appName, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now() - 2 * 24 * HOUR);
  const calls = serve(() => json({error: {code: 'upstream', message: 'Upstream failed'}}, 503));
  const view = mount(HomeScreen);
  await settle();
  assert.ok(texts(view.root).includes(`${appName} can't reach its catalog right now. Showing picks from 2 days ago.`));
  assert.ok(texts(view.root).includes('Blade Runner 2099'));
  const retry = findByProp(view.root, 'role', 'button').find((node) => texts(node).includes('Try again'));
  press(retry);
  await settle();
  assert.equal(calls.filter((path) => path === '/api/v2/home').length, 2);
});

test('the featured card opens the title, plays the trailer in TrailerFrame and toggles the watchlist', async () => {
  const {kit, open, track, toggleWatchlist, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  serve((url) => (url.pathname === '/api/v2/home' ? json(home()) : json({error: {code: 'not_found', message: 'Not found'}}, 404)));
  const view = mount(HomeScreen);
  await settle();
  assert.equal(hosts(view.root, 'TrailerFrame').length, 0);
  const [card] = findByProp(view.root, 'aria-label', 'Featured today: Blade Runner 2099, 2026, TV show, rated 7.9 out of 10');
  press(card);
  assert.equal(open.calls[0][0].title.key, 'tv:171802');
  press(findByProp(view.root, 'role', 'button').find((node) => texts(node).includes('Play trailer')));
  const [frame] = hosts(view.root, 'TrailerFrame');
  assert.equal(frame.props.open, true);
  assert.equal(frame.props.surface, 'home');
  assert.equal(frame.props.titleKey, 'tv:171802');
  assert.equal(frame.props.video.key, TRAILER.key);
  act(() => frame.props.onClose());
  assert.equal(hosts(view.root, 'TrailerFrame')[0].props.open, false);
  press(findByProp(view.root, 'accessibilityRole', 'togglebutton').find((node) => texts(node).includes('Watchlist')));
  assert.equal(toggleWatchlist.calls[0][0], 'tv:171802');
  assert.deepEqual(track.calls.at(-1)[0], {name: 'watchlist_add', params: {content_type: 'tv', content_id: 'tv:171802', surface: 'home'}});
});

test('See all links match B4.1 and the Popular toggle is kept in v2.ui.home', async () => {
  const {kit, HomeScreen} = loadHome({web: true});
  seedSnapshot(kit, Date.now());
  serve((url) => (url.pathname === '/api/v2/home' ? json(home()) : json({error: {code: 'not_found', message: 'Not found'}}, 404)));
  const view = mount(HomeScreen);
  await settle();
  const seeAll = (title) => findByProp(view.root, 'aria-label', `See all ${title}`).map((node) => node.props.href);
  assert.deepEqual(seeAll('New on streaming'), ['/search?type=movie&monetization=stream&sort=release']);
  assert.deepEqual(seeAll('Popular movies'), ['/search?type=movie']);
  assert.deepEqual(seeAll('Critically acclaimed'), ['/search?type=movie&sort=rating']);
  assert.deepEqual(seeAll('Trending this week'), []);
  assert.deepEqual(seeAll('In theaters'), []);
  assert.deepEqual(seeAll('New episodes'), []);
  assert.deepEqual(findByProp(view.root, 'href', '/settings/streaming').length, 1);
  assert.deepEqual(GENRES.map((genre) => findByProp(view.root, 'href', `/search?type=${genre.types[0]}&genres=${genre.id}`).length), [1, 1]);
  const [toggle] = findByProp(view.root, 'role', 'radiogroup');
  assert.equal(toggle.props['aria-label'], 'Show popular movies or TV');
  press(findByProp(view.root, 'role', 'radio').find((node) => node.props['aria-label'] === 'TV'));
  assert.deepEqual(JSON.parse(kit.kv.data.get('v2.ui.home')).d, {popular: 'tv'});
  assert.deepEqual(seeAll('Popular TV'), ['/search?type=tv']);
});

test('rails mount their lists only near the viewport and stay mounted', async () => {
  const {kit, HomeScreen} = loadHome();
  seedSnapshot(kit, Date.now());
  serve((url) => (url.pathname === '/api/v2/home' ? json(home()) : json({error: {code: 'not_found', message: 'Not found'}}, 404)));
  const view = mount(HomeScreen);
  await settle();
  const lists = () => hosts(view.root, 'FlatList').length;
  assert.equal(lists(), 2);
  const [scroll] = hosts(view.root, 'ScrollView');
  const slots = scroll.findAll((node) => node.type === 'View' && typeof node.props.onLayout === 'function');
  assert.equal(slots.length, 8);
  act(() => {
    slots.forEach((slot, index) => slot.props.onLayout({nativeEvent: {layout: {x: 0, y: index * 400, width: 360, height: 380}}}));
    scroll.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 360, height: 700}}});
  });
  assert.equal(lists(), 3);
  act(() => scroll.props.onScroll({nativeEvent: {contentOffset: {x: 0, y: 1000}}}));
  assert.equal(lists(), 6);
  act(() => scroll.props.onScroll({nativeEvent: {contentOffset: {x: 0, y: 0}}}));
  assert.equal(lists(), 6);
});
