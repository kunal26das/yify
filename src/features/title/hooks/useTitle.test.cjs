const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, createKit, render, spy} = require('../../../core/ui/testing/kit.cjs');

const PERSON = require('../../../server/fixtures/v2/person.6384.json');
const MOVIE = require('../../../server/fixtures/v2/title.movie.603.json').title;

function query(overrides = {}) {
  return {data: undefined, isPlaceholderData: false, isError: false, isPaused: false, error: null, isRefetchError: false, refetch: spy(), ...overrides};
}

function setup() {
  const kit = createKit();
  const cache = kit.load('src/core/api/summaryCache.ts');
  const errors = kit.load('src/core/api/errors.ts');
  const decode = kit.load('src/core/api/decode.ts', {'./summaryCache': cache, './errors': errors});
  const state = {query: query(), options: null};
  const {useTitle} = kit.load('src/features/title/hooks/useTitle.ts', {
    '@tanstack/react-query': {
      useQuery: (options) => {
        state.options = options;
        return state.query;
      },
    },
    '@/core/api/errors': errors,
    '@/core/api/summaryCache': cache,
    '../public/titleQuery': {titleQueryOptions: (key) => ({queryKey: ['title', key]})},
  });
  const seen = [];
  function Probe({titleKey, initialData}) {
    seen.push(useTitle(titleKey, initialData));
    return null;
  }
  const mount = (titleKey, initialData = null) => render(React.createElement(Probe, {titleKey, initialData}));
  return {errors, decode, state, seen, mount};
}

test('a title opened from a rail has its header from the summary cache on the first render, before details arrive (A10 item 12)', () => {
  const {decode, seen, mount} = setup();
  decode.decodePersonResponse(PERSON);
  mount('movie:603');
  const [first] = seen;
  assert.equal(first.status, 'loading');
  assert.equal(first.details, null);
  assert.equal(first.header?.title, 'The Matrix');
  assert.equal(first.header?.year, 1999);
  assert.equal(first.header?.posterPath, '/dXNAPwY7VrqMAo51EKhhCJfaGb5.jpg');
});

test('without a remembered summary there is no header until details arrive, and then the details are the header', () => {
  const {state, seen, mount} = setup();
  mount('movie:603');
  assert.equal(seen[0].header, null);
  state.query = query({data: MOVIE});
  mount('movie:603');
  assert.equal(seen.at(-1).status, 'ready');
  assert.equal(seen.at(-1).header, MOVIE);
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
  mount('movie:3');
  assert.equal(seen.at(-1).status, 'offline');
});

test('server-rendered details seed the title query, which carries no region, whatever region availability they hold', () => {
  const {state, seen, mount} = setup();
  mount('movie:603', {...MOVIE, availability: {...MOVIE.availability, region: ''}});
  assert.deepEqual(state.options.queryKey, ['title', 'movie:603']);
  assert.equal(state.options.initialData.key, 'movie:603');
  assert.equal(state.options.initialData.availability.region, '');
  assert.equal(seen.at(-1).status, 'ready');
  assert.equal(seen.at(-1).details.key, 'movie:603');
  assert.equal(Object.hasOwn(seen.at(-1), 'availabilityStatus'), false);
  mount('movie:604', MOVIE);
  assert.equal(state.options.initialData, undefined);
});
