const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, createKit, render, spy} = require('../../../core/ui/testing/kit.cjs');

const SEARCH = require('../../../server/fixtures/v2/search.json')['page=1&limit=50&query_term=matrix&sort_by=date_added&order_by=desc'];
const MOVIE = require('../../../server/fixtures/v2/title.movie.38698.json').title;
const SHOW = require('../../../server/fixtures/v2/title.tv.910001.json').show;

function query(overrides = {}) {
  return {data: undefined, isPlaceholderData: false, isError: false, isPaused: false, error: null, isRefetchError: false, refetch: spy(), ...overrides};
}

function setup() {
  const kit = createKit();
  const cache = kit.load('src/core/api/summaryCache.ts');
  const errors = kit.load('src/core/api/errors.ts');
  const decode = kit.load('src/core/api/decode.ts', {'./summaryCache': cache, './errors': errors});
  const state = {query: query(), options: null};
  const {useMovie, useShow} = kit.load('src/features/title/hooks/useTitle.ts', {
    '@tanstack/react-query': {
      useQuery: (options) => {
        state.options = options;
        return state.query;
      },
    },
    '@/core/api/errors': errors,
    '@/core/api/summaryCache': cache,
    '../public/titleQuery': {
      movieQueryOptions: (key) => ({queryKey: ['v2', 'title', key]}),
      showQueryOptions: (key) => ({queryKey: ['v2', 'title', key]}),
    },
  });
  const seen = [];
  function MovieProbe({titleKey}) {
    seen.push(useMovie(titleKey));
    return null;
  }
  function ShowProbe({titleKey}) {
    seen.push(useShow(titleKey));
    return null;
  }
  const mount = (titleKey) => render(React.createElement(titleKey.startsWith('tv:') ? ShowProbe : MovieProbe, {titleKey}));
  return {errors, decode, state, seen, mount};
}

test('a movie opened from search has its summary from the cache on the first render, before details arrive', () => {
  const {decode, seen, mount} = setup();
  decode.decodeCatalogSearchResponse(SEARCH);
  mount('movie:38698');
  const [first] = seen;
  const listed = SEARCH.results.find((result) => result.key === 'movie:38698');
  assert.equal(first.status, 'loading');
  assert.equal(first.details, null);
  assert.equal(first.summary?.title, 'The Matrix Resurrections');
  assert.equal(first.summary?.year, 2021);
  assert.equal(first.summary?.posterPath, listed.posterPath);
});

test('without a remembered summary there is nothing to show until details arrive, and then the movie is ready', () => {
  const {state, seen, mount} = setup();
  mount('movie:38698');
  assert.equal(seen[0].summary, null);
  assert.equal(seen[0].details, null);
  state.query = query({data: MOVIE});
  mount('movie:38698');
  assert.equal(seen.at(-1).status, 'ready');
  assert.equal(seen.at(-1).details, MOVIE);
});

test('a 404 is not found, other failures are errors, and a paused query is offline', () => {
  const {errors, state, seen, mount} = setup();
  state.query = query({isError: true, error: new errors.ApiError(404, 'not_found', null)});
  mount('movie:1');
  assert.equal(seen.at(-1).status, 'not_found');
  state.query = query({isError: true, error: new errors.ApiError(502, 'upstream_unavailable', null)});
  mount('movie:2');
  assert.equal(seen.at(-1).status, 'error');
  state.query = query({isPaused: true});
  mount('tv:3');
  assert.equal(seen.at(-1).status, 'offline');
});

test('a movie loads from its own query without seed data, and keeps placeholder data only for the same id', () => {
  const {state, seen, mount} = setup();
  mount('movie:38698');
  assert.deepEqual(state.options.queryKey, ['v2', 'title', 'movie:38698']);
  assert.equal(state.options.initialData, undefined);
  assert.equal(seen.at(-1).status, 'loading');
  assert.equal(seen.at(-1).details, null);
  assert.equal(state.options.placeholderData(MOVIE), MOVIE);
  assert.equal(state.options.placeholderData({...MOVIE, key: 'movie:38699'}), undefined);
  assert.equal(state.options.placeholderData(undefined), undefined);
});

test('a show loads from its own query without seed data, and a failed refresh keeps the show with retry', () => {
  const {state, seen, mount} = setup();
  state.query = query({data: SHOW, isRefetchError: true});
  mount('tv:910001');
  assert.deepEqual(state.options.queryKey, ['v2', 'title', 'tv:910001']);
  assert.equal(state.options.initialData, undefined);
  assert.equal(seen.at(-1).status, 'ready');
  assert.equal(seen.at(-1).details.title, 'Lantern Street');
  assert.equal(seen.at(-1).refreshFailed, true);
  seen.at(-1).retry();
  assert.equal(state.query.refetch.calls.length, 1);
  assert.equal(state.options.placeholderData({...SHOW, key: 'tv:9100001'}), undefined);
  assert.equal(state.options.placeholderData(SHOW), SHOW);
});
