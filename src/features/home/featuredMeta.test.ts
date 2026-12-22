import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {MovieSummary, MovieTitle} from '@/core/domain/catalog';
import {featuredMetaParts} from './featuredMeta';

function summary(id: number, year: number | null): MovieSummary {
  return {
    key: `movie:${id}`,
    type: 'movie',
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
    voteCount: null,
    genres: [],
    originalLanguage: 'en',
  };
}

function details(base: MovieSummary, runtimeMinutes: number | null, certification: string | null): MovieTitle {
  return {
    ...base, posterLargePath: null, runtimeMinutes, certification, imdbId: null, downloadCount: null, trailer: null,
    screenshots: [], cast: [], recommendations: [],
  };
}

test('a movie shows year, runtime and certification once its details arrive', () => {
  const resurrections = summary(38698, 2021);
  assert.deepEqual(featuredMetaParts(resurrections, null), ['2021']);
  assert.deepEqual(featuredMetaParts(resurrections, details(resurrections, 148, 'R')), ['2021', '2h 28m', 'R']);
  assert.deepEqual(featuredMetaParts(resurrections, details(resurrections, null, null)), ['2021']);
  assert.deepEqual(featuredMetaParts(resurrections, details(resurrections, 0, '')), ['2021']);
  assert.deepEqual(featuredMetaParts(resurrections, details(summary(1, 1999), 136, 'R')), ['2021']);
  assert.deepEqual(featuredMetaParts(summary(2, null), null), []);
});
