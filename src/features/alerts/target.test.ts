import assert from 'node:assert/strict';
import {test} from 'node:test';
import {alertHref, alertTargetHref, movieNotificationTarget} from './target';

test('daily picks and single-title alerts resolve to their movie', () => {
  assert.deepEqual(movieNotificationTarget({movieId: 42, kind: 'daily-pick'}), {movieId: 42, kind: 'daily-pick'});
  assert.deepEqual(movieNotificationTarget({movieId: 7}), {movieId: 7, kind: 'new-release'});
});

test('digest alerts keep a catalog destination and availability alerts keep their kind', () => {
  assert.deepEqual(movieNotificationTarget({count: 5}), {count: 5, kind: 'new-release'});
  assert.deepEqual(movieNotificationTarget({movieId: 42, kind: 'availability'}), {movieId: 42, kind: 'availability'});
  assert.deepEqual(movieNotificationTarget({count: 2, kind: 'availability'}), {count: 2, kind: 'availability'});
});

test('invalid notification payloads cannot create malformed routes', () => {
  for (const data of [null, undefined, '', [], {}, {movieId: -1}, {movieId: 0}, {movieId: Number.NaN},
    {movieId: Number.POSITIVE_INFINITY}, {movieId: 1.2}, {movieId: '42'}, {movieId: '../../preferences'},
    {movieId: 2_147_483_648}, {count: 0}, {count: '1'}, {kind: 'daily-pick', count: 3}]) {
    assert.equal(movieNotificationTarget(data), null, JSON.stringify(data));
    assert.equal(alertHref(data), null);
  }
});

test('a tap opens the v2 movie page, the search tab for a digest and the library for availability', () => {
  assert.equal(alertHref({movieId: 80691, kind: 'daily-pick', dateKey: '2026-12-23'}), '/title/movie/80691');
  assert.equal(alertHref({movieId: 7}), '/title/movie/7');
  assert.equal(alertHref({count: 4}), '/search');
  assert.equal(alertTargetHref({count: 2, kind: 'availability'}), '/library');
});
