import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {MovieDetails, TitleDetails, TitleSummary, TvDetails} from '@/core/domain/title';
import {featuredMetaParts} from './featuredMeta';

function summary(type: 'movie' | 'tv', id: number, year: number | null): TitleSummary {
  return {
    key: `${type}:${id}`,
    type,
    id,
    slug: 'slug',
    title: 'Title',
    originalTitle: 'Title',
    year,
    releaseDate: null,
    overview: '',
    posterPath: null,
    backdropPath: null,
    rating: 8.2,
    voteCount: 1000,
    genreIds: [],
    originalLanguage: 'en',
  };
}

function movieDetails(base: TitleSummary, runtimeMinutes: number | null, certification: string | null): MovieDetails {
  return {...base, type: 'movie', runtimeMinutes, certification} as MovieDetails;
}

function tvDetails(base: TitleSummary, patch: Pick<TvDetails, 'inProduction' | 'status' | 'lastAirDate'>): TvDetails {
  return {...base, type: 'tv', ...patch} as TvDetails;
}

test('a movie shows year, runtime and certification once details arrive', () => {
  const dune = summary('movie', 693134, 2024);
  assert.deepEqual(featuredMetaParts(dune, null), ['2024']);
  assert.deepEqual(featuredMetaParts(dune, movieDetails(dune, 166, 'PG-13')), ['2024', '2h 46m', 'PG-13']);
  assert.deepEqual(featuredMetaParts(dune, movieDetails(dune, null, null)), ['2024']);
  const other: TitleDetails = movieDetails(summary('movie', 1, 1999), 136, 'R');
  assert.deepEqual(featuredMetaParts(dune, other), ['2024']);
  assert.deepEqual(featuredMetaParts(summary('movie', 2, null), null), []);
});

test('a TV show shows an open year range while it runs, then its span', () => {
  const show = summary('tv', 1399, 2019);
  assert.deepEqual(featuredMetaParts(show, null), ['2019', 'TV']);
  assert.deepEqual(featuredMetaParts(show, tvDetails(show, {inProduction: true, status: 'Returning Series', lastAirDate: '2025-05-01'})), ['2019–', 'TV']);
  assert.deepEqual(featuredMetaParts(show, tvDetails(show, {inProduction: false, status: 'Returning Series', lastAirDate: '2025-05-01'})), ['2019–', 'TV']);
  assert.deepEqual(featuredMetaParts(show, tvDetails(show, {inProduction: false, status: 'Ended', lastAirDate: '2023-04-10'})), ['2019–2023', 'TV']);
  assert.deepEqual(featuredMetaParts(show, tvDetails(show, {inProduction: false, status: 'Ended', lastAirDate: '2019-06-01'})), ['2019', 'TV']);
  assert.deepEqual(featuredMetaParts(summary('tv', 7, null), null), ['TV']);
});
