import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import type {SearchUrlState} from '@/core/navigation/searchUrl';
import type {UrlCodec, UrlState} from '@/core/navigation/urlState';
import {loadTs} from '../../../tests/helpers/loadTs.mts';
import {act, render} from '../../../tests/helpers/render.mts';

type RouteParams = Record<string, string | string[] | null>;
type ParamUpdate = Record<string, string | undefined>;

const {searchUrlCodec} = loadTs<typeof import('@/core/navigation/searchUrl')>('src/core/navigation/searchUrl.ts');
const {DEFAULT_SEARCH_URL_STATE} = loadTs<typeof import('@/core/domain/search')>('src/core/domain/search.ts');

function setup(initial: RouteParams, {hydrated = true}: {hydrated?: boolean} = {}) {
  let params = initial;
  const writes: ParamUpdate[] = [];
  const navigation = {
    setParams(update: ParamUpdate) {
      writes.push(update);
    },
  };
  const expoRouter = {
    useLocalSearchParams: () => ({...params}),
    useNavigation: () => navigation,
    get router() {
      throw new Error('the global router must not be used');
    },
  };
  const {useUrlState} = loadTs<typeof import('@/core/navigation/urlState')>('src/core/navigation/urlState.ts', {'expo-router': expoRouter, '@/core/ui/layout/useWindowClass': {useHydrated: () => hydrated}});
  const seen: UrlState<SearchUrlState>[] = [];
  function Probe() {
    const url = useUrlState(searchUrlCodec);
    seen.push(url);
    return React.createElement('Text', null, url.state.q);
  }
  const view = render(React.createElement(Probe));
  return {
    seen,
    writes,
    latest: () => seen[seen.length - 1],
    navigate(next: RouteParams) {
      params = next;
      view.update(React.createElement(Probe));
    },
    unmount: () => view.unmount(),
  };
}

test('URL state is the codec parse of the route params', () => {
  const screen = setup({q: 'dune', genre: 'drama', page: '2', sort: null, quality: ['2160p', '720p']});
  assert.deepEqual(screen.latest().state, {...DEFAULT_SEARCH_URL_STATE, q: 'dune', genre: 'drama', quality: '2160p'});
  screen.unmount();
});

test('while the screen hydrates the URL state is the default, as in the page prerendered without a request', () => {
  const screen = setup({q: 'dune', genre: 'drama'}, {hydrated: false});
  assert.deepEqual(screen.latest().state, DEFAULT_SEARCH_URL_STATE);
  screen.unmount();
});

test('the state and commit keep their identity until a codec param changes', () => {
  const screen = setup({q: 'dune'});
  const first = screen.latest();
  screen.navigate({q: 'dune'});
  screen.navigate({q: 'dune', page: '3', '#': 'top'});
  assert.equal(screen.seen.length, 3);
  assert.equal(screen.latest(), first);
  assert.equal(screen.latest().state, first.state);
  screen.navigate({q: 'dune', genre: 'western'});
  assert.notEqual(screen.latest().state, first.state);
  assert.equal(screen.latest().commit, first.commit);
  assert.equal(screen.latest().state.genre, 'western');
  screen.unmount();
});

test('commit writes every codec key through the screen navigation and clears defaults', () => {
  const screen = setup({q: 'dune', quality: '720p', sort: 'rating'});
  act(() => screen.latest().commit({...screen.latest().state, q: '', quality: null, genre: 'drama', sort: null, rating: 7}));
  assert.deepEqual(screen.writes, [{
    q: undefined,
    genre: 'drama',
    quality: undefined,
    rating: '7',
    sort: undefined,
    order: undefined,
  }]);
  assert.deepEqual(Object.keys(screen.writes[0]), [...searchUrlCodec.keys]);
  screen.unmount();
});

test('the codec parses every route param, including aliases it never writes', () => {
  let params = {tab: 'insights'};
  const expoRouter = {useLocalSearchParams: () => ({...params}), useNavigation: () => ({setParams() {}})};
  const {useUrlState} = loadTs<typeof import('@/core/navigation/urlState')>('src/core/navigation/urlState.ts', {'expo-router': expoRouter, '@/core/ui/layout/useWindowClass': {useHydrated: () => true}});
  const sectionCodec: UrlCodec<{section: string}> = {
    keys: ['section'],
    parse: (all: Record<string, string | undefined>) => ({section: all.section ?? (all.tab === 'insights' ? 'watched' : 'watchlist')}),
    serialize: (state) => ({section: state.section === 'watchlist' ? undefined : state.section}),
  };
  let url: UrlState<{section: string}> | undefined;
  function Probe() {
    url = useUrlState(sectionCodec);
    return null;
  }
  const view = render(React.createElement(Probe));
  assert.deepEqual(url!.state, {section: 'watched'});
  view.unmount();
});

