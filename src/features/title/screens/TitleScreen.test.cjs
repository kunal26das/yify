const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {QueryClient, QueryClientProvider} = require('@tanstack/react-query');
const {React, act, createKit, findByProp, hosts, press, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');

const MOVIE = require('../../../server/fixtures/v2/title.movie.603.json').title;
const SHOW = require('../../../server/fixtures/v2/title.tv.1399.json').title;
const IN_603 = require('../../../server/fixtures/v2/availability.IN.json').items['movie:603'];
const {appName: APP_NAME} = require('../../../../config/brand.json');
const IN_AVAILABILITY = {...IN_603, region: 'IN'};
const originalFetch = globalThis.fetch;
const cleanups = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  globalThis.fetch = originalFetch;
});

function viewOf(details, overrides = {}) {
  return {key: details === null ? 'movie:603' : details.key, details, header: details, status: 'ready', refreshFailed: false, retry: spy(), ...overrides};
}

function availabilityOf(availability, status = 'ready') {
  return {availability, status, updatedAt: availability === null ? null : 1, retry: spy()};
}

function setup(options = {}) {
  const kit = createKit({web: options.web === true});
  if (options.size) kit.rn.setWindowDimensions(options.size);
  const state = {
    view: options.view,
    availability: options.availability ?? availabilityOf(null, 'loading'),
    inWatchlist: options.inWatchlist === true,
    watched: options.watched ?? {watched: false, latest: null, count: 0},
    toggle: options.toggle ?? 'added',
    session: {account: options.account ?? null},
  };
  const removed = {key: 'movie:603', snapshot: {title: 'The Matrix', year: 1999, posterPath: null, slug: 'the-matrix'}, addedAt: 1, updatedAt: 1};
  const entry = {id: 'diary-1', key: 'movie:603'};
  const calls = {
    track: spy(),
    showSnackbar: spy(),
    undo: spy(),
    toggleWatchlist: spy(() => state.toggle),
    removeFromWatchlist: spy(() => removed),
    restoreWatchlistEntry: spy(),
    logWatch: spy(() => options.logResult ?? entry),
    shareLink: spy(() => Promise.resolve(options.shareOutcome ?? 'shared')),
    openUrl: spy(() => Promise.resolve(true)),
    openMedia: spy(),
    recordView: spy(),
  };
  const sheets = {diary: [], list: [], trailer: [], countries: [], services: []};
  const stub = (name, sink) => {
    function Stub(props) {
      sink.push(props);
      return React.createElement(name, props);
    }
    return Stub;
  };
  const reanimated = kit.mocks['react-native-reanimated'];
  const screenHooks = options.realQueries ? {} : {
    '../hooks/useTitle': {useTitle: () => state.view},
    '../public/useAvailability': {useAvailability: () => state.availability},
  };
  const mod = kit.load('src/features/title/screens/TitleScreen.tsx', {
    'react-native-reanimated': {...reanimated, default: reanimated.default, useAnimatedScrollHandler: () => undefined},
    ...screenHooks,
    '../hooks/useRecordView': {useRecordView: calls.recordView},
    '../public/useOpenMedia': {useOpenMedia: () => calls.openMedia},
    '@/core/platform/telemetry/events': {track: calls.track, contentId: (type, id) => `${type}:${id}`},
    '@/core/ui/components/SnackbarHost': {showSnackbar: calls.showSnackbar, useUndoSnackbar: () => calls.undo},
    '@/core/platform/share': {shareLink: calls.shareLink},
    '@/core/platform/openUrl': {openUrl: calls.openUrl},
    '@/features/account/public/session': {getSession: () => state.session},
    '@/features/library/public/watchlist': {
      useInWatchlist: () => state.inWatchlist,
      toggleWatchlist: calls.toggleWatchlist,
      removeFromWatchlist: calls.removeFromWatchlist,
      restoreWatchlistEntry: calls.restoreWatchlistEntry,
    },
    '@/features/library/public/diary': {useWatched: () => state.watched, logWatch: calls.logWatch},
    '@/features/library/public/DiarySheet': {DiarySheet: stub('DiarySheet', sheets.diary)},
    '@/features/library/public/AddToListSheet': {AddToListSheet: stub('AddToListSheet', sheets.list)},
    '@/features/player/public/TrailerFrame': {TrailerFrame: stub('TrailerFrame', sheets.trailer)},
    '@/features/settings/public/region': {useEffectiveRegion: () => 'IN'},
    '@/features/settings/public/streaming': {useMyServices: () => options.services ?? [], useRegions: () => ({regions: [{code: 'IN', name: 'India'}], status: 'ready', retry: () => undefined})},
    '@/features/settings/public/CountryPickerSheet': {CountryPickerSheet: stub('CountryPickerSheet', sheets.countries)},
    '@/features/settings/public/ServicesPickerSheet': {ServicesPickerSheet: stub('ServicesPickerSheet', sheets.services)},
  });
  const element = () => React.createElement(mod.TitleScreen, {titleKey: options.titleKey ?? state.view.key, initialData: null});
  return {kit, mod, state, calls, sheets, removed, entry, element};
}

function byLabel(root, label) {
  const [node] = findByProp(root, 'aria-label', label);
  assert.ok(node, `nothing labelled ${label}`);
  return node;
}

function inModal(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'Modal') return true;
  }
  return false;
}

function headings(root, level) {
  return hosts(root, 'Text')
    .filter((node) => node.props.role === 'heading' && (level === undefined || node.props['aria-level'] === level) && !inModal(node))
    .map((node) => [].concat(node.props.children).join(''));
}

function snackbars(calls) {
  return calls.showSnackbar.calls.map(([request]) => request);
}

test('the page shows the title as the single H1, the meta line, actions, Where to watch, Cast, More like this and Details', () => {
  const {element} = setup({web: true, availability: availabilityOf(IN_AVAILABILITY), view: viewOf(MOVIE)});
  const view = render(element());
  assert.deepEqual(headings(view.root, 1), ['The Matrix']);
  const shown = texts(view.root);
  assert.ok(shown.includes('1999 · 2h 16m · R'));
  const sections = headings(view.root, 2);
  assert.deepEqual(sections, ['Where to watch', 'Overview', 'Cast', 'More like this', 'Images', 'Details']);
  assert.deepEqual(headings(view.root, 3), ['Stream', 'Rent', 'Buy']);
  assert.ok(shown.includes('Play trailer'));
  for (const label of ['Watchlist', 'Mark watched', 'Add to list', 'Share']) byLabel(view.root, label);
  assert.ok(shown.includes('Directors: '));
  assert.equal(findByProp(view.root, 'href', '/person/9340-lana-wachowski').length, 1);
});

test('Where to watch lists Your services first, then Stream, Rent and Buy, without repeating a provider from Your services', () => {
  const {element} = setup({services: [119, 2], availability: availabilityOf(IN_AVAILABILITY), view: viewOf(MOVIE)});
  const view = render(element());
  const [region] = findByProp(view.root, 'role', 'region').filter((node) => texts(node).includes('Where to watch'));
  assert.deepEqual(headings(region), ['Where to watch', 'Your services', 'Stream', 'Rent', 'Buy']);
  const tiles = findByProp(region, 'role', 'link').map((node) => node.props['aria-label']).filter(Boolean);
  assert.deepEqual(tiles.map((label) => label.replace('. Opens viewing options in your browser.', '')), [
    'Amazon Prime Video, Stream',
    'Apple TV Store, Rent',
    'JioHotstar, Stream',
    'Amazon Prime Video with Ads, Stream',
    'YouTube, Rent',
    'Amazon Video, Rent',
    'YouTube, Buy',
  ]);
  assert.ok(texts(region).includes('Amazon Prime Video · Stream'));
  assert.ok(texts(region).includes('Streaming data from JustWatch'));
});

test('a title with no offers explains it and offers to change the country', () => {
  const empty = {region: 'IN', offers: {stream: [], free: [], ads: [], rent: [], buy: []}, link: null, attribution: 'JustWatch'};
  const {element, sheets} = setup({availability: availabilityOf(empty), view: viewOf(MOVIE)});
  const view = render(element());
  assert.ok(texts(view.root).includes('Not available to stream, rent or buy in India right now.'));
  const change = hosts(view.root, 'Pressable').find((node) => texts(node).includes('Change country'));
  press(change);
  assert.equal(sheets.countries.at(-1).open, true);
});

test('the first signed-out watchlist add shows the sign-in hint once; the next add says Added to Watchlist', () => {
  const {element, calls, kit} = setup({availability: availabilityOf(IN_AVAILABILITY), view: viewOf(MOVIE)});
  const view = render(element());
  press(byLabel(view.root, 'Watchlist'));
  press(byLabel(view.root, 'Watchlist'));
  assert.equal(calls.toggleWatchlist.calls.length, 2);
  assert.deepEqual(calls.toggleWatchlist.calls[0], ['movie:603', {title: 'The Matrix', year: 1999, posterPath: MOVIE.posterPath, slug: 'the-matrix'}]);
  const [hint, added] = snackbars(calls);
  assert.equal(hint.message, 'Saved on this device. Sign in to sync.');
  assert.equal(hint.duration, 'long');
  assert.equal(hint.action.label, 'Sign in');
  act(() => hint.action.onPress());
  assert.deepEqual(kit.router.push.calls, [['/you']]);
  assert.deepEqual(added, {message: 'Added to Watchlist', duration: 'short'});
  assert.deepEqual(calls.track.calls.map(([event]) => event.name), ['watchlist_add', 'watchlist_add']);
  assert.deepEqual(calls.track.calls[0][0].params, {content_type: 'movie', content_id: 'movie:603', surface: 'other'});
});

test('a signed-in add never shows the hint, and a full watchlist says so', () => {
  const signedIn = setup({account: {uid: 'u1'}, view: viewOf(MOVIE)});
  press(byLabel(render(signedIn.element()).root, 'Watchlist'));
  assert.deepEqual(snackbars(signedIn.calls), [{message: 'Added to Watchlist', duration: 'short'}]);
  const full = setup({toggle: 'full', view: viewOf(MOVIE)});
  press(byLabel(render(full.element()).root, 'Watchlist'));
  assert.equal(snackbars(full.calls)[0].message, 'Your watchlist is full (2,000 titles). Remove some titles to add more.');
  assert.equal(full.calls.track.calls.length, 0);
});

test('removing from the watchlist offers Undo that restores the same entry', () => {
  const {element, calls, removed} = setup({inWatchlist: true, view: viewOf(MOVIE)});
  const view = render(element());
  const toggle = byLabel(view.root, 'On watchlist');
  assert.equal(toggle.props['aria-checked'], true);
  press(toggle);
  assert.deepEqual(calls.removeFromWatchlist.calls, [['movie:603']]);
  assert.equal(calls.toggleWatchlist.calls.length, 0);
  const [[message, undo]] = calls.undo.calls;
  assert.equal(message, 'Removed from Watchlist');
  undo();
  assert.deepEqual(calls.restoreWatchlistEntry.calls, [[removed]]);
  assert.deepEqual(calls.track.calls.map(([event]) => event.name), ['watchlist_remove']);
});

test('Mark watched logs today with no rating and offers Add details, which opens the diary sheet on that entry', () => {
  const {element, calls, sheets, entry} = setup({view: viewOf(MOVIE)});
  const view = render(element());
  press(byLabel(view.root, 'Mark watched'));
  const [[input]] = calls.logWatch.calls;
  assert.equal(input.key, 'movie:603');
  assert.match(input.watchedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual({rating: input.rating, note: input.note, rewatch: input.rewatch}, {rating: null, note: '', rewatch: false});
  const [snack] = snackbars(calls);
  assert.equal(snack.message, 'Marked as watched');
  assert.equal(snack.action.label, 'Add details');
  assert.equal(snack.duration, 'long');
  assert.equal(sheets.diary.at(-1).open, false);
  act(() => snack.action.onPress());
  assert.equal(sheets.diary.at(-1).open, true);
  assert.equal(sheets.diary.at(-1).entryId, entry.id);
  assert.deepEqual(calls.track.calls.map(([event]) => [event.name, event.params]), [['watched_add', {content_type: 'movie', has_rating: 0, has_note: 0, rewatch: 0}]]);
});

test('an already watched title opens its latest entry instead of logging again, and Log with details starts a rewatch', () => {
  const latest = {id: 'diary-9', key: 'movie:603'};
  const {element, calls, sheets} = setup({watched: {watched: true, latest, count: 1}, view: viewOf(MOVIE)});
  const view = render(element());
  const toggle = byLabel(view.root, 'Watched');
  press(toggle);
  assert.equal(calls.logWatch.calls.length, 0);
  assert.deepEqual({open: sheets.diary.at(-1).open, entryId: sheets.diary.at(-1).entryId}, {open: true, entryId: 'diary-9'});
  act(() => sheets.diary.at(-1).onClose());
  assert.deepEqual(toggle.props.accessibilityActions, [{name: 'logWithDetails', label: 'Log with details'}]);
  act(() => toggle.props.onAccessibilityAction({nativeEvent: {actionName: 'logWithDetails'}}));
  assert.deepEqual({open: sheets.diary.at(-1).open, entryId: sheets.diary.at(-1).entryId, startNew: sheets.diary.at(-1).startNew}, {open: true, entryId: null, startNew: true});
});

test('Share tracks only a completed share, and a copied link confirms with a snackbar', async () => {
  const shared = setup({view: viewOf(MOVIE)});
  press(byLabel(render(shared.element()).root, 'Share'));
  await act(async () => undefined);
  assert.deepEqual(shared.calls.shareLink.calls, [[{title: 'The Matrix', message: `The Matrix (1999) on ${APP_NAME}`, url: 'https://yify.expo.app/title/movie/603-the-matrix'}]]);
  assert.deepEqual(shared.calls.track.calls.map(([event]) => event.params), [{method: 'system_sheet', content_type: 'movie', item_id: 'movie:603'}]);
  const dismissed = setup({shareOutcome: 'dismissed', view: viewOf(MOVIE)});
  press(byLabel(render(dismissed.element()).root, 'Share'));
  await act(async () => undefined);
  assert.equal(dismissed.calls.track.calls.length, 0);
  const copied = setup({shareOutcome: 'copied', view: viewOf(MOVIE)});
  press(byLabel(render(copied.element()).root, 'Share'));
  await act(async () => undefined);
  assert.deepEqual(snackbars(copied.calls), [{message: 'Link copied', duration: 'short'}]);
  assert.equal(copied.calls.track.calls[0][0].params.method, 'copy_link');
});

test('Play opens the trailer frame for the title surface, and a title without a trailer has no Play button', () => {
  const {element, sheets} = setup({view: viewOf(MOVIE)});
  const view = render(element());
  const play = hosts(view.root, 'Pressable').find((node) => texts(node).includes('Play trailer'));
  assert.equal(sheets.trailer.at(-1).open, false);
  press(play);
  const frame = sheets.trailer.at(-1);
  assert.deepEqual({open: frame.open, key: frame.video.key, surface: frame.surface, titleKey: frame.titleKey}, {open: true, key: 'FVI84Dfx2-I', surface: 'title', titleKey: 'movie:603'});
  const none = setup({view: viewOf({...MOVIE, trailer: null})});
  const bare = render(none.element());
  assert.equal(hosts(bare.root, 'Pressable').some((node) => texts(node).includes('Play trailer')), false);
  assert.equal(none.sheets.trailer.length, 0);
});

test('person links track select_content and navigate to the person page', () => {
  const {element, calls, kit} = setup({view: viewOf(MOVIE)});
  const view = render(element());
  press(byLabel(view.root, 'Keanu Reeves, Neo'));
  assert.deepEqual(kit.router.push.calls, [['/person/6384-keanu-reeves']]);
  assert.deepEqual(calls.track.calls[0][0], {name: 'select_content', params: {content_type: 'person', content_id: 'person:6384', surface: 'other'}});
});

test('a show adds the Created by line and a season rail with Specials last', () => {
  const {element} = setup({web: true, view: viewOf(SHOW)});
  const view = render(element());
  const shown = texts(view.root);
  assert.ok(shown.includes('Created by: '));
  assert.ok(headings(view.root).includes('Seasons'));
  const seasons = view.root.findAll((node) => typeof node.type === 'string' && typeof node.props.href === 'string' && node.props.href.startsWith('/title/tv/1399-game-of-thrones/season/')).map((node) => node.props.href);
  assert.equal(seasons.length, 9);
  assert.equal(seasons[0], '/title/tv/1399-game-of-thrones/season/1');
  assert.equal(seasons.at(-1), '/title/tv/1399-game-of-thrones/season/0');
});

test('loading keeps the bar and shows busy skeletons; not found, error and offline get their own pages', () => {
  const loading = setup({view: viewOf(null, {status: 'loading'})});
  const busy = render(loading.element());
  assert.ok(findByProp(busy.root, 'aria-busy', true).length >= 3);
  assert.ok(texts(busy.root).includes('Loading title'));
  assert.equal(headings(busy.root).includes('Title'), false);
  assert.equal(findByProp(busy.root, 'aria-label', 'Navigate up').length, 1);
  const missing = setup({view: viewOf(null, {status: 'not_found'})});
  const notFound = render(missing.element());
  assert.ok(texts(notFound.root).includes('Title not found'));
  const home = hosts(notFound.root, 'Pressable').find((node) => texts(node).includes('Go to Home'));
  press(home);
  assert.deepEqual(missing.kit.router.push.calls, [['/']]);
  const failed = setup({view: viewOf(null, {status: 'error'})});
  const error = render(failed.element());
  assert.ok(texts(error.root).includes("Couldn't load this title"));
  press(hosts(error.root, 'Pressable').find((node) => texts(node).includes('Try again')));
  assert.equal(failed.state.view.retry.calls.length, 1);
  const offline = setup({view: viewOf(null, {status: 'offline'})});
  const away = render(offline.element());
  assert.ok(texts(away.root).includes('Open Library'));
});

test('while details load, a cached summary already renders the H1, the year and the poster (A10 item 12)', () => {
  const summary = {key: MOVIE.key, type: 'movie', id: 603, slug: MOVIE.slug, title: MOVIE.title, originalTitle: MOVIE.originalTitle, year: MOVIE.year, releaseDate: MOVIE.releaseDate, overview: MOVIE.overview, posterPath: MOVIE.posterPath, backdropPath: MOVIE.backdropPath, rating: MOVIE.rating, voteCount: MOVIE.voteCount, genreIds: [], originalLanguage: MOVIE.originalLanguage};
  const {element} = setup({web: true, view: viewOf(null, {status: 'loading', header: summary})});
  const view = render(element());
  assert.deepEqual(headings(view.root, 1), ['The Matrix']);
  assert.ok(texts(view.root).some((text) => text.includes('1999')));
  assert.equal(findByProp(view.root, 'aria-label', 'Poster for The Matrix').length, 1);
  assert.equal(texts(view.root).includes('Loading title'), false);
});

test('the page hands its key and current header to useRecordView, from the cached summary to the details', () => {
  const summary = {key: MOVIE.key, type: 'movie', id: 603, slug: MOVIE.slug, title: MOVIE.title, originalTitle: MOVIE.originalTitle, year: MOVIE.year, releaseDate: MOVIE.releaseDate, overview: MOVIE.overview, posterPath: MOVIE.posterPath, backdropPath: MOVIE.backdropPath, rating: MOVIE.rating, voteCount: MOVIE.voteCount, genreIds: [], originalLanguage: MOVIE.originalLanguage};
  const {element, calls, state} = setup({view: viewOf(null, {status: 'loading', header: summary})});
  const view = render(element());
  assert.ok(calls.recordView.calls.length > 0);
  assert.ok(calls.recordView.calls.every(([key, header]) => key === 'movie:603' && header === summary));
  const loaded = calls.recordView.calls.length;
  state.view = viewOf(MOVIE);
  view.update(element());
  assert.ok(calls.recordView.calls.length > loaded);
  assert.ok(calls.recordView.calls.slice(loaded).every(([key, header]) => key === 'movie:603' && header === MOVIE));
});

test('state pages title the bar, so the bar carries the H1 on compact and medium web and the state itself is an H2', () => {
  const missing = setup({web: true, view: viewOf(null, {status: 'not_found'})});
  const view = render(missing.element());
  const [bar] = hosts(view.root, 'View').filter((node) => node.props.dataSet?.topAppBar !== undefined);
  assert.ok(bar, 'no top app bar');
  assert.deepEqual(headings(bar, 1), ['Title not found']);
  assert.ok(headings(view.root, 2).includes('Title not found'));
});

test('a failed background refresh keeps the page and shows a short snackbar', () => {
  const {element, calls} = setup({view: viewOf(MOVIE, {refreshFailed: true})});
  const view = render(element());
  assert.ok(headings(view.root).includes('The Matrix'));
  assert.deepEqual(snackbars(calls), [{message: "Couldn't refresh. Showing saved results.", duration: 'short', key: 'title-refresh'}]);
});

test('a failed availability load shows the inline streaming error, and Retry asks the availability batch again', () => {
  const {element, state} = setup({availability: availabilityOf(null, 'error'), view: viewOf(MOVIE)});
  const view = render(element());
  assert.ok(texts(view.root).includes("Couldn't load streaming options."));
  const retry = hosts(view.root, 'Pressable').find((node) => texts(node).includes('Try again'));
  press(retry);
  assert.equal(state.availability.retry.calls.length, 1);
  assert.equal(state.view.retry.calls.length, 0);
});

test('Where to watch ignores availability inside the title details and waits for the availability batch', () => {
  const {element} = setup({view: viewOf({...MOVIE, availability: IN_AVAILABILITY})});
  const view = render(element());
  assert.ok(texts(view.root).includes('Loading streaming options'));
  assert.equal(headings(view.root, 3).length, 0);
});

test('a title the availability batch has no entry for says it is not available instead of loading forever', () => {
  const {element} = setup({availability: availabilityOf(null), view: viewOf(MOVIE)});
  const view = render(element());
  assert.ok(texts(view.root).includes('Not available to stream, rent or buy in India right now.'));
});

function json(body, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}}));
}

async function settle() {
  await act(async () => {
    for (let round = 0; round < 8; round += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

test('the page asks for the title without a region and gets Where to watch from one batched availability request', async () => {
  const requests = [];
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input));
    requests.push({method: init?.method ?? 'GET', path: url.pathname, search: url.search, body: init?.body ?? null});
    if (url.pathname === '/api/v2/title/movie/603') return json({v: 2, title: MOVIE});
    if (url.pathname === '/api/v2/availability') return json({v: 2, region: 'IN', items: {'movie:603': IN_AVAILABILITY}, failed: []});
    return json({error: {code: 'not_found', message: 'Not found.'}}, 404);
  };
  const {element} = setup({realQueries: true, titleKey: 'movie:603'});
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = render(React.createElement(QueryClientProvider, {client}, element()));
  cleanups.push(async () => {
    view.unmount();
    await client.cancelQueries();
    client.clear();
  });
  await settle();
  const sorted = [...requests].sort((a, b) => a.path.localeCompare(b.path));
  assert.deepEqual(sorted.map((request) => [request.method, request.path, request.search]), [
    ['POST', '/api/v2/availability', ''],
    ['GET', '/api/v2/title/movie/603', ''],
  ]);
  assert.equal(sorted[0].body, '{"keys":["movie:603"],"region":"IN"}');
  assert.ok(texts(view.root).includes('1999 · 2h 16m · R'));
  const [region] = findByProp(view.root, 'role', 'region').filter((node) => texts(node).includes('Where to watch'));
  assert.deepEqual(headings(region), ['Where to watch', 'Stream', 'Rent', 'Buy']);
});

test('expanded windows place Details and More like this in a side column', () => {
  const {element} = setup({size: {width: 1440, height: 900}, view: viewOf(MOVIE)});
  const view = render(element());
  const sections = headings(view.root);
  assert.ok(sections.indexOf('Details') > sections.indexOf('Images'));
  assert.ok(sections.indexOf('More like this') > sections.indexOf('Details'));
  assert.equal(findByProp(view.root, 'role', 'list').some((node) => findByProp(node, 'role', 'listitem').length === 6), true);
});
