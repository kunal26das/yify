import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {DiaryEntry, HalfStars} from '@/core/domain/library';
import {filterDiary, firstLine, groupDiary, monthHeader, ratingAnnouncement, ratingLabel, starValue, watchedLabel} from './diaryView';

function entry(id: string, watchedOn: string | null, title = id): DiaryEntry {
  return {
    id,
    key: 'movie:1',
    snapshot: {title, year: 2020, posterPath: null, slug: ''},
    watchedOn,
    rating: null,
    note: '',
    rewatch: false,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: 0,
  };
}

test('diary rows read "Watched 12 Nov" and undated marks say so', () => {
  assert.equal(watchedLabel('2026-11-12'), 'Watched 12 Nov');
  assert.equal(watchedLabel('2026-01-03'), 'Watched 3 Jan');
  assert.equal(watchedLabel(null), 'Watched, date unknown');
});

test('month headers group entries in their stored order', () => {
  assert.equal(monthHeader('2026-11-12'), 'November 2026');
  const groups = groupDiary([entry('a', '2026-11-20'), entry('b', '2026-11-02'), entry('c', '2026-10-31'), entry('w1_9', null)]);
  assert.deepEqual(groups.map((group) => [group.label, group.entries.map((item) => item.id)]), [
    ['November 2026', ['a', 'b']],
    ['October 2026', ['c']],
    ['Date unknown', ['w1_9']],
  ]);
});

test('half stars read as fractions for labels and announcements', () => {
  const values = ([1, 2, 7, 10] as HalfStars[]).map(starValue);
  assert.deepEqual(values, ['½', '1', '3½', '5']);
  assert.equal(ratingLabel(7), 'Rated 3½ out of 5');
  assert.equal(ratingAnnouncement(7), '3½ stars');
  assert.equal(ratingAnnouncement(2), '1 star');
  assert.equal(ratingAnnouncement(null), 'No rating');
});

test('only the first line of a note shows in the list and search matches titles', () => {
  assert.equal(firstLine('Loved it.\nSecond line'), 'Loved it.');
  assert.equal(firstLine(''), '');
  assert.deepEqual(filterDiary([entry('a', null, 'Heat'), entry('b', null, 'Dune')], 'dU').map((item) => item.id), ['b']);
});
