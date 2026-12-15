import assert from 'node:assert/strict';
import {test} from 'node:test';
import {addDays, addMonthsClamped, clampIso, compareMonths, dateKeyStep, daysInMonth, monthOf, monthWeeks, shiftMonth, shortDate} from './calendar';

test('days and months move across boundaries, clamping the day of month', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(addMonthsClamped('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsClamped('2026-03-31', -1), '2026-02-28');
  assert.deepEqual(shiftMonth({year: 2026, month: 1}, -1), {year: 2025, month: 12});
  assert.deepEqual(shiftMonth({year: 2026, month: 12}, 1), {year: 2027, month: 1});
  assert.equal(compareMonths(monthOf('2026-11-30'), monthOf('2026-12-01')) < 0, true);
  assert.equal(daysInMonth({year: 2024, month: 2}), 29);
  assert.equal(clampIso('2030-01-01', '1900-01-01', '2026-12-15'), '2026-12-15');
  assert.equal(clampIso('1899-12-31', '1900-01-01', '2026-12-15'), '1900-01-01');
});

test('month weeks start on Monday and pad to whole weeks', () => {
  const weeks = monthWeeks({year: 2026, month: 12});
  assert.equal(weeks.every((week) => week.length === 7), true);
  assert.deepEqual(weeks[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(weeks.flat().filter((day) => day !== null).length, 31);
});

test('calendar keys move by day, week and month, and dates format in the locale', () => {
  assert.equal(dateKeyStep('ArrowLeft', '2026-12-01'), '2026-11-30');
  assert.equal(dateKeyStep('ArrowDown', '2026-12-28'), '2027-01-04');
  assert.equal(dateKeyStep('PageUp', '2026-03-31'), '2026-02-28');
  assert.equal(dateKeyStep('Enter', '2026-03-31'), null);
  assert.equal(shortDate('2026-11-12', 'en-GB'), '12 Nov 2026');
});
