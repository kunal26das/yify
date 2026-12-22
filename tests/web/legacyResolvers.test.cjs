const assert = require('node:assert/strict');
const {test} = require('node:test');
const {QueryClient, QueryClientProvider} = require('@tanstack/react-query');
const {React, act, createKit, findByProp, hosts, press, render, texts} = require('../../src/core/ui/testing/kit.cjs');
const {APP_NAME} = require('../helpers/loadTs.cjs').loadTs('src/core/config/app.ts');

const legacyMovie = require('../../src/server/fixtures/v2/legacyMovie.json')['8462'];
const find = require('../../src/server/fixtures/v2/find.json');

const SCREENS = {
  movie: 'src/features/legacy/screens/LegacyMovieRedirect.tsx',
  show: 'src/features/legacy/screens/LegacyShowRedirect.tsx',
  movies: 'src/features/legacy/screens/LegacyMoviesRedirect.tsx',
  shows: 'src/features/legacy/screens/LegacyShowsRedirect.tsx',
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return {promise, resolve, reject};
}

function setup(screen, params, answer) {
  const kit = createKit({web: true});
  const errors = kit.load('src/core/api/errors.ts');
  const requests = [];
  const respond = (kind, id) => {
    requests.push([kind, id]);
    return answer(kind, id, errors);
  };
  const options = {
    legacyMovieQueryOptions: (v1Id) => ({queryKey: ['v2', 'legacy-movie', v1Id], queryFn: () => respond('legacy', v1Id)}),
    findQueryOptions: (imdbId) => ({queryKey: ['v2', 'find', imdbId], queryFn: () => respond('find', imdbId)}),
  };
  const module = kit.load(SCREENS[screen], {
    'expo-router': {
      ...kit.mocks['expo-router'],
      useLocalSearchParams: () => params,
      Redirect: ({href}) => React.createElement('Redirect', {href}),
    },
    '@/core/api/errors': errors,
    '@/core/query/options': options,
  });
  const Screen = Object.values(module).find((value) => typeof value === 'function');
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = render(React.createElement(QueryClientProvider, {client}, React.createElement(Screen)));
  return {kit, view, requests, errors};
}

function redirects(view) {
  return hosts(view.root, 'Redirect').map((node) => node.props.href);
}

async function settle(ticks = 5) {
  for (let tick = 0; tick < ticks; tick += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

test('/movie/{v1Id} shows a skeleton title while resolving, then redirects to the canonical title', async () => {
  const pending = deferred();
  const {view, requests} = setup('movie', {id: '8462'}, () => pending.promise);
  assert.deepEqual(requests, [['legacy', 8462]]);
  assert.deepEqual(redirects(view), []);
  assert.ok(texts(view.root).includes('Finding this title in the new catalog'));
  assert.equal(findByProp(view.root, 'aria-busy', true).length, 1);
  pending.resolve(legacyMovie);
  await settle();
  assert.deepEqual(redirects(view), ['/title/movie/299536-avengers-infinity-war']);
});

test('/show/{imdbDigits} zero-pads the IMDb id, resolves through find and redirects to the title it names', async () => {
  const lookup = (_kind, imdbId, errors) => (Object.hasOwn(find, imdbId) ? Promise.resolve(find[imdbId]) : Promise.reject(new errors.ApiError(404, 'not_found', null)));
  const thrones = setup('show', {imdbId: '944947'}, lookup);
  await settle();
  assert.deepEqual(thrones.requests, [['find', 'tt0944947']]);
  assert.deepEqual(redirects(thrones.view), ['/title/tv/1399-game-of-thrones']);
  const matrix = setup('show', {imdbId: '133093'}, lookup);
  await settle();
  assert.deepEqual(matrix.requests, [['find', 'tt0133093']]);
  assert.deepEqual(redirects(matrix.view), ['/title/movie/603-the-matrix']);
});

test('an unknown old id or a non-numeric path shows the old-link screen with Search and Home', async () => {
  const missing = setup('movie', {id: '99999999'}, (_kind, _id, errors) => Promise.reject(new errors.ApiError(404, 'not_found', null)));
  await settle();
  const shown = texts(missing.view.root);
  assert.ok(shown.includes(`This link is from an older version of ${APP_NAME}`));
  assert.ok(shown.includes("We couldn't find this title in the new catalog."));
  const links = findByProp(missing.view.root, 'role', 'link');
  assert.deepEqual(links.map((node) => [texts(node).join(''), node.props.href]), [['Search for it', '/search'], ['Go to Home', '/']]);
  for (const link of links) press(link, {button: 0, preventDefault: () => undefined});
  assert.deepEqual(missing.kit.router.push.calls, [['/search'], ['/']]);
  assert.deepEqual(redirects(missing.view), []);
  for (const [screen, params] of [['movie', {id: 'the-matrix'}], ['movie', {id: '0'}], ['show', {imdbId: 'abc'}], ['show', {imdbId: '0000000'}]]) {
    const invalid = setup(screen, params, () => assert.fail('no lookup for an invalid id'));
    await settle();
    assert.deepEqual(invalid.requests, []);
    assert.ok(texts(invalid.view.root).includes(`This link is from an older version of ${APP_NAME}`), JSON.stringify(params));
  }
  const gone = setup('show', {imdbId: '1234567'}, (_kind, _id, errors) => Promise.reject(new errors.ApiError(410, 'not_found', null)));
  await settle();
  assert.ok(texts(gone.view.root).includes(`This link is from an older version of ${APP_NAME}`));
});

test('a network failure or a 502 shows the retry state, and Try again resolves the link', async () => {
  let failures = 2;
  const last = deferred();
  const flaky = setup('movie', {id: '8462'}, (_kind, _id, errors) => {
    if (failures > 0) {
      failures -= 1;
      return Promise.reject(failures === 1 ? new errors.ApiError(502, 'upstream_unavailable', null) : new errors.NetworkError());
    }
    return last.promise;
  });
  await settle();
  assert.ok(texts(flaky.view.root).includes("Couldn't open this link right now"));
  assert.ok(!texts(flaky.view.root).includes(`This link is from an older version of ${APP_NAME}`));
  const retry = () => press(findByProp(flaky.view.root, 'role', 'button').find((node) => texts(node).includes('Try again')));
  retry();
  await settle();
  assert.ok(texts(flaky.view.root).includes("Couldn't open this link right now"));
  retry();
  await settle();
  assert.ok(texts(flaky.view.root).includes('Finding this title in the new catalog'));
  assert.ok(!texts(flaky.view.root).includes("Couldn't open this link right now"));
  last.resolve(legacyMovie);
  await settle();
  assert.deepEqual(redirects(flaky.view), ['/title/movie/299536-avengers-infinity-war']);
  assert.equal(flaky.requests.length, 3);
});

test('/movies maps the v1 parameters to Search and /shows opens Search for TV', () => {
  const movies = setup('movies', {query: 'the matrix', genre: 'sci-fi', sort_by: 'rating', minimum_rating: '7.3', quality: '1080p', order_by: 'desc'}, () => assert.fail('no lookup'));
  assert.deepEqual(redirects(movies.view), ['/search?q=the%20matrix&type=movie&genres=878&sort=rating&rating_min=7']);
  const plain = setup('movies', {}, () => assert.fail('no lookup'));
  assert.deepEqual(redirects(plain.view), ['/search?type=movie']);
  const shows = setup('shows', {}, () => assert.fail('no lookup'));
  assert.deepEqual(redirects(shows.view), ['/search?type=tv']);
});
