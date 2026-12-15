import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {EntryKey} from '@/core/domain/keys';
import type {KeyedRecentEntry} from '@/core/domain/sync/recent';
import {filterRecent, groupRecent, recentGroupLabel} from './recentView';

const NOW = new Date(2026, 10, 26, 12, 0).getTime();

function at(year: number, month: number, day: number, hour = 9): number {
  return new Date(year, month, day, hour).getTime();
}

function entry(key: string, viewedAt: number, title = key): KeyedRecentEntry {
  return {key: key as EntryKey, viewedAt, snapshot: {title, year: 2020, posterPath: null, slug: ''}};
}

test('today and yesterday get words, older days a short weekday date', () => {
  assert.equal(recentGroupLabel(at(2026, 10, 26, 0), NOW), 'Today');
  assert.equal(recentGroupLabel(at(2026, 10, 26, 23), NOW), 'Today');
  assert.equal(recentGroupLabel(at(2026, 10, 25, 23), NOW), 'Yesterday');
  assert.equal(recentGroupLabel(at(2026, 10, 24), NOW), 'Tue 24 Nov');
  assert.equal(recentGroupLabel(at(2026, 0, 3), NOW), 'Sat 3 Jan');
});

test('a day from another year carries its year', () => {
  assert.equal(recentGroupLabel(at(2025, 11, 31), NOW), 'Wed 31 Dec 2025');
});

test('a clock skewed into the future still files the entry under Today', () => {
  assert.equal(recentGroupLabel(NOW + 3 * 60 * 60 * 1000, NOW), 'Today');
});

test('grouping keeps the newest-first order and starts a new group per day', () => {
  const groups = groupRecent([
    entry('movie:1', at(2026, 10, 26, 11)),
    entry('movie:2', at(2026, 10, 26, 8)),
    entry('tv:3', at(2026, 10, 25, 20)),
    entry('movie:4', at(2026, 10, 20)),
  ], NOW);
  assert.deepEqual(groups.map((group) => [group.label, group.entries.map((item) => item.key)]), [
    ['Today', ['movie:1', 'movie:2']],
    ['Yesterday', ['tv:3']],
    ['Fri 20 Nov', ['movie:4']],
  ]);
});

test('the library search filters by title ignoring case and accents', () => {
  const entries = [entry('movie:1', 3, 'Amélie'), entry('movie:2', 2, 'Heat'), entry('tv:3', 1, 'Dark')];
  assert.deepEqual(filterRecent(entries, '  AMELIE ').map((item) => item.key), ['movie:1']);
  assert.deepEqual(filterRecent(entries, '').map((item) => item.key), ['movie:1', 'movie:2', 'tv:3']);
  assert.deepEqual(filterRecent(entries, 'zzz'), []);
});
