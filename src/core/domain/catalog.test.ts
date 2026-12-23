import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  CATALOG_GENRES,
  CATALOG_ORDERS,
  CATALOG_PAGE_SIZE,
  CATALOG_PAGES_PER_BATCH,
  CATALOG_QUALITIES,
  CATALOG_SORTS,
  catalogBatchPages,
  DEFAULT_CATALOG_QUERY,
  genreForName,
  genreRailId,
  genreRailQuery,
  mergeCatalogBatch,
} from './catalog';
import type {CatalogPage} from './catalog';

const V1_GENRE_OPTIONS = [
  {value: '', label: 'All'},
  {value: 'action', label: 'Action'},
  {value: 'adventure', label: 'Adventure'},
  {value: 'animation', label: 'Animation'},
  {value: 'comedy', label: 'Comedy'},
  {value: 'crime', label: 'Crime'},
  {value: 'documentary', label: 'Documentary'},
  {value: 'drama', label: 'Drama'},
  {value: 'fantasy', label: 'Fantasy'},
  {value: 'horror', label: 'Horror'},
  {value: 'mystery', label: 'Mystery'},
  {value: 'romance', label: 'Romance'},
  {value: 'sci-fi', label: 'Sci-Fi'},
  {value: 'thriller', label: 'Thriller'},
  {value: 'war', label: 'War'},
  {value: 'western', label: 'Western'},
];

test('the genres are the 15 lowercase slugs and labels of v1 GENRE_OPTIONS, without All', () => {
  const v1 = V1_GENRE_OPTIONS.filter((option) => option.value !== '').map((option) => ({slug: option.value, name: option.label}));
  assert.deepEqual(CATALOG_GENRES, v1);
  assert.equal(CATALOG_GENRES.length, 15);
  for (const genre of CATALOG_GENRES) assert.match(genre.slug, /^[a-z-]+$/);
});

test('the quality, sort and order values are v1 Quality, SortBy and OrderBy in v1 order', () => {
  assert.deepEqual(CATALOG_QUALITIES, ['480p', '720p', '1080p', '1080p.x265', '2160p', '3D']);
  assert.deepEqual(CATALOG_SORTS, ['date_added', 'title', 'year', 'rating', 'download_count', 'like_count', 'seeds', 'peers']);
  assert.deepEqual(CATALOG_ORDERS, ['desc', 'asc']);
  assert.deepEqual(DEFAULT_CATALOG_QUERY, {genre: null, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc', page: 1});
});

test('catalog genre names map to slugs the way v1 linked them, and other names stay unlinked', () => {
  assert.equal(genreForName('Action'), 'action');
  assert.equal(genreForName(' Sci-Fi '), 'sci-fi');
  assert.equal(genreForName('WESTERN'), 'western');
  for (const name of ['Music', 'Biography', 'Film-Noir', '', 'All']) assert.equal(genreForName(name), null, name);
});

test('a genre rail is the v1 genre shelf query: that genre by downloads, descending, from page 1', () => {
  assert.equal(genreRailId('sci-fi'), 'genre-sci-fi');
  assert.deepEqual(genreRailQuery('horror'), {genre: 'horror', quality: null, minimumRating: 0, sort: 'download_count', order: 'desc', page: 1});
});

function catalogPage(page: number, ids: readonly number[], hasMore: boolean, totalResults = 240): CatalogPage<{key: string; id: number}> {
  return {page, totalPages: Math.ceil(totalResults / CATALOG_PAGE_SIZE), totalResults, hasMore, results: ids.map((id) => ({key: `movie:${id}`, id}))};
}

test('browse and search load v1 batches: two pages of 50, starting on the first page of the batch', () => {
  assert.equal(CATALOG_PAGE_SIZE, 50);
  assert.equal(CATALOG_PAGES_PER_BATCH, 2);
  assert.deepEqual(catalogBatchPages(1), [1, 2]);
  assert.deepEqual(catalogBatchPages(3), [3, 4]);
});

test('a batch keeps the first page totals, ends on its last page and drops titles the batch already holds', () => {
  const merged = mergeCatalogBatch([catalogPage(1, [10, 11, 12], true), catalogPage(2, [12, 13], true)]);
  assert.deepEqual(merged.results.map((item) => item.id), [10, 11, 12, 13]);
  assert.equal(merged.page, 2);
  assert.equal(merged.totalResults, 240);
  assert.equal(merged.totalPages, 5);
  assert.equal(merged.hasMore, true);
  assert.equal(mergeCatalogBatch([catalogPage(3, [20], true), catalogPage(4, [21], false)]).hasMore, false);
  assert.equal(mergeCatalogBatch([catalogPage(1, [10], true), catalogPage(2, [], true)]).hasMore, false);
  assert.deepEqual(mergeCatalogBatch([catalogPage(1, [], false, 0), catalogPage(2, [], false, 0)]), {page: 2, totalPages: 0, totalResults: 0, hasMore: false, results: []});
});
