import assert from 'node:assert/strict';
import {test} from 'node:test';
import {canonicalImdbIds, MAX_FIND_IDS} from './api';

test('a set of IMDb ids has one canonical order, so equal sets share one batch URL', () => {
  assert.deepEqual(canonicalImdbIds(['tt0944947', 'tt0133093', 'tt0944947']), ['tt0133093', 'tt0944947']);
  assert.deepEqual(canonicalImdbIds(['tt10838180', 'tt0133093', 'tt9100001']), ['tt0133093', 'tt10838180', 'tt9100001']);
  assert.deepEqual(canonicalImdbIds([]), []);
  const ids = ['tt0944947', 'tt0133093'];
  canonicalImdbIds(ids);
  assert.deepEqual(ids, ['tt0944947', 'tt0133093']);
  assert.equal(MAX_FIND_IDS, 40);
});
