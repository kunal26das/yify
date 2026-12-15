import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EAGER_SECTIONS, isSectionMounted, sectionsInReach} from './lazySections';

const TOPS: ReadonlyMap<string, number> = new Map([
  ['featured', 0],
  ['streaming-now', 360],
  ['trending', 760],
  ['popular', 1160],
  ['in-theaters', 1560],
  ['new-episodes', 1960],
  ['acclaimed', 2360],
  ['genres', 2760],
]);

test('a rail mounts once its header is within one screen below the viewport', () => {
  const none: ReadonlySet<string> = new Set();
  assert.equal(sectionsInReach(TOPS, {offset: 0, viewport: 0}, none), none);
  const first = sectionsInReach(TOPS, {offset: 0, viewport: 700}, none);
  assert.deepEqual([...first].sort(), ['featured', 'popular', 'streaming-now', 'trending']);
  const scrolled = sectionsInReach(TOPS, {offset: 1000, viewport: 700}, first);
  assert.deepEqual([...scrolled].sort(), ['acclaimed', 'featured', 'in-theaters', 'new-episodes', 'popular', 'streaming-now', 'trending']);
});

test('mounted rails stay mounted when the viewport moves back, and unchanged sets keep their identity', () => {
  const mounted = sectionsInReach(TOPS, {offset: 2000, viewport: 700}, new Set());
  assert.equal(mounted.size, TOPS.size);
  assert.equal(sectionsInReach(TOPS, {offset: 0, viewport: 700}, mounted), mounted);
  const partial: ReadonlySet<string> = new Set(['featured', 'streaming-now', 'trending', 'popular']);
  assert.equal(sectionsInReach(TOPS, {offset: 0, viewport: 700}, partial), partial);
});

test('the first sections render eagerly before any layout is known', () => {
  assert.equal(EAGER_SECTIONS, 3);
  const none: ReadonlySet<string> = new Set();
  assert.deepEqual([0, 1, 2, 3].map((index) => isSectionMounted(`section-${index}`, index, none)), [true, true, true, false]);
  assert.equal(isSectionMounted('acclaimed', 6, new Set(['acclaimed'])), true);
});
