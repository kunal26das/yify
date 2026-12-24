import assert from 'node:assert/strict';
import {test} from 'node:test';
import {diaryInsights} from '@/core/domain/insights';
import {formatAverage, formatHours, loggedInYear, monthBarLabel, parseInsightsYear, statTiles} from './insightsCopy';
import {relativeTime, streamingUpdated} from './relativeTime';

test('insight numbers read naturally', () => {
  assert.equal(formatHours(0), '0');
  assert.equal(formatHours(135), '2.3');
  assert.equal(formatHours(60 * 125), '125');
  assert.equal(formatAverage(null), '–');
  assert.equal(formatAverage(3.75), '3.8');
  assert.equal(monthBarLabel(3, 4), 'March: 4 titles');
  assert.equal(monthBarLabel(1, 1), 'January: 1 title');
  assert.equal(loggedInYear(1, 2026), "You've logged 1 title in 2026");
  assert.equal(parseInsightsYear('2026'), 2026);
  assert.equal(parseInsightsYear('26'), null);
  assert.equal(parseInsightsYear(undefined), null);
});

test('teaser tiles keep the title count and lock everything else', () => {
  const insights = diaryInsights([], {year: 2026});
  assert.deepEqual(statTiles(insights, 'teaser').map((tile) => [tile.label, tile.locked]), [
    ['Titles watched', false], ['Hours watched', true], ['Average rating', true], ['Movies', true], ['TV shows', true],
  ]);
  assert.equal(statTiles(insights, 'full').some((tile) => tile.locked), false);
});

test('streaming freshness is described relative to now', () => {
  assert.equal(relativeTime(1_000, 30_000), 'just now');
  assert.equal(relativeTime(0, 5 * 60_000), '5 minutes ago');
  assert.equal(relativeTime(0, 60 * 60_000), '1 hour ago');
  assert.equal(streamingUpdated(0, 2 * 24 * 60 * 60_000), 'Streaming info updated 2 days ago');
});
