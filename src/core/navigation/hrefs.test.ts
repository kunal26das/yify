import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SITE_ORIGIN} from '@/core/config/app';
import type {TitleKey} from '@/core/domain/keys';
import {DEFAULT_SEARCH_URL_STATE, searchPath} from '@/core/domain/search';
import type {TitleSummary} from '@/core/domain/title';
import type {MediaCardItem} from './hrefs';
import {listHref, mediaHref, mediaTarget, searchHref, seasonHref, shareUrl, titleHref} from './hrefs';

const resurrections: TitleSummary = {
  key: 'movie:38698',
  type: 'movie',
  id: 38698,
  slug: 'the-matrix-resurrections',
  title: 'The Matrix Resurrections',
  originalTitle: 'The Matrix Resurrections',
  year: 2021,
  releaseDate: null,
  overview: '',
  posterPath: 'https://images.filmhost.net/assets/images/movies/the_matrix_resurrections_2021/medium-cover.jpg',
  backdropPath: null,
  rating: 5.7,
  voteCount: null,
  genres: [{name: 'Action', slug: 'action'}],
  originalLanguage: 'en',
};

test('movie links use the catalog id with the slug, and show links use the IMDb number alone', () => {
  assert.equal(titleHref('movie:38698', 'the-matrix-resurrections'), '/title/movie/38698-the-matrix-resurrections');
  assert.equal(titleHref('movie:38698', ''), '/title/movie/38698');
  assert.equal(titleHref('tv:944947', 'game-of-thrones'), '/title/tv/944947');
  assert.equal(titleHref('tv:69658', ''), '/title/tv/69658');
  assert.equal(titleHref('movie:603', 'The Matrix: Reloaded?/x'), '/title/movie/603-the-matrix-reloaded-x');
  for (const key of ['movie:0', 'person:1', 'movie:abc', 'show:1']) assert.throws(() => titleHref(key as TitleKey, 'x'), RangeError, key);
});

test('season links hang off the show link, with season 0 for other releases', () => {
  assert.equal(seasonHref('tv:944947', 1), '/title/tv/944947/season/1');
  assert.equal(seasonHref('tv:944947', 0), '/title/tv/944947/season/0');
  assert.throws(() => seasonHref('movie:38698', 1), RangeError);
  for (const season of [-1, 1.5, 1000, Number.NaN]) assert.throws(() => seasonHref('tv:944947', season), RangeError, String(season));
});

test('list links', () => {
  assert.equal(listHref('l_m3x9_abc123'), '/list/l_m3x9_abc123');
  assert.equal(listHref('c_1700000000000'), '/list/c_1700000000000');
  for (const id of ['', 'a/b', '../x', 'a b', 'x'.repeat(101)]) assert.throws(() => listHref(id), RangeError, id);
});

test('search links come from the domain serializer with v1 filter names', () => {
  assert.equal(searchHref({}), '/search');
  assert.equal(searchHref({q: 'dune'}), '/search?q=dune');
  assert.equal(searchHref({genre: 'action', quality: '2160p', rating: 7, sort: 'like_count', order: 'asc'}), '/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc');
  assert.equal(searchHref({genre: 'sci-fi'}), searchPath({...DEFAULT_SEARCH_URL_STATE, genre: 'sci-fi'}));
  assert.equal(searchHref({q: 'dune\u0000', rating: 12}), '/search?q=dune');
  assert.equal(searchHref(DEFAULT_SEARCH_URL_STATE), '/search');
});

test('share links put an app path on the public origin', () => {
  assert.equal(SITE_ORIGIN, 'https://yify.expo.app');
  assert.equal(shareUrl('/title/movie/38698-the-matrix-resurrections'), 'https://yify.expo.app/title/movie/38698-the-matrix-resurrections');
  assert.equal(shareUrl('/search?q=dune'), 'https://yify.expo.app/search?q=dune');
  for (const href of ['https://example.com/x', '//example.com/x', 'title/movie/603', '']) assert.throws(() => shareUrl(href), RangeError, href);
});

test('catalog cards and resolved library entries open their title page', () => {
  const card: MediaCardItem = {kind: 'title', title: resurrections};
  assert.deepEqual(mediaTarget(card), {kind: 'title', key: 'movie:38698', type: 'movie', id: 38698, slug: 'the-matrix-resurrections', title: 'The Matrix Resurrections', posterPath: resurrections.posterPath});
  assert.equal(mediaHref(card), '/title/movie/38698-the-matrix-resurrections');
  const entry: MediaCardItem = {kind: 'entry', key: 'tv:944947', snapshot: {title: 'Game of Thrones', year: 2011, posterPath: null, slug: 'game-of-thrones'}};
  assert.deepEqual(mediaTarget(entry), {kind: 'title', key: 'tv:944947', type: 'tv', id: 944947, slug: 'game-of-thrones', title: 'Game of Thrones', posterPath: null});
  assert.equal(mediaHref(entry), '/title/tv/944947');
});

test('unmatched v1 entries open a search for their stored title', () => {
  for (const key of ['v1:8462', 'imdb:tt0133093'] as const) {
    const item: MediaCardItem = {kind: 'entry', key, snapshot: {title: 'Old & Gold', year: null, posterPath: null, slug: ''}};
    assert.deepEqual(mediaTarget(item), {kind: 'legacy', title: 'Old & Gold'});
    assert.equal(mediaHref(item), '/search?q=Old%20%26%20Gold');
  }
});
