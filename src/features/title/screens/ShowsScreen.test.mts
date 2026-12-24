import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import type {TitleArtwork} from '@/core/domain/api';
import type {ShowsResponse, ShowSummary} from '@/core/domain/catalog';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import type {RenderResult, TestInstance} from '../../../../tests/helpers/render.mts';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import {React, act, createKit, findByProp, hosts, press, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import showsPages from '../../../server/fixtures/v2/shows.json' with {type: 'json'};
import brand from '../../../../config/brand.json' with {type: 'json'};

type TitleCard = Extract<MediaCardItem, {kind: 'title'}>;

interface SetupOptions {
  pages: Record<number, ShowsResponse>;
  failPages?: number[];
  finds?: Record<string, TitleArtwork>;
}

const require = createRequire(import.meta.url);
const {QueryClient, QueryClientProvider}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const SHOWS = (showsPages as Record<string, ShowsResponse>)['1'].results;
const {appName: APP_NAME} = brand;
const originalFetch = globalThis.fetch;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  globalThis.fetch = originalFetch;
});

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}}));
}

function page(number: number, results: ShowSummary[], hasMore = true): ShowsResponse {
  return {v: 2, page: number, hasMore, results};
}

function artwork(title: string): TitleArtwork {
  return {type: 'tv', title, overview: '', posterPath: `/${title.toLowerCase().replace(/[^a-z]+/g, '')}poster.jpg`, backdropPath: null, rating: null};
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let round = 0; round < 10; round += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function setup({pages, failPages = [], finds = {}}: SetupOptions) {
  const requests: string[] = [];
  globalThis.fetch = (input) => {
    const url = new URL(String(input));
    requests.push(`${url.pathname}${url.search}`);
    if (url.pathname === '/api/v2/shows') {
      const number = Number(url.searchParams.get('page'));
      if (failPages.includes(number)) return json({error: {code: 'upstream_unavailable', message: 'Unavailable.'}}, 502);
      return json(pages[number] ?? page(number, [], false));
    }
    const find = /^\/api\/v2\/find\/(tt\d+)$/.exec(url.pathname);
    if (find !== null && finds[find[1]] !== undefined) return json({v: 2, imdbId: find[1], artwork: finds[find[1]]});
    if (url.pathname === '/api/v2/find') {
      const ids = url.searchParams.get('ids')!.split(',');
      return json({v: 2, items: Object.fromEntries(ids.map((imdbId) => [imdbId, finds[imdbId] ?? null])), failed: []});
    }
    return json({error: {code: 'not_found', message: 'Not found.'}}, 404);
  };
  const kit = createKit();
  const openMedia = spy();
  const track = spy();
  const {ShowsScreen} = kit.load<typeof import('@/features/title/screens/ShowsScreen')>('src/features/title/screens/ShowsScreen.tsx', {
    '../public/useOpenMedia': {useOpenMedia: () => openMedia},
    '@/core/platform/telemetry/events': {track, contentId: (type: string, id: number) => `${type}:${id}`},
  });
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = render(React.createElement(QueryClientProvider, {client}, React.createElement(ShowsScreen)));
  cleanups.push(async () => {
    view.unmount();
    await client.cancelQueries();
    client.clear();
  });
  return {kit, view, requests, openMedia, failPages, track};
}

function events(track: Spy): unknown[][] {
  return track.calls.map(([event]) => [event.name, event.params]);
}

function grid(view: RenderResult): TestInstance {
  return hosts(view.root, 'FlatList')[0];
}

function cards(view: RenderResult): TestInstance[] {
  return hosts(view.root, 'Pressable').filter((node) => typeof node.props['aria-label'] === 'string' && node.props['aria-label'].includes('TV show'));
}

function findRequests(requests: string[]): string[][] {
  return requests.filter((path) => /^\/api\/v2\/find[/?]/.test(path)).map((path) => {
    const url = new URL(path, 'http://127.0.0.1');
    return url.pathname === '/api/v2/find' ? url.searchParams.get('ids')!.split(',') : [url.pathname.slice('/api/v2/find/'.length)];
  });
}

function finds(requests: string[]): string[] {
  return findRequests(requests).flat();
}

async function see(view: RenderResult, items: TitleCard[]): Promise<void> {
  act(() => grid(view).props.onViewableItemsChanged({viewableItems: items.map((item, index) => ({item, key: item.title.key, index, isViewable: true})), changed: []}));
  await settle();
}

test('Shows lists page 1 of the feed with each latest episode, under the static Shows title, and looks nothing up before it is seen', async () => {
  const {view, requests} = setup({pages: {1: page(1, SHOWS.slice(0, 4))}});
  await settle();
  assert.deepEqual(requests, ['/api/v2/shows?page=1']);
  assert.deepEqual(cards(view).map((node) => node.props['aria-label']), [
    'Harbor Lights, TV show, Latest S01E05',
    'The Quiet Orchard, TV show, Latest S03E12',
    'Signal Coast, TV show, Latest S02E01',
    'Paper Moons, TV show, Latest S01E08',
  ]);
  assert.ok(texts(view.root).includes('Latest S01E05'));
  assert.deepEqual(hosts(view.root, 'title').map((node) => node.props.children), [`Shows | ${APP_NAME}`]);
  assert.ok(texts(view.root).includes('Shows'));
  assert.deepEqual(finds(requests), []);
});

test('only shows reported on screen are looked up, and their find title and poster replace the feed values', async () => {
  const {view, requests} = setup({
    pages: {1: page(1, SHOWS.slice(0, 4), false)},
    finds: {[SHOWS[1].imdbId]: artwork('The Quiet Orchard (2024)')},
  });
  await settle();
  const items = grid(view).props.data;
  await see(view, [items[1], items[2]]);
  assert.deepEqual(findRequests(requests), [[SHOWS[1].imdbId, SHOWS[2].imdbId]]);
  assert.ok(requests.includes(`/api/v2/find?ids=${SHOWS[1].imdbId},${SHOWS[2].imdbId}`));
  const decorated = grid(view).props.data;
  assert.equal(decorated[1].title.title, 'The Quiet Orchard (2024)');
  assert.equal(decorated[1].title.posterPath, '/thequietorchardposter.jpg');
  assert.equal(decorated[2].title.title, SHOWS[2].title);
  assert.equal(decorated[0].title.posterPath, SHOWS[0].thumbnailPath);
  await see(view, [decorated[1]]);
  assert.deepEqual(finds(requests), [SHOWS[1].imdbId, SHOWS[2].imdbId]);
  await see(view, [decorated[0]]);
  assert.deepEqual(finds(requests), [SHOWS[1].imdbId, SHOWS[2].imdbId, SHOWS[0].imdbId]);
  assert.ok(requests.includes(`/api/v2/find/${SHOWS[0].imdbId}`));
});

test('reaching the end pages through the feed, drops shows already listed and decorates the new page only when seen', async () => {
  const {view, requests} = setup({
    pages: {
      1: page(1, SHOWS.slice(0, 3)),
      2: page(2, [SHOWS[2], SHOWS[3], SHOWS[4]], false),
    },
  });
  await settle();
  assert.equal(grid(view).props.data.length, 3);
  act(() => grid(view).props.onEndReached());
  await settle();
  assert.deepEqual(requests.filter((path) => path.startsWith('/api/v2/shows')), ['/api/v2/shows?page=1', '/api/v2/shows?page=2']);
  assert.deepEqual(grid(view).props.data.map((item: TitleCard) => item.title.key), SHOWS.slice(0, 5).map((show) => show.key));
  act(() => grid(view).props.onEndReached());
  await settle();
  assert.equal(requests.filter((path) => path.startsWith('/api/v2/shows')).length, 2);
  await see(view, [grid(view).props.data[4]]);
  assert.deepEqual(finds(requests), [SHOWS[4].imdbId]);
});

test('pages that bring no new show are skipped until one does, as v1 did', async () => {
  const {view, requests} = setup({
    pages: {
      1: page(1, SHOWS.slice(0, 2)),
      2: page(2, [SHOWS[0]]),
      3: page(3, [SHOWS[1]]),
      4: page(4, [SHOWS[5]], false),
    },
  });
  await settle();
  act(() => grid(view).props.onEndReached());
  for (let round = 0; round < 3; round += 1) await settle();
  assert.deepEqual(requests.filter((path) => path.startsWith('/api/v2/shows')), ['/api/v2/shows?page=1', '/api/v2/shows?page=2', '/api/v2/shows?page=3', '/api/v2/shows?page=4']);
  assert.deepEqual(grid(view).props.data.map((item: TitleCard) => item.title.key), [SHOWS[0].key, SHOWS[1].key, SHOWS[5].key]);
});

test('a first page that fails says Shows couldn’t load with v1 copy, Try again and Browse movies', async () => {
  const {kit, view, requests, failPages} = setup({pages: {1: page(1, SHOWS.slice(0, 2), false)}, failPages: [1]});
  await settle();
  const shown = texts(view.root);
  assert.ok(shown.includes('Shows couldn’t load'));
  assert.ok(shown.includes('Series browsing is temporarily unavailable. Try again to reconnect.'));
  assert.equal(hosts(view.root, 'FlatList').length, 0);
  press(hosts(view.root, 'Pressable').find((node) => texts(node).includes('Browse movies'))!);
  assert.deepEqual(kit.router.push.calls, [['/search']]);
  failPages.splice(0);
  press(hosts(view.root, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  await settle();
  assert.deepEqual(requests, ['/api/v2/shows?page=1', '/api/v2/shows?page=1']);
  assert.equal(cards(view).length, 2);
});

test('an empty feed says No series listed yet, and a later page that fails offers Try again in place', async () => {
  const empty = setup({pages: {1: page(1, [], false)}});
  await settle();
  assert.ok(texts(empty.view.root).includes('No series listed yet'));
  assert.ok(texts(empty.view.root).includes('The catalog returned no series. Check again for new listings.'));
  const later = setup({pages: {1: page(1, SHOWS.slice(0, 2)), 2: page(2, SHOWS.slice(2, 3), false)}, failPages: [2]});
  await settle();
  act(() => grid(later.view).props.onEndReached());
  await settle();
  assert.equal(findByProp(later.view.root, 'role', 'alert').length, 1);
  later.failPages.splice(0);
  press(hosts(later.view.root, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  await settle();
  assert.equal(grid(later.view).props.data.length, 3);
});

test('opening a show card opens its title page through the shared open-title flow', async () => {
  const {view, openMedia} = setup({pages: {1: page(1, SHOWS.slice(0, 1), false)}});
  await settle();
  press(cards(view)[0]);
  assert.equal(openMedia.calls.length, 1);
  assert.equal(openMedia.calls[0][0].title.key, SHOWS[0].key);
});

test('Shows reports one shows_impression with the count of its first shows, as v1 did, and none for later pages', async () => {
  const {view, track} = setup({
    pages: {
      1: page(1, SHOWS.slice(0, 3)),
      2: page(2, SHOWS.slice(3, 5), false),
    },
  });
  await settle();
  assert.deepEqual(events(track), [['shows_impression', {show_count: 3}]]);
  act(() => grid(view).props.onEndReached());
  await settle();
  assert.equal(grid(view).props.data.length, 5);
  assert.deepEqual(events(track), [['shows_impression', {show_count: 3}]]);
  const skipped = setup({pages: {1: page(1, []), 2: page(2, SHOWS.slice(0, 2), false)}});
  await settle();
  assert.deepEqual(events(skipped.track), [['shows_impression', {show_count: 2}]]);
  const empty = setup({pages: {1: page(1, [], false)}});
  await settle();
  assert.deepEqual(events(empty.track), []);
});

test('every failed load with no show on screen reports shows_unavailable, and a failed later page does not', async () => {
  const {view, failPages, track} = setup({pages: {1: page(1, SHOWS.slice(0, 2), false)}, failPages: [1]});
  await settle();
  assert.deepEqual(events(track), [['shows_unavailable', {}]]);
  press(hosts(view.root, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  await settle();
  assert.deepEqual(events(track), [['shows_unavailable', {}], ['shows_unavailable', {}]]);
  failPages.splice(0);
  press(hosts(view.root, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  await settle();
  assert.deepEqual(events(track), [['shows_unavailable', {}], ['shows_unavailable', {}], ['shows_impression', {show_count: 2}]]);
  const later = setup({pages: {1: page(1, SHOWS.slice(0, 2)), 2: page(2, SHOWS.slice(2, 3), false)}, failPages: [2]});
  await settle();
  act(() => grid(later.view).props.onEndReached());
  await settle();
  assert.deepEqual(events(later.track), [['shows_impression', {show_count: 2}]]);
  const names = [...events(track), ...events(later.track)].flat();
  assert.equal(JSON.stringify(names).match(/torrent|magnet/i), null);
});
