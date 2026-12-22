import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_TITLE_ID, isEntryKey, isLegacyKey, parseTitleKey, titleKey} from './keys';

test('title keys round-trip YTS movie ids and IMDb show numbers and reject ids out of range', () => {
  assert.equal(titleKey('movie', 38698), 'movie:38698');
  assert.deepEqual(parseTitleKey('tv:944947'), {type: 'tv', id: 944947, key: 'tv:944947'});
  assert.deepEqual(parseTitleKey(`movie:${MAX_TITLE_ID}`), {type: 'movie', id: MAX_TITLE_ID, key: `movie:${MAX_TITLE_ID}`});
  for (const value of ['movie:0', 'movie:01', 'tv:0944947', `movie:${MAX_TITLE_ID + 1}`, 'person:1', 'movie:1.5', 'movie:', 'MOVIE:1', ' movie:1']) {
    assert.equal(parseTitleKey(value), null, value);
  }
  for (const id of [0, -1, 1.5, MAX_TITLE_ID + 1, Number.NaN]) {
    assert.throws(() => titleKey('movie', id), {name: 'RangeError', message: `Invalid title id: ${id}`});
  }
});

test('legacy keys cover v1 ids and IMDb codes, and entry keys accept both kinds', () => {
  for (const value of ['v1:8462', 'imdb:tt0133093', 'imdb:tt12345678']) {
    assert.equal(isLegacyKey(value), true, value);
    assert.equal(isEntryKey(value), true, value);
  }
  for (const value of ['v1:0', 'imdb:tt123', 'imdb:0133093', 'yts:8462', 'movie:603']) assert.equal(isLegacyKey(value), false, value);
  assert.equal(isEntryKey('movie:603'), true);
  assert.equal(isEntryKey('person:603'), false);
});
