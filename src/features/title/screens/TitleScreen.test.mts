import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import type {ComponentProps} from 'react';
import type {TitleArtwork} from '@/core/domain/api';
import type {MovieTitle, MovieTitleResponse, Release, ShowDetails, ShowResponse} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import type {RegionAvailability} from '@/core/domain/providers';
import type {TitleSummary} from '@/core/domain/title';
import type {ShareOutcome} from '@/core/platform/share';
import type {SnackbarRequest} from '@/core/ui/components/SnackbarHost';
import type {AddToListSheet} from '@/features/library/public/AddToListSheet';
import type {DiarySheet} from '@/features/library/public/DiarySheet';
import type {ToggleResult} from '@/features/library/public/watchlist';
import type {TrailerFrameProps} from '@/features/player/public/TrailerFrame';
import type {CountryPickerSheet} from '@/features/settings/public/CountryPickerSheet';
import type {ServicesPickerSheet} from '@/features/settings/public/ServicesPickerSheet';
import type {CanonicalMovieUrl} from '@/features/title/components/CanonicalMovieUrl';
import type {DetailsView} from '@/features/title/hooks/useTitle';
import type {AvailabilityState} from '@/features/title/public/useAvailability';
import type {Mocks} from '../../../../tests/helpers/loadTs.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import {React, act, createKit, findByProp, hosts, press, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import movieResponse from '../../../server/fixtures/v2/title.movie.38698.json' with {type: 'json'};
import releasesResponse from '../../../server/fixtures/v2/releases.movie.38698.json' with {type: 'json'};
import showResponse from '../../../server/fixtures/v2/title.tv.910001.json' with {type: 'json'};
import partialShowResponse from '../../../server/fixtures/v2/title.tv.9100002.json' with {type: 'json'};
import brand from '../../../../config/brand.json' with {type: 'json'};

type Details = MovieTitle | ShowDetails;
type TitleView = DetailsView<Details> & {retry: Spy};
type AvailabilityView = AvailabilityState & {retry: Spy};

interface WatchedState {
  watched: boolean;
  latest: {id: string; key: string} | null;
  count: number;
}

interface SetupOptions {
  web?: boolean;
  size?: {width: number; height: number};
  view?: TitleView;
  availability?: AvailabilityView;
  inWatchlist?: boolean;
  watched?: WatchedState;
  toggle?: ToggleResult;
  account?: {uid: string} | null;
  releases?: readonly Release[];
  logResult?: 'full';
  shareOutcome?: ShareOutcome;
  services?: number[];
  artwork?: Omit<TitleArtwork, 'type'>;
  realQueries?: boolean;
  webPlatform?: boolean;
  titleKey?: TitleKey;
}

interface Sheets {
  diary: ComponentProps<typeof DiarySheet>[];
  list: ComponentProps<typeof AddToListSheet>[];
  trailer: TrailerFrameProps[];
  countries: ComponentProps<typeof CountryPickerSheet>[];
  services: ComponentProps<typeof ServicesPickerSheet>[];
  canonical: ComponentProps<typeof CanonicalMovieUrl>[];
}

interface FindQueries {
  queries: {queryKey: unknown[]}[];
  combine: (results: {data?: unknown}[]) => unknown;
}

interface RecordedRequest {
  method: string;
  path: string;
  search: string;
  body: BodyInit | null;
}

const require = createRequire(import.meta.url);
const {QueryClient, QueryClientProvider}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const MOVIE = (movieResponse as MovieTitleResponse).title;
const RELEASES = releasesResponse.releases;
const SHOW = (showResponse as ShowResponse).show;
const PARTIAL_SHOW = (partialShowResponse as ShowResponse).show;
const {appName: APP_NAME} = brand;
const SNAPSHOT = {
  title: 'The Matrix Resurrections', year: 2021, posterPath: MOVIE.posterPath, slug: 'the-matrix-resurrections',
  backdropPath: MOVIE.backdropPath, rating: MOVIE.rating, genres: MOVIE.genres.map((genre) => genre.name),
};
const IN_AVAILABILITY: RegionAvailability = {
  region: 'IN',
  offers: {
    stream: [{id: 119, name: 'Amazon Prime Video', logoPath: '/pvske1MyAoymrs5bguRfVqYiM9a.png', priority: 1}, {id: 2336, name: 'JioHotstar', logoPath: '/ledoS6EgdjTNq8F1e6wubUQer18.png', priority: 6}],
    free: [],
    ads: [],
    rent: [{id: 2, name: 'Apple TV Store', logoPath: '/9ghgSC0MA082EL6HLCW3GalykFD.png', priority: 4}, {id: 192, name: 'YouTube', logoPath: '/pTnn5JwWr4p3pG8H6VrpiQo7Vs0.png', priority: 9}],
    buy: [{id: 192, name: 'YouTube', logoPath: '/pTnn5JwWr4p3pG8H6VrpiQo7Vs0.png', priority: 9}],
  },
  link: 'https://www.themoviedb.org/movie/624860/watch?locale=IN',
  attribution: 'JustWatch',
};
const SUMMARY: TitleSummary = {
  key: MOVIE.key, type: 'movie', id: MOVIE.id, slug: MOVIE.slug, title: MOVIE.title, originalTitle: MOVIE.originalTitle, year: MOVIE.year, releaseDate: null,
  overview: MOVIE.overview, posterPath: MOVIE.posterPath, backdropPath: MOVIE.backdropPath, rating: MOVIE.rating, voteCount: null, genres: MOVIE.genres, originalLanguage: MOVIE.originalLanguage,
};
const originalFetch = globalThis.fetch;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  globalThis.fetch = originalFetch;
});

function viewOf(details: Details | null, overrides: Partial<TitleView> = {}): TitleView {
  return {key: details === null ? 'movie:38698' : details.key, details, summary: null, status: 'ready', refreshFailed: false, retry: spy(), ...overrides};
}

function availabilityOf(availability: RegionAvailability | null, status: AvailabilityState['status'] = 'ready'): AvailabilityView {
  return {availability, status, updatedAt: availability === null ? null : 1, retry: spy()};
}

function setup(options: SetupOptions = {}) {
  const kit = createKit({web: options.web === true});
  if (options.size) kit.rn.setWindowDimensions(options.size);
  const state = {
    view: options.view,
    availability: options.availability ?? availabilityOf(null, 'loading'),
    inWatchlist: options.inWatchlist === true,
    watched: options.watched ?? {watched: false, latest: null, count: 0},
    toggle: options.toggle ?? 'added',
    session: {account: options.account ?? null},
    releases: options.releases ?? [],
  };
  const removed = {key: 'movie:38698', snapshot: SNAPSHOT, addedAt: 1, updatedAt: 1};
  const entry = {id: 'diary-1', key: 'movie:38698'};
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
    backfill: spy(),
    find: [] as unknown[],
    releases: [] as TitleKey[],
  };
  const sheets: Sheets = {diary: [], list: [], trailer: [], countries: [], services: [], canonical: []};
  const stub = <Props extends object,>(name: string, sink: Props[]) => {
    function Stub(props: Props) {
      sink.push(props);
      return React.createElement(name, props);
    }
    return Stub;
  };
  const reanimated = kit.mocks['react-native-reanimated'];
  const screenHooks: Mocks = options.realQueries ? {} : {
    '../hooks/useTitle': {useMovie: () => state.view, useShow: () => state.view},
    '../hooks/useReleases': {useReleases: (key: TitleKey) => {
      calls.releases.push(key);
      return state.releases;
    }},
    '../public/useAvailability': {useAvailability: () => state.availability},
  };
  const artwork = kit.load<typeof import('@/features/title/public/showArtwork')>('src/features/title/public/showArtwork.ts', {
    '@tanstack/react-query': {useQueries: ({queries, combine}: FindQueries) => {
      for (const query of queries) calls.find.push(query.queryKey.at(-1));
      return combine(queries.map(() => ({data: options.artwork === undefined ? undefined : {v: 2, artwork: options.artwork}})));
    }},
    '@/core/query/options': {findQueryOptions: (imdbId: string) => ({queryKey: ['v2', 'find', imdbId]})},
  });
  const mod = kit.load<typeof import('@/features/title/screens/TitleScreen')>('src/features/title/screens/TitleScreen.tsx', {
    'react-native-reanimated': {...reanimated, default: reanimated.default, useAnimatedScrollHandler: () => undefined},
    ...screenHooks,
    '../public/showArtwork': artwork,
    '../hooks/useRecordView': {useRecordView: calls.recordView},
    '../hooks/useLibraryBackfill': {useLibraryBackfill: calls.backfill},
    '../public/useOpenMedia': {useOpenMedia: () => calls.openMedia},
    '@/core/platform/telemetry/events': {track: calls.track, contentId: (type: string, id: number) => `${type}:${id}`},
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
    '@/features/settings/public/region': {useEffectiveRegion: () => 'IN', useResolvedRegion: () => 'IN'},
    '@/features/settings/public/streaming': {useMyServices: () => options.services ?? [], useRegions: () => ({regions: [{code: 'IN', name: 'India'}], status: 'ready', retry: () => undefined})},
    '@/features/settings/public/CountryPickerSheet': {CountryPickerSheet: stub('CountryPickerSheet', sheets.countries)},
    '@/features/settings/public/ServicesPickerSheet': {ServicesPickerSheet: stub('ServicesPickerSheet', sheets.services)},
    '../components/CanonicalMovieUrl': {CanonicalMovieUrl: stub('CanonicalMovieUrl', sheets.canonical)},
    ...(options.webPlatform ? {'../platform/titlePlatform': kit.load<typeof import('@/features/title/platform/titlePlatform.web')>('src/features/title/platform/titlePlatform.web.ts')} : {}),
  });
  const titleKey = options.titleKey ?? state.view!.key;
  const element = () => (titleKey.startsWith('tv:')
    ? React.createElement(mod.ShowScreen, {titleKey})
    : React.createElement(mod.MovieScreen, {titleKey}));
  return {kit, mod, state, calls, sheets, removed, entry, element};
}

function byLabel(root: TestInstance, label: string): TestInstance {
  const [node] = findByProp(root, 'aria-label', label);
  assert.ok(node, `nothing labelled ${label}`);
  return node;
}

function inModal(node: TestInstance): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'Modal') return true;
  }
  return false;
}

function headings(root: TestInstance, level?: number): string[] {
  return hosts(root, 'Text')
    .filter((node) => node.props.role === 'heading' && (level === undefined || node.props['aria-level'] === level) && !inModal(node))
    .map((node) => ([] as unknown[]).concat(node.props.children).join(''));
}

function snackbars(calls: {showSnackbar: Spy}): SnackbarRequest[] {
  return calls.showSnackbar.calls.map(([request]) => request);
}

test('the movie page shows the title as the single H1, the YTS meta line and genres, actions, Where to watch, Overview, Cast, More like this, Images and Details', () => {
  const {element} = setup({web: true, availability: availabilityOf(IN_AVAILABILITY), view: viewOf(MOVIE)});
  const view = render(element());
  assert.deepEqual(headings(view.root, 1), ['The Matrix Resurrections']);
  const shown = texts(view.root);
  assert.ok(shown.includes('2021 · 2h 28m · TV-PG'));
  assert.ok(shown.includes('5.6/10'));
  assert.deepEqual(headings(view.root, 2), ['Where to watch', 'Overview', 'Cast', 'More like this', 'Images', 'Details']);
  assert.deepEqual(headings(view.root, 3), ['Stream', 'Rent', 'Buy']);
  assert.ok(shown.includes('Play trailer'));
  for (const label of ['Watchlist', 'Mark watched', 'Add to list', 'Share']) byLabel(view.root, label);
  assert.deepEqual(findByProp(view.root, 'href', '/search?genre=action').length > 0, true);
  assert.deepEqual(findByProp(view.root, 'href', '/search?genre=sci-fi').length > 0, true);
  for (const gone of ['Directors: ', 'Director: ', 'Open on TMDB']) assert.equal(shown.includes(gone), false, gone);
  assert.equal(view.root.findAll((node) => typeof node.props.href === 'string' && /^\/person|themoviedb\.org\/(movie|tv)\/\d+$/.test(node.props.href)).length, 0);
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
    'YouTube, Rent',
    'YouTube, Buy',
  ]);
  assert.ok(texts(region).includes('Amazon Prime Video · Stream'));
  assert.ok(texts(region).includes('Streaming data from JustWatch'));
});

test('a title with no offers explains it and offers to change the country', () => {
  const empty: RegionAvailability = {region: 'IN', offers: {stream: [], free: [], ads: [], rent: [], buy: []}, link: null, attribution: 'JustWatch'};
  const {element, sheets} = setup({availability: availabilityOf(empty), view: viewOf(MOVIE)});
  const view = render(element());
  assert.ok(texts(view.root).includes('Not available to stream, rent or buy in India right now.'));
  const change = hosts(view.root, 'Pressable').find((node) => texts(node).includes('Change country'));
  press(change!);
  assert.equal(sheets.countries.at(-1)!.open, true);
});

test('the first signed-out watchlist add shows the sign-in hint once; the next add says Added to Watchlist', () => {
  const {element, calls, kit} = setup({availability: availabilityOf(IN_AVAILABILITY), view: viewOf(MOVIE)});
  const view = render(element());
  press(byLabel(view.root, 'Watchlist'));
  press(byLabel(view.root, 'Watchlist'));
  assert.equal(calls.toggleWatchlist.calls.length, 2);
  assert.deepEqual(calls.toggleWatchlist.calls[0], ['movie:38698', SNAPSHOT]);
  const [hint, added] = snackbars(calls);
  assert.equal(hint.message, 'Saved on this device. Sign in to sync.');
  assert.equal(hint.duration, 'long');
  assert.equal(hint.action!.label, 'Sign in');
  act(() => hint.action!.onPress());
  assert.deepEqual(kit.router.push.calls, [['/you']]);
  assert.deepEqual(added, {message: 'Added to Watchlist', duration: 'short'});
  assert.deepEqual(calls.track.calls.map(([event]) => event.name), ['watchlist_add', 'watchlist_add']);
  assert.deepEqual(calls.track.calls[0][0].params, {content_type: 'movie', content_id: 'movie:38698', surface: 'other'});
});

test('a signed-in add never shows the hint, and a full watchlist or diary leaves the one limit message to the library', () => {
  const signedIn = setup({account: {uid: 'u1'}, view: viewOf(MOVIE)});
  press(byLabel(render(signedIn.element()).root, 'Watchlist'));
  assert.deepEqual(snackbars(signedIn.calls), [{message: 'Added to Watchlist', duration: 'short'}]);
  const full = setup({toggle: 'full', view: viewOf(MOVIE)});
  press(byLabel(render(full.element()).root, 'Watchlist'));
  assert.equal(full.calls.toggleWatchlist.calls.length, 1);
  assert.deepEqual(snackbars(full.calls), []);
  assert.equal(full.calls.track.calls.length, 0);
  const diaryFull = setup({logResult: 'full', view: viewOf(MOVIE)});
  press(byLabel(render(diaryFull.element()).root, 'Mark watched'));
  assert.equal(diaryFull.calls.logWatch.calls.length, 1);
  assert.deepEqual(snackbars(diaryFull.calls), []);
  assert.equal(diaryFull.calls.track.calls.length, 0);
});

test('removing from the watchlist offers Undo that restores the same entry', () => {
  const {element, calls, removed} = setup({inWatchlist: true, view: viewOf(MOVIE)});
  const view = render(element());
  const toggle = byLabel(view.root, 'On watchlist');
  assert.equal(toggle.props['aria-checked'], true);
  press(toggle);
  assert.deepEqual(calls.removeFromWatchlist.calls, [['movie:38698']]);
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
  assert.equal(input.key, 'movie:38698');
  assert.deepEqual(input.snapshot, SNAPSHOT);
  assert.match(input.watchedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual({rating: input.rating, note: input.note, rewatch: input.rewatch}, {rating: null, note: '', rewatch: false});
  const [snack] = snackbars(calls);
  assert.equal(snack.message, 'Marked as watched');
  assert.equal(snack.action!.label, 'Add details');
  assert.equal(snack.duration, 'long');
  assert.equal(sheets.diary.at(-1)!.open, false);
  act(() => snack.action!.onPress());
  assert.equal(sheets.diary.at(-1)!.open, true);
  assert.equal(sheets.diary.at(-1)!.entryId, entry.id);
  assert.deepEqual(calls.track.calls.map(([event]) => [event.name, event.params]), [['watched_add', {content_type: 'movie', has_rating: 0, has_note: 0, rewatch: 0}]]);
});

test('an already watched title opens its latest entry instead of logging again, and Log with details starts a rewatch', () => {
  const latest = {id: 'diary-9', key: 'movie:38698'};
  const {element, calls, sheets} = setup({watched: {watched: true, latest, count: 1}, view: viewOf(MOVIE)});
  const view = render(element());
  const toggle = byLabel(view.root, 'Watched');
  press(toggle);
  assert.equal(calls.logWatch.calls.length, 0);
  assert.deepEqual({open: sheets.diary.at(-1)!.open, entryId: sheets.diary.at(-1)!.entryId}, {open: true, entryId: 'diary-9'});
  act(() => sheets.diary.at(-1)!.onClose());
  assert.deepEqual(toggle.props.accessibilityActions, [{name: 'logWithDetails', label: 'Log with details'}]);
  act(() => toggle.props.onAccessibilityAction({nativeEvent: {actionName: 'logWithDetails'}}));
  assert.deepEqual({open: sheets.diary.at(-1)!.open, entryId: sheets.diary.at(-1)!.entryId, startNew: sheets.diary.at(-1)!.startNew}, {open: true, entryId: null, startNew: true});
});

test('Share tracks only a completed share, and a copied link confirms with a snackbar', async () => {
  const shared = setup({view: viewOf(MOVIE)});
  press(byLabel(render(shared.element()).root, 'Share'));
  await act(async () => undefined);
  assert.deepEqual(shared.calls.shareLink.calls, [[{title: 'The Matrix Resurrections', message: `The Matrix Resurrections (2021) on ${APP_NAME}`, url: 'https://yify.expo.app/title/movie/38698-the-matrix-resurrections'}]]);
  assert.deepEqual(shared.calls.track.calls.map(([event]) => event.params), [{method: 'system_sheet', content_type: 'movie', item_id: 'movie:38698'}]);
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

test('Play opens the YTS trailer for the title surface, and a movie without a trailer has no Play button', () => {
  const {element, sheets} = setup({view: viewOf(MOVIE)});
  const view = render(element());
  const play = hosts(view.root, 'Pressable').find((node) => texts(node).includes('Play trailer'));
  assert.equal(sheets.trailer.at(-1)!.open, false);
  press(play!);
  const frame = sheets.trailer.at(-1);
  assert.deepEqual({open: frame!.open, key: frame!.video.key, surface: frame!.surface, titleKey: frame!.titleKey}, {open: true, key: 'nNpvWBuTfrc', surface: 'title', titleKey: 'movie:38698'});
  const none = setup({view: viewOf({...MOVIE, trailer: null})});
  const bare = render(none.element());
  assert.equal(hosts(bare.root, 'Pressable').some((node) => texts(node).includes('Play trailer')), false);
  assert.equal(none.sheets.trailer.length, 0);
});

test('cast cards show the YTS cast with characters and open nothing', () => {
  const {element, calls, kit} = setup({web: true, view: viewOf(MOVIE)});
  const view = render(element());
  const shown = texts(view.root);
  assert.ok(shown.includes('Keanu Reeves'));
  assert.ok(shown.includes('Neo / Thomas Anderson'));
  const interactive = view.root.findAll((node) => typeof node.type === 'string' && (typeof node.props.href === 'string' || node.props.role === 'button' || node.props.role === 'link'));
  assert.equal(interactive.some((node) => texts(node).includes('Keanu Reeves')), false);
  assert.equal(kit.router.push.calls.length, 0);
  assert.equal(calls.track.calls.length, 0);
});

test('a show page names the show, lists seasons newest first with Other releases last, and has no movie-only sections', () => {
  const {element, calls} = setup({web: true, view: viewOf(SHOW)});
  const view = render(element());
  assert.deepEqual(headings(view.root, 1), ['Lantern Street']);
  const shown = texts(view.root);
  assert.ok(shown.includes('2 seasons · Latest: S02E02'));
  assert.ok(headings(view.root).includes('Seasons'));
  for (const gone of ['Cast', 'More like this', 'Images', 'Details', 'Overview']) assert.equal(headings(view.root).includes(gone), false, gone);
  assert.equal(hosts(view.root, 'Pressable').some((node) => texts(node).includes('Play trailer')), false);
  const seasons = view.root.findAll((node) => typeof node.type === 'string' && typeof node.props.href === 'string' && node.props.href.startsWith('/title/tv/910001/season/')).map((node) => node.props.href);
  assert.deepEqual(seasons, ['/title/tv/910001/season/2', '/title/tv/910001/season/1', '/title/tv/910001/season/0']);
  assert.ok(shown.includes('Other releases'));
  assert.deepEqual(calls.find, ['tt0910001']);
});

test('a show takes its name, poster, overview and rating from the TMDB find lookup when it has one', () => {
  const artwork = {title: 'Lantern Street (2024)', overview: 'Neighbours keep the lamps lit.', posterPath: '/lantern.jpg', backdropPath: '/lantern-wide.jpg', rating: 7.4};
  const {element, calls} = setup({web: true, artwork, view: viewOf(SHOW)});
  const view = render(element());
  assert.deepEqual(headings(view.root, 1), ['Lantern Street (2024)']);
  assert.ok(headings(view.root, 2).includes('Overview'));
  assert.ok(texts(view.root).some((text) => text.includes('Neighbours keep the lamps lit.')));
  assert.ok(texts(view.root).includes('7.4'));
  assert.equal(texts(view.root).includes('7.4/10'), false);
  assert.equal(findByProp(view.root, 'aria-label', 'Rated 7.4 out of 10').length, 1);
  assert.equal(findByProp(view.root, 'aria-label', 'Poster for Lantern Street (2024)').length, 1);
  assert.deepEqual(calls.recordView.calls.at(-1)![1].posterPath, '/lantern.jpg');
  const [key, header] = calls.backfill.calls.at(-1)!;
  assert.equal(key, 'tv:910001');
  assert.deepEqual([header.posterPath, header.backdropPath, header.rating], ['/lantern.jpg', '/lantern-wide.jpg', 7.4]);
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
  assert.ok(texts(notFound.root).includes("Couldn't load this movie"));
  assert.ok(texts(notFound.root).includes('This movie is no longer available in the catalog.'));
  press(hosts(notFound.root, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  assert.equal(missing.state.view!.retry.calls.length, 1);
  const home = hosts(notFound.root, 'Pressable').find((node) => texts(node).includes('Go to Home'));
  press(home!);
  assert.deepEqual(missing.kit.router.push.calls, [['/']]);
  const show = setup({titleKey: 'tv:910001', view: viewOf(null, {key: 'tv:910001', status: 'not_found'})});
  const goneShowView = render(show.element());
  const goneShow = texts(goneShowView.root);
  assert.ok(goneShow.includes('Series not found'));
  assert.ok(goneShow.includes('This series is not listed in the catalog. Browse other shows or try again.'));
  assert.deepEqual(hosts(goneShowView.root, 'title').map((node) => node.props.children), [`Series — ${APP_NAME}`]);
  press(hosts(goneShowView.root, 'Pressable').find((node) => texts(node).includes('Browse shows'))!);
  assert.deepEqual(show.kit.router.push.calls, [['/shows']]);
  press(hosts(goneShowView.root, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  assert.equal(show.state.view!.retry.calls.length, 1);
  const failed = setup({view: viewOf(null, {status: 'error'})});
  const error = render(failed.element());
  assert.ok(texts(error.root).includes("Couldn't load this movie"));
  assert.ok(texts(error.root).includes('Check your connection and try again.'));
  assert.deepEqual(hosts(error.root, 'title').map((node) => node.props.children), [APP_NAME]);
  press(hosts(error.root, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  assert.equal(failed.state.view!.retry.calls.length, 1);
  const scan = setup({titleKey: 'tv:910001', view: viewOf(null, {key: 'tv:910001', status: 'error'})});
  const scanView = render(scan.element());
  const scanFailed = texts(scanView.root);
  assert.ok(scanFailed.includes('Series information couldn\u2019t load'));
  assert.ok(scanFailed.includes('We couldn\u2019t check this series right now. Check your connection and try again.'));
  assert.equal(scanFailed.includes("Couldn't load this movie"), false);
  assert.deepEqual(hosts(scanView.root, 'title').map((node) => node.props.children), [`Series — ${APP_NAME}`]);
  press(byLabel(scanView.root, 'Retry series information'));
  assert.equal(scan.state.view!.retry.calls.length, 1);
  press(hosts(scanView.root, 'Pressable').find((node) => texts(node).includes('Browse shows'))!);
  assert.deepEqual(scan.kit.router.push.calls, [['/shows']]);
  const offline = setup({view: viewOf(null, {status: 'offline'})});
  const away = render(offline.element());
  assert.ok(texts(away.root).includes('Open Library'));
});

test('while details load, a cached summary already renders the H1, the year and the poster', () => {
  const {element} = setup({web: true, view: viewOf(null, {status: 'loading', summary: SUMMARY})});
  const view = render(element());
  assert.deepEqual(headings(view.root, 1), ['The Matrix Resurrections']);
  assert.ok(texts(view.root).some((text) => text.includes('2021')));
  assert.equal(findByProp(view.root, 'aria-label', 'Poster for The Matrix Resurrections').length, 1);
  assert.equal(texts(view.root).includes('Loading title'), false);
});

test('the page hands its key and current header to useRecordView and useLibraryBackfill, from the cached summary to the details', () => {
  const {element, calls, state} = setup({view: viewOf(null, {status: 'loading', summary: SUMMARY})});
  const view = render(element());
  for (const hook of [calls.recordView, calls.backfill]) {
    assert.ok(hook.calls.length > 0);
    assert.ok(hook.calls.every(([key, header]) => key === 'movie:38698' && header === SUMMARY));
  }
  const loaded = calls.recordView.calls.length;
  const filled = calls.backfill.calls.length;
  state.view = viewOf(MOVIE);
  view.update(element());
  assert.ok(calls.recordView.calls.length > loaded);
  assert.ok(calls.recordView.calls.slice(loaded).every(([key, header]) => key === 'movie:38698' && header === MOVIE));
  assert.ok(calls.backfill.calls.length > filled);
  assert.ok(calls.backfill.calls.slice(filled).every(([key, header]) => key === 'movie:38698' && header === MOVIE));
});

test('the not-found page says so once, as the single H1, with no repeated title in the bar', () => {
  const missing = setup({web: true, view: viewOf(null, {status: 'not_found'})});
  const view = render(missing.element());
  const [bar] = hosts(view.root, 'View').filter((node) => node.props.dataSet?.topAppBar !== undefined);
  assert.ok(bar, 'no top app bar');
  assert.deepEqual(headings(bar), []);
  assert.deepEqual(headings(view.root, 1), ["Couldn't load this movie"]);
  assert.equal(texts(view.root).filter((text) => text === "Couldn't load this movie").length, 1);
  assert.equal(texts(view.root).some((text) => /Title not found/.test(text)), false);
});

test('a missing movie reads exactly as v1 did, under the title v1 gave it, in the words of the shared not-found copy', async () => {
  const {MOVIE_NOT_FOUND} = (await import('../../../../tests/helpers/loadTs.mts')).loadTs<typeof import('@/core/config/seo')>('src/core/config/seo.ts');
  const missing = setup({web: true, view: viewOf(null, {status: 'not_found'})});
  const view = render(missing.element());
  assert.deepEqual(hosts(view.root, 'title').map((node) => node.props.children), [APP_NAME]);
  assert.equal(MOVIE_NOT_FOUND.documentTitle, APP_NAME);
  const shown = texts(view.root).filter((text) => text !== 'Navigate up');
  assert.deepEqual(shown.slice(-4), ["Couldn't load this movie", 'This movie is no longer available in the catalog.', 'Try again', 'Go to Home']);
  assert.deepEqual(shown.slice(-4), [MOVIE_NOT_FOUND.heading, MOVIE_NOT_FOUND.body, MOVIE_NOT_FOUND.retry, MOVIE_NOT_FOUND.home]);
});

test('on web a loaded movie keeps its URL canonical in place, and native, a missing movie or a show never does', () => {
  const web = setup({web: true, webPlatform: true, view: viewOf(MOVIE)});
  render(web.element());
  assert.deepEqual(web.sheets.canonical.map(({titleKey, slug}) => [titleKey, slug]), [[MOVIE.key, MOVIE.slug]]);
  const native = setup({view: viewOf(MOVIE)});
  render(native.element());
  assert.deepEqual(native.sheets.canonical, []);
  const missing = setup({web: true, webPlatform: true, view: viewOf(null, {status: 'not_found'})});
  render(missing.element());
  assert.deepEqual(missing.sheets.canonical, []);
  const loading = setup({web: true, webPlatform: true, view: viewOf(null, {status: 'loading'})});
  render(loading.element());
  assert.deepEqual(loading.sheets.canonical, []);
  const show = setup({web: true, webPlatform: true, titleKey: SHOW.key, view: viewOf(SHOW)});
  render(show.element());
  assert.deepEqual(show.sheets.canonical, []);
});

test('the error page has one H1 at every width: the bar keeps only Navigate up and the title shows once', () => {
  for (const size of [{width: 390, height: 844}, {width: 1280, height: 800}]) {
    for (const [titleKey, key] of [[undefined, 'movie:38698'], ['tv:910001', 'tv:910001']] as const) {
      const failed = setup({web: true, size, titleKey, view: viewOf(null, {key, status: 'error'})});
      const view = render(failed.element());
      const label = `${key} at ${size.width}px`;
      const [bar] = hosts(view.root, 'View').filter((node) => node.props.dataSet?.topAppBar !== undefined);
      assert.ok(bar, `${label}: no top app bar`);
      assert.deepEqual(headings(bar), [], label);
      assert.equal(findByProp(bar, 'aria-label', 'Navigate up').length, 1, label);
      const heading = key.startsWith('tv:') ? 'Series information couldn\u2019t load' : "Couldn't load this movie";
      assert.deepEqual(headings(view.root, 1), [heading], label);
      assert.equal(texts(view.root).filter((text) => text === heading).length, 1, label);
      const [alert] = findByProp(view.root, 'role', 'alert');
      assert.deepEqual(headings(alert, 1), [heading], label);
    }
  }
});

test('a failed background refresh keeps the page and shows a short snackbar', () => {
  const {element, calls} = setup({view: viewOf(MOVIE, {refreshFailed: true})});
  const view = render(element());
  assert.ok(headings(view.root).includes('The Matrix Resurrections'));
  assert.deepEqual(snackbars(calls), [{message: "Couldn't refresh. Showing saved results.", duration: 'short', key: 'title-refresh'}]);
});

test('a failed availability load shows the inline streaming error, and Retry asks the availability batch again', () => {
  const {element, state} = setup({availability: availabilityOf(null, 'error'), view: viewOf(MOVIE)});
  const view = render(element());
  assert.ok(texts(view.root).includes("Couldn't load streaming options."));
  const retry = hosts(view.root, 'Pressable').find((node) => texts(node).includes('Try again'));
  press(retry!);
  assert.equal(state.availability.retry.calls.length, 1);
  assert.equal(state.view!.retry.calls.length, 0);
});

test('a title the availability batch has no entry for says it is not available instead of loading forever', () => {
  const {element} = setup({availability: availabilityOf(null), view: viewOf(MOVIE)});
  const view = render(element());
  assert.ok(texts(view.root).includes('Not available to stream, rent or buy in India right now.'));
});

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}}));
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let round = 0; round < 8; round += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

test('the movie page asks for the YTS title, its releases on the client and Where to watch from one batched availability request', async () => {
  const requests: RecordedRequest[] = [];
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input));
    requests.push({method: init?.method ?? 'GET', path: url.pathname, search: url.search, body: init?.body ?? null});
    if (url.pathname === '/api/v2/title/movie/38698') return json({v: 2, title: MOVIE});
    if (url.pathname === '/api/v2/title/movie/38698/releases') return json({v: 2, key: 'movie:38698', releases: RELEASES});
    if (url.pathname === '/api/v2/availability') return json({v: 2, region: 'IN', items: {'movie:38698': IN_AVAILABILITY}, failed: []});
    return json({error: {code: 'not_found', message: 'Not found.'}}, 404);
  };
  const {element} = setup({realQueries: true, titleKey: 'movie:38698'});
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
    ['GET', '/api/v2/title/movie/38698', ''],
    ['GET', '/api/v2/title/movie/38698/releases', ''],
  ]);
  assert.equal(sorted[0].body, '{"keys":["movie:38698"],"region":"IN"}');
  assert.ok(texts(view.root).includes('2021 · 2h 28m · TV-PG'));
  assert.ok(headings(view.root).includes('Available qualities'));
  assert.equal(findByProp(view.root, 'aria-label', '2160p web · x265, 6.6 GB').length, 1);
  const [region] = findByProp(view.root, 'role', 'region').filter((node) => texts(node).includes('Where to watch'));
  assert.deepEqual(headings(region), ['Where to watch', 'Stream', 'Rent', 'Buy']);
});

function noticeOf(root: TestInstance): TestInstance {
  const modals = hosts(root, 'Modal').filter((node) => texts(node).includes("Downloads aren't available"));
  assert.equal(modals.length, 1, 'one downloads notice');
  return modals[0];
}

test('Available qualities lists every release with v1\'s fields: quality, type, codec, size, seeds and peers', () => {
  const {element, calls} = setup({web: true, releases: RELEASES, view: viewOf(MOVIE)});
  const view = render(element());
  assert.deepEqual(calls.releases.at(-1), 'movie:38698');
  const [region] = findByProp(view.root, 'role', 'region').filter((node) => headings(node).includes('Available qualities'));
  assert.ok(region, 'no Available qualities region');
  const cards = findByProp(region, 'role', 'button');
  assert.deepEqual(cards.map((card) => card.props['aria-label']), [
    '720p bluray · x264, 1.33 GB',
    '1080p bluray · x264, 2.73 GB',
    '720p web · x264, 1.33 GB',
    '1080p web · x264, 2.73 GB',
    '2160p web · x265, 6.6 GB',
  ]);
  const shown = texts(region);
  for (const value of ['2160p', 'web · x265', '6.6 GB · 81 seeds · 9 peers']) assert.ok(shown.includes(value), value);
  const sections = headings(view.root);
  assert.ok(sections.indexOf('Available qualities') > sections.indexOf('Images'));
});

test('tapping a quality opens the downloads notice with that release and v1 copy, never the word torrent', () => {
  const {element} = setup({releases: RELEASES, view: viewOf(MOVIE)});
  const view = render(element());
  assert.equal(noticeOf(view.root).props.visible, false);
  press(byLabel(view.root, '1080p web · x264, 2.73 GB'));
  const sheet = noticeOf(view.root);
  assert.equal(sheet.props.visible, true);
  const shown = texts(sheet);
  for (const copy of ['1080p', 'web · x264', '2.73 GB · 100 seeds · 19 peers', 'Got it']) assert.ok(shown.includes(copy), copy);
  assert.ok(shown.includes("This app is a browsing companion for discovering movies — ratings, trailers, cast, and release details. The file listings you see here are shown for information only, and downloading them isn't supported in this app."));
  assert.ok(shown.includes('Many titles are protected by copyright, and we want to keep things safe and legal for everyone. To watch this movie, please check your favorite streaming service, digital store, or local cinema.'));
  assert.equal(JSON.stringify(shown).match(/torrent|magnet/i), null);
});

function styleOf(node: TestInstance): Record<string, unknown> {
  return Object.assign({}, ...([] as unknown[]).concat(node.props.style).flat(Infinity).filter(Boolean));
}

function labelText(root: TestInstance, value: string): TestInstance {
  const [node] = hosts(root, 'Text').filter((candidate) => texts(candidate).join('') === value);
  assert.ok(node, `no text ${value}`);
  return node;
}

test('the release type and codec are capitalised in the grid and the notice, as v1 showed them, while names stay as v1 read them', () => {
  const {element} = setup({releases: RELEASES, view: viewOf(MOVIE)});
  const view = render(element());
  const [region] = findByProp(view.root, 'role', 'region').filter((node) => headings(node).includes('Available qualities'));
  assert.equal(styleOf(labelText(region, 'bluray · x264')).textTransform, 'capitalize');
  press(byLabel(view.root, '720p bluray · x264, 1.33 GB'));
  assert.equal(styleOf(labelText(noticeOf(view.root), 'bluray · x264')).textTransform, 'capitalize');
});

test('v1\'s Download pill opens the downloads notice for the first release at every width, and is absent without releases', () => {
  for (const size of [{width: 390, height: 844}, {width: 1280, height: 800}]) {
    const label = `${size.width}px`;
    const {element} = setup({web: true, size, releases: RELEASES, view: viewOf(MOVIE)});
    const view = render(element());
    const pills = findByProp(view.root, 'aria-label', 'Download').filter((node) => node.props.role === 'button');
    assert.equal(pills.length, 1, label);
    assert.ok(texts(pills[0]).includes('Download'), label);
    assert.equal(noticeOf(view.root).props.visible, false, label);
    press(pills[0]);
    const sheet = noticeOf(view.root);
    assert.equal(sheet.props.visible, true, label);
    const shown = texts(sheet);
    for (const copy of ['720p', 'bluray · x264', '1.33 GB · 31 seeds · 6 peers']) assert.ok(shown.includes(copy), `${label}: ${copy}`);
    assert.equal(JSON.stringify(texts(view.root)).match(/torrent|magnet/i), null, label);
    const bare = setup({web: true, size, view: viewOf(MOVIE)});
    assert.equal(findByProp(render(bare.element()).root, 'aria-label', 'Download').length, 0, label);
    const show = setup({web: true, size, releases: RELEASES, view: viewOf(SHOW)});
    assert.equal(findByProp(render(show.element()).root, 'aria-label', 'Download').length, 0, label);
  }
});

test('a release tap from the grid or the Download pill reports release_tap with v1\'s fields, and closing the notice reports release_notice_dismiss once', () => {
  const {element, calls} = setup({web: true, releases: RELEASES, view: viewOf(MOVIE)});
  const view = render(element());
  press(byLabel(view.root, '1080p web · x264, 2.73 GB'));
  press(hosts(noticeOf(view.root), 'Pressable').find((node) => texts(node).includes('Got it'))!);
  act(() => noticeOf(view.root).props.onRequestClose());
  press(findByProp(view.root, 'aria-label', 'Download').find((node) => node.props.role === 'button')!);
  act(() => noticeOf(view.root).props.onRequestClose());
  const events = calls.track.calls.map(([event]) => [event.name, event.params]);
  assert.deepEqual(events, [
    ['release_tap', {content_id: 'movie:38698', quality: '1080p', release_type: 'web', size: '2.73 GB'}],
    ['release_notice_dismiss', {content_id: 'movie:38698'}],
    ['release_tap', {content_id: 'movie:38698', quality: '720p', release_type: 'bluray', size: '1.33 GB'}],
    ['release_notice_dismiss', {content_id: 'movie:38698'}],
  ]);
  assert.equal(JSON.stringify(events).match(/torrent|magnet/i), null);
});

test('a movie without releases has no Available qualities section, and a show never asks for releases', () => {
  const movie = setup({view: viewOf(MOVIE)});
  assert.equal(headings(render(movie.element()).root).includes('Available qualities'), false);
  const show = setup({releases: RELEASES, view: viewOf(SHOW)});
  const view = render(show.element());
  assert.equal(headings(view.root).includes('Available qualities'), false);
  assert.equal(hosts(view.root, 'Modal').some((node) => texts(node).includes("Downloads aren't available")), false);
});

test('a show whose episode pages failed keeps its header and says Episode releases unavailable with Try again, as v1 did', () => {
  const {element, state} = setup({web: true, view: viewOf(PARTIAL_SHOW)});
  const view = render(element());
  assert.deepEqual(headings(view.root, 1), ['The Quiet Orchard']);
  const shown = texts(view.root);
  assert.ok(shown.includes('Episode releases unavailable'));
  assert.equal(shown.some((text) => text.startsWith('Latest:')), false);
  const [region] = findByProp(view.root, 'role', 'region').filter((node) => headings(node).includes('Seasons'));
  assert.ok(region, 'no Seasons region');
  assert.ok(texts(region).includes('Episode releases couldn’t load'));
  assert.ok(texts(region).includes('Try again to load the releases for this series.'));
  assert.equal(findByProp(region, 'role', 'listitem').length, 0);
  press(hosts(region, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  assert.equal(state.view!.retry.calls.length, 1);
});

test('expanded windows place Details and More like this in a side column', () => {
  const {element} = setup({size: {width: 1440, height: 900}, view: viewOf(MOVIE)});
  const view = render(element());
  const sections = headings(view.root);
  assert.ok(sections.indexOf('Details') > sections.indexOf('Images'));
  assert.ok(sections.indexOf('More like this') > sections.indexOf('Details'));
  assert.equal(findByProp(view.root, 'role', 'list').some((node) => findByProp(node, 'role', 'listitem').length === MOVIE.recommendations.length), true);
});
