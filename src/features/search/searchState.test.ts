import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DEFAULT_CATALOG_FILTERS} from '@/core/domain/catalog';
import type {SearchUrlState} from '@/core/domain/search';
import {DEFAULT_SEARCH_URL_STATE} from '@/core/domain/search';
import {
  activeFilterCount,
  effectiveFilters,
  genreLabel,
  hasFilters,
  hasQuery,
  orderLabel,
  ORDER_OPTIONS,
  QUALITY_OPTIONS,
  qualityLabel,
  RATING_OPTIONS,
  ratingLabel,
  searchMode,
  seededState,
  sortLabel,
  SORT_OPTIONS,
  withGenre,
  withoutFilters,
  withOrder,
  withQuality,
  withQuery,
  withRating,
  withSort,
} from './searchState';

function state(partial: Partial<SearchUrlState> = {}): SearchUrlState {
  return {...DEFAULT_SEARCH_URL_STATE, ...partial};
}

test('a query searches and everything else browses the catalog', () => {
  assert.equal(searchMode(state()), 'browse');
  assert.equal(searchMode(state({q: '   '})), 'browse');
  assert.equal(searchMode(state({genre: 'action', sort: 'rating'})), 'browse');
  assert.equal(searchMode(state({q: 'd'})), 'search');
  assert.equal(searchMode(state({q: 'tt10838180', quality: '2160p'})), 'search');
  assert.equal(hasQuery(state({q: ' dune '})), true);
});

test('every set filter counts once, sort and order included', () => {
  assert.equal(activeFilterCount(state()), 0);
  assert.equal(activeFilterCount(state({genre: 'drama'})), 1);
  assert.equal(activeFilterCount(state({genre: 'drama', quality: '720p', rating: 6, sort: 'year', order: 'asc'})), 5);
  assert.equal(hasFilters(state({q: 'dune'})), false);
  assert.equal(hasFilters(state({order: 'asc'})), true);
});

test('URL filters become the catalog filters, with v1 defaults for anything unset', () => {
  assert.deepEqual(effectiveFilters(state()), DEFAULT_CATALOG_FILTERS);
  assert.deepEqual(effectiveFilters(state({genre: 'action', quality: '2160p', rating: 7, sort: 'like_count', order: 'asc'})), {
    genre: 'action', quality: '2160p', minimumRating: 7, sort: 'like_count', order: 'asc',
  });
  assert.deepEqual(effectiveFilters(state({rating: 3})), {...DEFAULT_CATALOG_FILTERS, minimumRating: 3});
});

test('filter updates keep the query and clearing keeps only the query', () => {
  const base = state({q: 'dune', genre: 'sci-fi'});
  assert.deepEqual(withQuery(base, 'heat'), {...base, q: 'heat'});
  assert.deepEqual(withGenre(base, null), {...base, genre: null});
  assert.deepEqual(withQuality(base, '1080p.x265'), {...base, quality: '1080p.x265'});
  assert.deepEqual(withRating(base, 8), {...base, rating: 8});
  assert.deepEqual(withRating(base, 0), {...base, rating: null});
  assert.deepEqual(withSort(base, 'peers'), {...base, sort: 'peers'});
  assert.deepEqual(withOrder(base, 'asc'), {...base, order: 'asc'});
  assert.deepEqual(withoutFilters(state({q: 'dune', genre: 'war', quality: '3D', rating: 2, sort: 'title', order: 'asc'})), state({q: 'dune'}));
});

test('saved browse defaults seed an unfiltered visit and never override filters in the URL', () => {
  const defaults = {genre: 'horror' as const, quality: '1080p' as const, minimumRating: 5, sort: 'seeds' as const, order: 'desc' as const};
  assert.deepEqual(seededState(state({q: 'night'}), defaults), {q: 'night', genre: 'horror', quality: '1080p', rating: 5, sort: 'seeds', order: null});
  assert.deepEqual(seededState(state({genre: 'comedy'}), defaults), state({genre: 'comedy'}));
  assert.deepEqual(seededState(state(), DEFAULT_CATALOG_FILTERS), state());
  assert.deepEqual(seededState(state(), {...DEFAULT_CATALOG_FILTERS, order: 'asc'}), state({order: 'asc'}));
});

test('the filter sheets offer v1 choices with v1 labels', () => {
  assert.deepEqual(QUALITY_OPTIONS.map((option) => option.label), ['480p', '720p', '1080p', '1080p x265', '2160p', '3D']);
  assert.deepEqual(SORT_OPTIONS.map((option) => option.label), ['Date added', 'Title', 'Year', 'Rating', 'Downloads', 'Likes', 'Seeds', 'Peers']);
  assert.deepEqual(ORDER_OPTIONS.map((option) => option.label), ['Descending', 'Ascending']);
  assert.deepEqual(RATING_OPTIONS, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(genreLabel('sci-fi'), 'Sci-Fi');
  assert.equal(genreLabel(null), null);
  assert.equal(qualityLabel('1080p.x265'), '1080p x265');
  assert.equal(qualityLabel(null), null);
  assert.equal(ratingLabel(7), '7+');
  assert.equal(ratingLabel(null), null);
  assert.equal(sortLabel('download_count'), 'Downloads');
  assert.equal(orderLabel('asc'), 'Ascending');
});
