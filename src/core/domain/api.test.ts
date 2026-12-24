import assert from 'node:assert/strict';
import {test} from 'node:test';
import {canonicalImdbIds, canonicalTitleIds, MAX_FACTS_IDS, MAX_FIND_IDS} from './api';

test('a set of IMDb ids has one canonical order, so equal sets share one batch URL', () => {
  assert.deepEqual(canonicalImdbIds(['tt0944947', 'tt0133093', 'tt0944947']), ['tt0133093', 'tt0944947']);
  assert.deepEqual(canonicalImdbIds(['tt10838180', 'tt0133093', 'tt9100001']), ['tt0133093', 'tt10838180', 'tt9100001']);
  assert.deepEqual(canonicalImdbIds([]), []);
  const ids = ['tt0944947', 'tt0133093'];
  canonicalImdbIds(ids);
  assert.deepEqual(ids, ['tt0944947', 'tt0133093']);
  assert.equal(MAX_FIND_IDS, 40);
});

test('a set of movie ids has one canonical numeric order, so equal sets share one facts URL', () => {
  assert.deepEqual(canonicalTitleIds([38698, 23, 100001, 23, 9]), [9, 23, 38698, 100001]);
  assert.deepEqual(canonicalTitleIds([]), []);
  const ids = [38698, 23];
  canonicalTitleIds(ids);
  assert.deepEqual(ids, [38698, 23]);
  assert.equal(MAX_FACTS_IDS, 20);
});
