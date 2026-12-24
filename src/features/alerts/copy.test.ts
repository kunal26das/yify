import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DEFAULT_ALERT_PREFERENCES} from '@/core/domain/alerts';
import {alertsSummary, choiceLabel, GENRE_CHOICES, hourLabel, HOUR_CHOICES, QUALITY_CHOICES, RATING_CHOICES} from './copy';

test('hours read the way v1 printed them, across midnight and noon', () => {
  assert.deepEqual([0, 1, 11, 12, 13, 19, 23].map(hourLabel), ['12 AM', '1 AM', '11 AM', '12 PM', '1 PM', '7 PM', '11 PM']);
  assert.equal(HOUR_CHOICES.length, 24);
  assert.deepEqual(HOUR_CHOICES[22], {value: 22, label: '10 PM'});
});

test('the choice lists keep v1 options, with All and Any meaning no filter', () => {
  assert.deepEqual(QUALITY_CHOICES.map((choice) => choice.label), ['All', '480p', '720p', '1080p', '1080p x265', '2160p', '3D']);
  assert.equal(QUALITY_CHOICES[0].value, null);
  assert.deepEqual(RATING_CHOICES.map((choice) => choice.label), ['Any', '1+', '2+', '3+', '4+', '5+', '6+', '7+', '8+', '9+']);
  assert.deepEqual(GENRE_CHOICES.slice(0, 2), [{value: null, label: 'All'}, {value: 'action', label: 'Action'}]);
  assert.ok(GENRE_CHOICES.some((choice) => choice.value === 'sci-fi' && choice.label === 'Sci-Fi'));
});

test('rows show the chosen value of each field', () => {
  const preferences = {...DEFAULT_ALERT_PREFERENCES, genre: 'sci-fi' as const, minimumRating: 7};
  assert.equal(choiceLabel('quality', preferences), '2160p');
  assert.equal(choiceLabel('quality', {...preferences, quality: null}), 'All');
  assert.equal(choiceLabel('genre', preferences), 'Sci-Fi');
  assert.equal(choiceLabel('genre', DEFAULT_ALERT_PREFERENCES), 'All');
  assert.equal(choiceLabel('minimumRating', preferences), '7+');
  assert.equal(choiceLabel('minimumRating', DEFAULT_ALERT_PREFERENCES), 'Any');
  assert.equal(choiceLabel('dailyHour', preferences), '7 PM');
  assert.equal(choiceLabel('quietStartHour', preferences), '10 PM');
  assert.equal(choiceLabel('quietEndHour', preferences), '8 AM');
});

test('the settings summary follows v1: off, blocked, the daily time, or the arrival quality', () => {
  assert.equal(alertsSummary(false, true, DEFAULT_ALERT_PREFERENCES), 'Off');
  assert.equal(alertsSummary(true, true, DEFAULT_ALERT_PREFERENCES), 'Blocked');
  assert.equal(alertsSummary(true, false, DEFAULT_ALERT_PREFERENCES), 'Daily · 7 PM');
  assert.equal(alertsSummary(true, false, {...DEFAULT_ALERT_PREFERENCES, dailyPicks: false}), 'On · 2160p');
  assert.equal(alertsSummary(true, false, {...DEFAULT_ALERT_PREFERENCES, dailyPicks: false, quality: null}), 'On');
});
