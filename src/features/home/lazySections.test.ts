import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EAGER_SECTIONS, isSectionMounted, NEAR_SCREENS, onScreen, sectionBoxes, sectionsInReach} from './lazySections';

const ORDER = ['hero', 'just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved', 'genre-action'];
const HEIGHTS: ReadonlyMap<string, number> = new Map(ORDER.map((id) => [id, id === 'hero' ? 360 : 400]));

test('sections stack from their measured heights below the notice, and stop at the first one not measured yet', () => {
  const boxes = sectionBoxes(ORDER, HEIGHTS, 40);
  assert.deepEqual(boxes.get('hero'), {top: 40, bottom: 400});
  assert.deepEqual(boxes.get('just-added'), {top: 400, bottom: 800});
  assert.deepEqual(boxes.get('genre-action'), {top: 2800, bottom: 3200});
  const partial = sectionBoxes(ORDER, new Map([['hero', 360], ['just-added', 400], ['top-10', 400]]), 0);
  assert.deepEqual([...partial.keys()], ['hero', 'just-added']);
  const collapsed = sectionBoxes(ORDER.filter((id) => id !== 'top-10'), HEIGHTS, 0);
  assert.deepEqual(collapsed.get('uhd'), {top: 1160, bottom: 1560});
});

test('a section mounts once its top is within one screen below the viewport', () => {
  assert.equal(NEAR_SCREENS, 1);
  const boxes = sectionBoxes(ORDER, HEIGHTS, 0);
  const none: ReadonlySet<string> = new Set();
  assert.equal(sectionsInReach(boxes, {offset: 0, viewport: 0}, none), none);
  const first = sectionsInReach(boxes, {offset: 0, viewport: 700}, none);
  assert.deepEqual([...first], ['hero', 'just-added', 'latest-episodes', 'top-10']);
  const scrolled = sectionsInReach(boxes, {offset: 1000, viewport: 700}, first);
  assert.deepEqual([...scrolled], ['hero', 'just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved']);
});

test('mounted sections stay mounted when the viewport moves back, and unchanged sets keep their identity', () => {
  const boxes = sectionBoxes(ORDER, HEIGHTS, 0);
  const mounted = sectionsInReach(boxes, {offset: 2000, viewport: 700}, new Set());
  assert.equal(mounted.size, ORDER.length);
  assert.equal(sectionsInReach(boxes, {offset: 0, viewport: 700}, mounted), mounted);
  const partial: ReadonlySet<string> = new Set(['hero', 'just-added', 'latest-episodes', 'top-10']);
  assert.equal(sectionsInReach(boxes, {offset: 0, viewport: 700}, partial), partial);
});

test('the hero counts as on screen until the page scrolls past its bottom edge', () => {
  const boxes = sectionBoxes(ORDER, HEIGHTS, 0);
  assert.equal(onScreen(boxes.get('hero'), 0), true);
  assert.equal(onScreen(boxes.get('hero'), 359), true);
  assert.equal(onScreen(boxes.get('hero'), 360), false);
  assert.equal(onScreen(undefined, 5000), true);
});

test('the first sections render eagerly before any layout is known', () => {
  assert.equal(EAGER_SECTIONS, 3);
  const none: ReadonlySet<string> = new Set();
  assert.deepEqual([0, 1, 2, 3].map((index) => isSectionMounted(`section-${index}`, index, none)), [true, true, true, false]);
  assert.equal(isSectionMounted('genre-action', 7, new Set(['genre-action'])), true);
});
