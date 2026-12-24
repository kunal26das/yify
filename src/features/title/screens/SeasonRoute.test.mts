import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TitleArtwork} from '@/core/domain/api';
import type {ShowDetails, ShowResponse} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import type {SeasonPickerSheetProps} from '@/features/title/components/SeasonPickerSheet';
import type {SeasonView} from '@/features/title/hooks/useSeason';
import type {DetailsView} from '@/features/title/hooks/useTitle';
import type {Mocks} from '../../../../tests/helpers/loadTs.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import {React, act, createKit, findByProp, hosts, press, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import showResponse from '../../../server/fixtures/v2/title.tv.910001.json' with {type: 'json'};
import seasonTwoResponse from '../../../server/fixtures/v2/season.tv.910001.2.json' with {type: 'json'};
import otherResponse from '../../../server/fixtures/v2/season.tv.910001.0.json' with {type: 'json'};

type SeasonState = SeasonView & {retry: Spy};

interface SetupOptions {
  web?: boolean;
  params?: Record<string, string>;
  show?: DetailsView<ShowDetails>;
  season?: SeasonState;
  artwork?: Omit<TitleArtwork, 'type'>;
  hydrated?: boolean;
}

interface FindQueries {
  queries: {queryKey: unknown[]}[];
  combine: (results: {data?: unknown}[]) => unknown;
}

const SHOW = (showResponse as ShowResponse).show;
const SEASON_TWO = seasonTwoResponse.episodes;
const OTHER = otherResponse.episodes;

function setup(options: SetupOptions = {}) {
  const kit = createKit({web: options.web === true});
  const params = options.params ?? {id: '910001', season: '2'};
  const state: {show: DetailsView<ShowDetails>; season: SeasonState} = {
    show: options.show ?? {key: 'tv:910001', details: SHOW, summary: null, status: 'ready', refreshFailed: false, retry: spy()},
    season: options.season ?? {episodes: SEASON_TWO, status: 'ready', retry: spy()},
  };
  const requested: unknown[][] = [];
  const pickers: SeasonPickerSheetProps[] = [];
  function Picker(props: SeasonPickerSheetProps) {
    pickers.push(props);
    return React.createElement('SeasonPickerSheet', props);
  }
  const artwork = kit.load<typeof import('@/features/title/public/showArtwork')>('src/features/title/public/showArtwork.ts', {
    '@tanstack/react-query': {useQueries: ({queries, combine}: FindQueries) => {
      for (const query of queries) requested.push(['find', query.queryKey.at(-1)]);
      return combine(queries.map(() => ({data: options.artwork === undefined ? undefined : {v: 2, artwork: options.artwork}})));
    }},
    '@/core/query/options': {findQueryOptions: (imdbId: string) => ({queryKey: ['v2', 'find', imdbId]})},
  });
  const hydration: Mocks = options.hydrated === false ? {'@/core/ui/layout/useWindowClass': {useHydrated: () => false, useWindowClass: () => null}} : {};
  const mod = kit.load<typeof import('@/features/title/screens/SeasonRoute')>('src/features/title/screens/SeasonRoute.tsx', {
    ...hydration,
    'expo-router': {...kit.mocks['expo-router'], useLocalSearchParams: () => params},
    '../hooks/useTitle': {useShow: (key: TitleKey) => {
      requested.push(['show', key]);
      return state.show;
    }},
    '../hooks/useSeason': {useSeason: (key: TitleKey, number: number) => {
      requested.push(['season', key, number]);
      return state.season;
    }},
    '../components/SeasonPickerSheet': {SeasonPickerSheet: Picker},
    '../public/showArtwork': artwork,
  });
  return {kit, mod, state, requested, pickers, element: () => React.createElement(mod.SeasonRoute)};
}

function inModal(node: TestInstance): TestInstance | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'Modal') return parent;
  }
  return null;
}

function headings(root: TestInstance): string[] {
  return hosts(root, 'Text').filter((node) => node.props.role === 'heading' && inModal(node) === null).map((node) => ([] as unknown[]).concat(node.props.children).join(''));
}

test('the season page titles itself by season, links back to the show and lists every release', () => {
  const {element, requested} = setup({web: true});
  const view = render(element());
  assert.deepEqual(requested.slice(0, 2), [['show', 'tv:910001'], ['season', 'tv:910001', 2]]);
  assert.ok(requested.some(([kind, id]) => kind === 'find' && id === 'tt0910001'));
  assert.deepEqual(new Set(headings(view.root)), new Set(['Season 2']));
  assert.deepEqual(hosts(view.root, 'Text').filter((node) => node.props.role === 'heading' && inModal(node) === null).map((node) => node.props['aria-level']), [1, 1]);
  const pageTitle = hosts(view.root, 'View').find((node) => node.props.dataSet && node.props.dataSet.pageTitle === '');
  assert.ok(pageTitle, 'the wide-window page title renders on the web');
  assert.deepEqual(headings(pageTitle), ['Season 2']);
  assert.equal(hosts(pageTitle, 'Text')[0].props['aria-level'], 1);
  const show = findByProp(view.root, 'href', '/title/tv/910001');
  assert.equal(show.length, 1);
  assert.ok(texts(show[0]).includes('Lantern Street'));
  const shown = texts(view.root);
  assert.ok(shown.includes('2 releases'));
  assert.equal(findByProp(view.root, 'role', 'listitem').length, 2);
  assert.ok(shown.includes('S02E02'));
  assert.ok(shown.includes('Lantern Street S02E02 1080p WEB h264-EXAMPLE EZTV'));
  assert.ok(shown.includes('1.88 GB · 210 seeds · 34 peers · 22 Dec 2025'));
  const [head] = hosts(view.root, 'Head');
  assert.match(head.props.children.props.children, /^Season 2 — Lantern Street/);
});

test('Navigate up on the season page dismisses to its show, whether or not the show is below it', () => {
  const {element, kit} = setup();
  const view = render(element());
  press(findByProp(view.root, 'aria-label', 'Navigate up').find((node) => node.type === 'Pressable')!);
  assert.deepEqual(kit.router.dismissTo.calls, [['/title/tv/910001']]);
  assert.equal(kit.router.back.calls.length, 0);
});

test('before hydration the season route renders the title template the export prerendered, and loads nothing', () => {
  const {element, requested} = setup({web: true, hydrated: false, params: {id: '[id]', season: '[season]'}});
  const view = render(element());
  assert.deepEqual(requested, []);
  assert.ok(texts(view.root).includes('Loading title'));
  assert.equal(findByProp(view.root, 'aria-busy', true).length, 1);
  assert.equal(texts(view.root).some((text) => /Season|not found/i.test(text)), false);
});

function notice(root: TestInstance): TestInstance {
  const modals = hosts(root, 'Modal').filter((node) => texts(node).includes("Downloads aren't available"));
  assert.equal(modals.length, 1, 'one downloads notice');
  return modals[0];
}

test('each release row is one labelled button that opens the downloads notice for that release, which Got it closes', async () => {
  const {element} = setup();
  const view = render(element());
  const [row] = findByProp(view.root, 'aria-label', 'S02E02. Lantern Street S02E02 1080p WEB h264-EXAMPLE EZTV. 1.88 GB · 210 seeds · 34 peers · 22 Dec 2025');
  assert.equal(row.props.role, 'button');
  assert.equal(inModal(row), null);
  assert.equal(notice(view.root).props.visible, false);
  press(row);
  const sheet = notice(view.root);
  assert.equal(sheet.props.visible, true);
  const shown = texts(sheet);
  for (const copy of ['S02E02', 'episode', '1.88 GB · 210 seeds · 34 peers', 'Got it']) assert.ok(shown.includes(copy), copy);
  assert.ok(shown.some((text) => text.startsWith('This app is a browsing companion for discovering movies')));
  assert.ok(shown.some((text) => text.startsWith('Many titles are protected by copyright')));
  assert.equal(shown.some((text) => /torrent|magnet/i.test(text)), false);
  press(hosts(sheet, 'Pressable').find((node) => texts(node).includes('Got it'))!);
  assert.ok(texts(notice(view.root)).includes('S02E02'), 'the release stays in the sheet while it animates out');
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  assert.equal(notice(view.root).props.visible, false);
});

test('season 0 is Other releases and its rows read Release', () => {
  const {element} = setup({params: {id: '910001-lantern-street', season: '0'}, season: {episodes: OTHER, status: 'ready', retry: spy()}});
  const view = render(element());
  assert.deepEqual(new Set(headings(view.root)), new Set(['Other releases']));
  const shown = texts(view.root);
  assert.ok(shown.includes('Release'));
  assert.ok(shown.includes('1 release'));
  assert.equal(findByProp(view.root, 'aria-label', 'Other releases. Change season').length, 1);
});

test('the season chip opens the picker and choosing another season replaces the route', () => {
  const {element, pickers, kit} = setup();
  const view = render(element());
  const [chip] = findByProp(view.root, 'aria-label', 'Season 2. Change season');
  assert.equal(pickers.at(-1)!.open, false);
  press(chip);
  assert.equal(pickers.at(-1)!.open, true);
  assert.equal(pickers.at(-1)!.current, 2);
  assert.equal(pickers.at(-1)!.seasons.length, 3);
  act(() => pickers.at(-1)!.onSelect(2));
  assert.deepEqual(kit.router.replace.calls, []);
  press(chip);
  act(() => pickers.at(-1)!.onSelect(0));
  assert.deepEqual(kit.router.replace.calls, [['/title/tv/910001/season/0']]);
  assert.equal(pickers.at(-1)!.open, false);
});

test('a TMDB name replaces the EZTV name when the find lookup has one', () => {
  const {element} = setup({web: true, artwork: {title: 'Lantern Street (US)', overview: '', posterPath: null, backdropPath: null, rating: null}});
  const view = render(element());
  assert.ok(texts(findByProp(view.root, 'href', '/title/tv/910001')[0]).includes('Lantern Street (US)'));
});

test('a season with no releases says so, and loading shows busy skeletons', () => {
  const empty = setup({season: {episodes: [], status: 'ready', retry: spy()}});
  assert.ok(texts(render(empty.element()).root).includes('No episodes listed yet.'));
  const loading = setup({season: {episodes: null, status: 'loading', retry: spy()}});
  const view = render(loading.element());
  assert.ok(findByProp(view.root, 'aria-busy', true).length >= 1);
  assert.ok(texts(view.root).includes('Loading episodes'));
});

test('bad route params and a missing season show the not-found page once; a failed load offers Try again', () => {
  for (const params of [{id: '910001', season: 'one'}, {id: 'abc', season: '1'}, {id: '910001', season: '1000'}]) {
    const {element, requested} = setup({params});
    const shown = texts(render(element()).root);
    assert.equal(shown.filter((line) => line === "We couldn't find this season").length, 1, JSON.stringify(params));
    assert.ok(shown.includes('This season is no longer listed in the catalog.'));
    assert.deepEqual(requested, []);
  }
  const missing = setup({season: {episodes: null, status: 'not_found', retry: spy()}});
  assert.ok(texts(render(missing.element()).root).includes("We couldn't find this season"));
  const failed = setup({season: {episodes: null, status: 'error', retry: spy()}});
  const view = render(failed.element());
  assert.ok(texts(view.root).includes("Couldn't load this season"));
  press(hosts(view.root, 'Pressable').find((node) => texts(node).includes('Try again'))!);
  assert.equal(failed.state.season.retry.calls.length, 1);
});

test('before the show loads there is no show link and the picker has no seasons', () => {
  const pending: DetailsView<ShowDetails> = {key: 'tv:910001', details: null, summary: null, status: 'loading', refreshFailed: false, retry: spy()};
  const {element, pickers} = setup({web: true, show: pending, params: {id: '910001', season: '1'}});
  const view = render(element());
  assert.deepEqual(new Set(headings(view.root)), new Set(['Season 1']));
  assert.equal(findByProp(view.root, 'href', '/title/tv/910001').length, 0);
  assert.equal(texts(view.root).includes('Lantern Street'), false);
  assert.equal(pickers.at(-1)!.seasons.length, 0);
});
