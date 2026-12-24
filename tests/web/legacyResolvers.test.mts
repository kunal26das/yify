import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, createKit, findByProp, hosts, press, render, texts} from '../../src/core/ui/testing/kit.mts';
import {loadTs} from '../helpers/loadTs.mts';
import type {RenderResult} from '../helpers/render.mts';

type ScreenName = 'movie' | 'show' | 'movies';

type ScreenParams = Readonly<Record<string, string | readonly string[]>>;

const {APP_NAME} = loadTs<typeof import('@/core/config/app')>('src/core/config/app.ts');

const SCREENS: Readonly<Record<ScreenName, string>> = {
  movie: 'src/features/legacy/screens/LegacyMovieRedirect.tsx',
  show: 'src/features/legacy/screens/LegacyShowRedirect.tsx',
  movies: 'src/features/legacy/screens/LegacyMoviesRedirect.tsx',
};

function setup(screen: ScreenName, params: ScreenParams) {
  const kit = createKit({web: true});
  const fetches: unknown[][] = [];
  const module = kit.load<Readonly<Record<string, unknown>>>(SCREENS[screen], {
    'expo-router': {
      ...kit.mocks['expo-router'],
      useLocalSearchParams: () => params,
      Redirect: ({href}: {href: string}) => React.createElement('Redirect', {href}),
    },
  });
  const Screen = Object.values(module).find((value): value is React.ComponentType => typeof value === 'function');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (...args: unknown[]) => {
    fetches.push(args);
    return Promise.reject(new Error('no request expected'));
  };
  try {
    const view = render(React.createElement(Screen!));
    return {kit, view, fetches};
  } finally {
    globalThis.fetch = realFetch;
  }
}

function redirects(view: RenderResult): string[] {
  return hosts(view.root, 'Redirect').map((node) => node.props.href);
}

test('/movie/{v1Id} converts directly to the movie page, whose document answers the canonical 301', () => {
  const {view, fetches} = setup('movie', {id: '38698'});
  assert.deepEqual(redirects(view), ['/title/movie/38698']);
  assert.ok(texts(view.root).includes('Opening this title'));
  assert.equal(findByProp(view.root, 'aria-busy', true).length, 1);
  assert.deepEqual(fetches, []);
  assert.deepEqual(redirects(setup('movie', {id: ['8462', 'x']}).view), ['/title/movie/8462']);
});

test('/show/{imdbDigits} converts the IMDb digits to the show number without a lookup', () => {
  for (const [digits, href] of [['0944947', '/title/tv/944947'], ['944947', '/title/tv/944947'], ['tt0069658', '/title/tv/69658'], ['0069658', '/title/tv/69658']]) {
    const {view, fetches} = setup('show', {imdbId: digits});
    assert.deepEqual(redirects(view), [href], digits);
    assert.deepEqual(fetches, []);
  }
});

test('a malformed old id shows the old-link screen with Search and Home', () => {
  for (const [screen, params] of [['movie', {id: 'the-matrix'}], ['movie', {id: '0'}], ['movie', {id: '2147483648'}], ['movie', {}], ['show', {imdbId: 'abc'}], ['show', {imdbId: '0000000'}]] as const) {
    const invalid = setup(screen, params);
    const shown = texts(invalid.view.root);
    assert.ok(shown.includes(`This link is from an older version of ${APP_NAME}`), JSON.stringify(params));
    assert.ok(shown.includes("We couldn't find this title in the new catalog."));
    assert.deepEqual(redirects(invalid.view), []);
    const links = findByProp(invalid.view.root, 'role', 'link');
    assert.deepEqual(links.map((node) => [texts(node).join(''), node.props.href]), [['Search for it', '/search'], ['Go to Home', '/']]);
    for (const link of links) press(link, {button: 0, preventDefault: () => undefined});
    assert.deepEqual(invalid.kit.router.push.calls, [['/search'], ['/']]);
  }
});

test('/movies maps the v1 parameters one to one onto Search and drops the rest', () => {
  const movies = setup('movies', {query: 'the matrix', genre: 'Sci-Fi', sort_by: 'rating', minimum_rating: '7.3', quality: '1080p', order_by: 'asc', focus: 'search'});
  assert.deepEqual(redirects(movies.view), ['/search?q=the%20matrix&genre=sci-fi&quality=1080p&rating=7&sort=rating&order=asc']);
  const acceptance = setup('movies', {genre: 'action', quality: '2160p', minimum_rating: '7', sort_by: 'like_count', order_by: 'asc'});
  assert.deepEqual(redirects(acceptance.view), ['/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc']);
  const invalid = setup('movies', {genre: 'anime', quality: '4k', minimum_rating: '10', sort_by: 'popularity', order_by: 'up'});
  assert.deepEqual(redirects(invalid.view), ['/search']);
  assert.deepEqual(redirects(setup('movies', {}).view), ['/search']);
});
