import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_TITLE_ID, isEntryKey, parseTitleKey, titleKey, titleKeyId, titleKeyType} from './keys';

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

test('entry keys are title keys only, so v1 ids and IMDb codes are rejected', () => {
  for (const value of ['movie:603', 'tv:944947', `movie:${MAX_TITLE_ID}`]) assert.equal(isEntryKey(value), true, value);
  for (const value of ['v1:8462', 'imdb:tt0133093', 'imdb:tt12345678', 'v1:0', 'yts:8462', 'person:603', `tv:${MAX_TITLE_ID + 1}`]) {
    assert.equal(isEntryKey(value), false, value);
  }
});

test('a title key names its media type without a fallback, since every key is movie or tv', () => {
  for (const key of ['movie:603', 'movie:38698', `movie:${MAX_TITLE_ID}`] as const) assert.equal(titleKeyType(key), 'movie', key);
  for (const key of ['tv:1399', 'tv:944947', `tv:${MAX_TITLE_ID}`] as const) assert.equal(titleKeyType(key), 'tv', key);
  for (const key of ['movie:603', 'tv:944947'] as const) assert.equal(titleKeyType(key), parseTitleKey(key)?.type, key);
});

test('a title key names its id without a fallback, so a page never reports id 0', () => {
  assert.equal(titleKeyId('movie:38698'), 38698);
  assert.equal(titleKeyId('tv:944947'), 944947);
  assert.equal(titleKeyId(`movie:${MAX_TITLE_ID}`), MAX_TITLE_ID);
  for (const key of ['movie:1', 'movie:603', 'tv:1399', `tv:${MAX_TITLE_ID}`] as const) {
    assert.equal(titleKeyId(key), parseTitleKey(key)?.id, key);
    assert.equal(titleKey(titleKeyType(key), titleKeyId(key)), key);
  }
});
