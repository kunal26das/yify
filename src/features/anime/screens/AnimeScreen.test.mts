import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AnimeQuery} from '@/core/api/endpoints';
import type {AnimeRelease, AnimeResponse} from '@/core/domain/catalog';
import type {AnimeAccessStatus} from '@/features/anime/public/access';
import {React, act, createKit, hosts, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {RenderResult, TestInstance} from '../../../../tests/helpers/render.mts';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

interface ReleasesQuery {
  data: AnimeResponse | undefined;
  error: Error | null;
  isError: boolean;
  isRefetching: boolean;
  refetch: Spy<Promise<void>>;
}

interface ReleasesRequest {
  request: AnimeQuery;
  enabled: boolean;
}

const errors = loadTs<typeof import('@/core/api/errors')>('src/core/api/errors.ts');
const {ApiError, NetworkError} = errors;

const RELEASES: AnimeRelease[] = Array.from({length: 75}, (_, index) => ({
  id: 1_900_000 + index,
  title: `Moonlight Party - ${String(index + 1).padStart(2, '0')} (1080p)`,
  category: index % 2 === 0 ? 'english' : 'raw',
  uploadedAt: '2026-12-20T08:00:00.000Z',
  size: '1.4 GiB',
  seeds: 1200,
  peers: 3,
  downloadCount: 1,
}));

function query(overrides: Partial<ReleasesQuery> = {}): ReleasesQuery {
  return {data: undefined, error: null, isError: false, isRefetching: false, refetch: spy(() => Promise.resolve()), ...overrides};
}

function setup({access = 'allowed', releases = query({data: {v: 2, releases: RELEASES}})}: {access?: AnimeAccessStatus; releases?: ReleasesQuery} = {}) {
  const kit = createKit();
  const state = {access: {status: access, retry: spy()}, releases};
  const requests: ReleasesRequest[] = [];
  const {AnimeScreen} = kit.load<typeof import('@/features/anime/screens/AnimeScreen')>('src/features/anime/screens/AnimeScreen.tsx', {
    'expo-router': {...kit.mocks['expo-router'], Redirect: ({href}: {href: string}) => React.createElement('Redirect', {href})},
    '@/core/api/errors': errors,
    '../public/access': {useAnimeAccess: () => state.access},
    '../hooks/useAnimeReleases': {
      useAnimeReleases: (request: AnimeQuery, enabled: boolean) => {
        requests.push({request, enabled});
        return state.releases;
      },
    },
  });
  const element = () => React.createElement(AnimeScreen);
  return {kit, state, requests, element, view: render(element())};
}

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return root.findAll((node) => node.type === 'Pressable' && (texts(node).includes(label) || node.props['aria-label'] === label)).at(-1);
}

function refreshControl(view: RenderResult) {
  const [list] = hosts(view.root, 'FlatList');
  return list.props.refreshControl;
}

function redirects(view: RenderResult) {
  return hosts(view.root, 'Redirect').map((node) => node.props.href);
}

test('a signed-out or unsubscribed visitor is sent home without asking for releases', () => {
  const {view, requests} = setup({access: 'denied'});
  assert.deepEqual(redirects(view), ['/']);
  assert.ok(requests.every(({enabled}) => enabled === false));
});

test('the screen checks the subscription first and offers a retry when verification is unavailable', () => {
  const checking = setup({access: 'checking'});
  assert.ok(texts(checking.view.root).includes('Checking subscription'));
  assert.ok(checking.requests.every(({enabled}) => enabled === false));
  const unavailable = setup({access: 'unavailable'});
  assert.ok(texts(unavailable.view.root).includes('Couldn’t verify your subscription'));
  assert.ok(texts(unavailable.view.root).includes('Please try again in a moment.'));
  act(() => pressable(unavailable.view.root, 'Try again')!.props.onPress({}));
  assert.equal(unavailable.state.access.retry.calls.length, 1);
});

test('a subscriber sees the recent releases with categories, rows and a full-feed footer', () => {
  const {view, requests} = setup();
  const lines = texts(view.root);
  for (const line of ['Anime', 'Recent releases', 'The latest anime releases', 'All anime', 'English translated', 'Other translations', 'Untranslated', 'Music videos']) {
    assert.ok(lines.includes(line), line);
  }
  assert.ok(lines.includes('Moonlight Party - 01 (1080p)'));
  assert.ok(lines.includes('1,200 seeds · 3 peers · 1 download'));
  assert.ok(lines.includes('Showing the latest 75 releases. Refine your search for a specific title.'));
  assert.deepEqual(requests.at(-1), {request: {category: null, query: ''}, enabled: true});
  const [input] = hosts(view.root, 'TextInput');
  assert.equal(input.props.placeholder, 'Search anime releases');
  assert.equal(input.props.maxLength, 200);
  assert.equal(refreshControl(view).type, 'RefreshControl');
  assert.equal(refreshControl(view).props.refreshing, false);
  assert.equal(lines.some((line) => /nyaa|torrent/i.test(line)), false);
});

test('a category and a submitted search ask for that slice, and clearing the field returns to the feed', () => {
  const {view, requests} = setup();
  act(() => pressable(view.root, 'Untranslated')!.props.onPress({}));
  assert.deepEqual(requests.at(-1)!.request, {category: 'raw', query: ''});
  const [input] = hosts(view.root, 'TextInput');
  act(() => input.props.onChangeText('  moonlight  '));
  act(() => hosts(view.root, 'TextInput')[0].props.onSubmitEditing({nativeEvent: {text: '  moonlight  '}}));
  assert.deepEqual(requests.at(-1)!.request, {category: 'raw', query: 'moonlight'});
  assert.ok(texts(view.root).includes('Search results'));
  assert.ok(texts(view.root).includes('For “moonlight”'));
  act(() => hosts(view.root, 'TextInput')[0].props.onChangeText(''));
  assert.deepEqual(requests.at(-1)!.request, {category: 'raw', query: ''});
  assert.ok(texts(view.root).includes('Recent releases'));
});

test('pull to refresh and the app bar action both reload the feed', () => {
  const {view, state} = setup();
  act(() => refreshControl(view).props.onRefresh());
  act(() => pressable(view.root, 'Refresh anime releases')!.props.onPress({}));
  assert.equal(state.releases.refetch.calls.length, 2);
});

test('a failed refresh keeps the last releases under a banner with Retry', () => {
  const {view, state} = setup({releases: query({data: {v: 2, releases: RELEASES.slice(0, 2)}, isError: true, error: new NetworkError()})});
  const lines = texts(view.root);
  assert.ok(lines.includes('Couldn’t refresh. Showing the last loaded releases.'));
  assert.ok(lines.includes('Moonlight Party - 02 (1080p)'));
  assert.ok(lines.includes('2 releases in this feed.'));
  act(() => pressable(view.root, 'Retry')!.props.onPress({}));
  assert.equal(state.releases.refetch.calls.length, 1);
});

test('a first load that fails shows the unavailable state, and an empty answer shows the empty state', () => {
  const failed = setup({releases: query({isError: true, error: new NetworkError()})});
  assert.ok(texts(failed.view.root).includes('Anime releases couldn’t load'));
  assert.ok(texts(failed.view.root).includes('The release feed is unavailable right now. Try again.'));
  act(() => pressable(failed.view.root, 'Try again')!.props.onPress({}));
  assert.equal(failed.state.releases.refetch.calls.length, 1);
  const empty = setup({releases: query({data: {v: 2, releases: []}})});
  assert.ok(texts(empty.view.root).includes('No matching releases'));
  assert.ok(texts(empty.view.root).includes('Try a different category or check again for new releases.'));
});

test('a subscription that lapses while the screen is open sends the visitor home', () => {
  const {view} = setup({releases: query({isError: true, error: new ApiError(403, 'subscription_required', null)})});
  assert.deepEqual(redirects(view), ['/']);
});
