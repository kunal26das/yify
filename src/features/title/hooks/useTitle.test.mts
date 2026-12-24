import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {MovieTitle, MovieTitleResponse, ShowDetails, ShowResponse} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import type {DetailsView} from '@/features/title/hooks/useTitle';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import {React, createKit, render, spy} from '../../../core/ui/testing/kit.mts';
import searchResponses from '../../../server/fixtures/v2/search.json' with {type: 'json'};
import movieResponse from '../../../server/fixtures/v2/title.movie.38698.json' with {type: 'json'};
import showResponse from '../../../server/fixtures/v2/title.tv.910001.json' with {type: 'json'};

type Details = MovieTitle | ShowDetails;

interface QueryState {
  data: Details | undefined;
  isPlaceholderData: boolean;
  isError: boolean;
  isPaused: boolean;
  error: unknown;
  isRefetchError: boolean;
  refetch: Spy;
}

interface QueryOptions {
  queryKey: unknown[];
  initialData?: unknown;
  placeholderData: (previous: Details | undefined) => Details | undefined;
}

const SEARCH = searchResponses['page=1&limit=50&query_term=matrix&sort_by=date_added&order_by=desc'];
const MOVIE = (movieResponse as MovieTitleResponse).title;
const SHOW = (showResponse as ShowResponse).show;

function query(overrides: Partial<QueryState> = {}): QueryState {
  return {data: undefined, isPlaceholderData: false, isError: false, isPaused: false, error: null, isRefetchError: false, refetch: spy(), ...overrides};
}

function setup() {
  const kit = createKit();
  const cache = kit.load<typeof import('@/core/api/summaryCache')>('src/core/api/summaryCache.ts');
  const errors = kit.load<typeof import('@/core/api/errors')>('src/core/api/errors.ts');
  const decode = kit.load<typeof import('@/core/api/decode')>('src/core/api/decode.ts', {'./summaryCache': cache, './errors': errors});
  const state: {query: QueryState; options: QueryOptions | null} = {query: query(), options: null};
  const {useMovie, useShow} = kit.load<typeof import('@/features/title/hooks/useTitle')>('src/features/title/hooks/useTitle.ts', {
    '@tanstack/react-query': {
      useQuery: (options: QueryOptions) => {
        state.options = options;
        return state.query;
      },
    },
    '@/core/api/errors': errors,
    '@/core/api/summaryCache': cache,
    '../public/titleQuery': {
      movieQueryOptions: (key: TitleKey) => ({queryKey: ['v2', 'title', key]}),
      showQueryOptions: (key: TitleKey) => ({queryKey: ['v2', 'title', key]}),
    },
  });
  const seen: DetailsView<Details>[] = [];
  function MovieProbe({titleKey}: {titleKey: TitleKey}) {
    seen.push(useMovie(titleKey));
    return null;
  }
  function ShowProbe({titleKey}: {titleKey: TitleKey}) {
    seen.push(useShow(titleKey));
    return null;
  }
  const mount = (titleKey: TitleKey) => render(React.createElement(titleKey.startsWith('tv:') ? ShowProbe : MovieProbe, {titleKey}));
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
  assert.equal(first.summary?.posterPath, listed!.posterPath);
});

test('without a remembered summary there is nothing to show until details arrive, and then the movie is ready', () => {
  const {state, seen, mount} = setup();
  mount('movie:38698');
  assert.equal(seen[0].summary, null);
  assert.equal(seen[0].details, null);
  state.query = query({data: MOVIE});
  mount('movie:38698');
  assert.equal(seen.at(-1)!.status, 'ready');
  assert.equal(seen.at(-1)!.details, MOVIE);
});

test('a 404 is not found, other failures are errors, and a paused query is offline', () => {
  const {errors, state, seen, mount} = setup();
  state.query = query({isError: true, error: new errors.ApiError(404, 'not_found', null)});
  mount('movie:1');
  assert.equal(seen.at(-1)!.status, 'not_found');
  state.query = query({isError: true, error: new errors.ApiError(502, 'upstream_unavailable', null)});
  mount('movie:2');
  assert.equal(seen.at(-1)!.status, 'error');
  state.query = query({isPaused: true});
  mount('tv:3');
  assert.equal(seen.at(-1)!.status, 'offline');
});

test('a movie loads from its own query without seed data, and keeps placeholder data only for the same id', () => {
  const {state, seen, mount} = setup();
  mount('movie:38698');
  assert.deepEqual(state.options!.queryKey, ['v2', 'title', 'movie:38698']);
  assert.equal(state.options!.initialData, undefined);
  assert.equal(seen.at(-1)!.status, 'loading');
  assert.equal(seen.at(-1)!.details, null);
  assert.equal(state.options!.placeholderData(MOVIE), MOVIE);
  assert.equal(state.options!.placeholderData({...MOVIE, key: 'movie:38699'}), undefined);
  assert.equal(state.options!.placeholderData(undefined), undefined);
});

test('a show loads from its own query without seed data, and a failed refresh keeps the show with retry', () => {
  const {state, seen, mount} = setup();
  state.query = query({data: SHOW, isRefetchError: true});
  mount('tv:910001');
  assert.deepEqual(state.options!.queryKey, ['v2', 'title', 'tv:910001']);
  assert.equal(state.options!.initialData, undefined);
  assert.equal(seen.at(-1)!.status, 'ready');
  assert.equal(seen.at(-1)!.details!.title, 'Lantern Street');
  assert.equal(seen.at(-1)!.refreshFailed, true);
  seen.at(-1)!.retry();
  assert.equal(state.query.refetch.calls.length, 1);
  assert.equal(state.options!.placeholderData({...SHOW, key: 'tv:9100001'}), undefined);
  assert.equal(state.options!.placeholderData(SHOW), SHOW);
});
