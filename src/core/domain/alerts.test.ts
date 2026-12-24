import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DEFAULT_ALERT_PREFERENCES, decodeAlertPreferences, isAlertHour, isAlertRating, sameAlertPreferences} from './alerts';

test('the defaults are v1 notification preferences: daily picks at 7 PM, 2160p, quiet hours 22 to 8', () => {
  assert.deepEqual(DEFAULT_ALERT_PREFERENCES, {
    dailyPicks: true,
    dailyHour: 19,
    quality: '2160p',
    minimumRating: 0,
    genre: null,
    quietHours: false,
    quietStartHour: 22,
    quietEndHour: 8,
    perTitle: false,
  });
});

test('decoding keeps valid fields and falls back to the default for each invalid one', () => {
  assert.deepEqual(decodeAlertPreferences({dailyPicks: false, dailyHour: 7, quality: null, genre: 'sci-fi', minimumRating: 7.5, perTitle: true}), {
    ...DEFAULT_ALERT_PREFERENCES,
    dailyPicks: false,
    dailyHour: 7,
    quality: null,
    genre: 'sci-fi',
    minimumRating: 7.5,
    perTitle: true,
  });
  assert.deepEqual(decodeAlertPreferences({dailyHour: 24, quality: '4K', genre: 'Sci-Fi', minimumRating: 11, quietStartHour: 1.5, quietHours: 'yes'}), DEFAULT_ALERT_PREFERENCES);
  assert.deepEqual(decodeAlertPreferences({}), DEFAULT_ALERT_PREFERENCES);
  for (const value of [null, undefined, 'x', 3, []]) assert.equal(decodeAlertPreferences(value), undefined);
});

test('hours are whole numbers from 0 to 23 and ratings any finite value from 0 to 10', () => {
  assert.deepEqual([0, 23, 12].map(isAlertHour), [true, true, true]);
  assert.deepEqual([-1, 24, 1.5, '7', Number.NaN].map(isAlertHour), [false, false, false, false, false]);
  assert.deepEqual([0, 6.5, 10].map(isAlertRating), [true, true, true]);
  assert.deepEqual([-0.1, 10.1, Number.POSITIVE_INFINITY, '7'].map(isAlertRating), [false, false, false, false]);
});

test('preferences compare field by field', () => {
  assert.equal(sameAlertPreferences(DEFAULT_ALERT_PREFERENCES, {...DEFAULT_ALERT_PREFERENCES}), true);
  assert.equal(sameAlertPreferences(DEFAULT_ALERT_PREFERENCES, {...DEFAULT_ALERT_PREFERENCES, quality: null}), false);
});
