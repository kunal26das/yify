import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {CatalogFilters} from '@/core/domain/catalog';
import {DEFAULT_CATALOG_FILTERS} from '@/core/domain/catalog';
import {canonicalFilters, queryKeys} from './keys';

const FILTERS: CatalogFilters = {genre: 'action', quality: '2160p', minimumRating: 7, sort: 'like_count', order: 'asc'};

test('catalog keys drop default filters, so equal filters share one key', () => {
  assert.deepEqual(canonicalFilters(DEFAULT_CATALOG_FILTERS), {});
  assert.deepEqual(canonicalFilters({...DEFAULT_CATALOG_FILTERS, sort: 'date_added', order: 'desc', minimumRating: 0}), {});
  assert.deepEqual(canonicalFilters(FILTERS), {genre: 'action', quality: '2160p', rating: 7, sort: 'like_count', order: 'asc'});
  assert.deepEqual(canonicalFilters({...DEFAULT_CATALOG_FILTERS, genre: 'sci-fi'}), {genre: 'sci-fi'});
});

test('query keys are versioned and normalise search text', () => {
  assert.deepEqual(queryKeys.home(), ['v2', 'home']);
  assert.deepEqual(queryKeys.search('  The   MATRIX ', DEFAULT_CATALOG_FILTERS), ['v2', 'search', 'the matrix', {}]);
  assert.deepEqual(queryKeys.search('dune', FILTERS), ['v2', 'search', 'dune', canonicalFilters(FILTERS)]);
  assert.deepEqual(queryKeys.discover(DEFAULT_CATALOG_FILTERS), ['v2', 'discover', {}]);
  assert.deepEqual(queryKeys.discoverPage({...DEFAULT_CATALOG_FILTERS, genre: 'horror', sort: 'download_count'}, 2), ['v2', 'discover-page', {genre: 'horror', sort: 'download_count'}, 2]);
  assert.deepEqual(queryKeys.title('movie:38698'), ['v2', 'title', 'movie:38698']);
  assert.deepEqual(queryKeys.facts('movie:38698'), ['v2', 'facts', 'movie:38698']);
  assert.deepEqual(queryKeys.releases('movie:38698'), ['v2', 'releases', 'movie:38698']);
  assert.deepEqual(queryKeys.season('tv:944947', 1), ['v2', 'season', 'tv:944947', 1]);
  assert.deepEqual(queryKeys.shows(), ['v2', 'shows']);
  assert.deepEqual(queryKeys.availability('IN', 'tv:944947'), ['v2', 'availability', 'IN', 'tv:944947']);
  assert.deepEqual(queryKeys.find('tt0944947'), ['v2', 'find', 'tt0944947']);
  assert.deepEqual([queryKeys.regions(), queryKeys.providers('US'), queryKeys.geo()], [['v2', 'regions'], ['v2', 'providers', 'US'], ['v2', 'geo']]);
});
