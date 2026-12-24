import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {RotationState} from './heroRotation';
import {heroRotates, loopedSlides, nearSlide, nextIndex, previousIndex, ROTATE_MS, SCROLL_IDLE_MS, SETTLE_MS, slideAt, slideIndex} from './heroRotation';

const ROTATING: RotationState = {count: 10, visible: true, focused: true, foreground: true, playerOpen: false, reducedMotion: false, paused: false, holding: false};

test('the hero keeps the v1 timings: a slide every 6.5 s, a 520 ms settle and a 140 ms scroll idle', () => {
  assert.equal(ROTATE_MS, 6500);
  assert.equal(SETTLE_MS, 520);
  assert.equal(SCROLL_IDLE_MS, 140);
});

test('the hero rotates only while it has two titles, is on screen, focused and in the foreground', () => {
  assert.equal(heroRotates(ROTATING), true);
  assert.equal(heroRotates({...ROTATING, count: 1}), false);
  assert.equal(heroRotates({...ROTATING, visible: false}), false);
  assert.equal(heroRotates({...ROTATING, focused: false}), false);
  assert.equal(heroRotates({...ROTATING, foreground: false}), false);
});

test('reduced motion, the pause control, an open player and focus inside the hero each stop the rotation', () => {
  assert.equal(heroRotates({...ROTATING, reducedMotion: true}), false);
  assert.equal(heroRotates({...ROTATING, paused: true}), false);
  assert.equal(heroRotates({...ROTATING, playerOpen: true}), false);
  assert.equal(heroRotates({...ROTATING, holding: true}), false);
});

test('next and previous wrap around the titles', () => {
  assert.deepEqual([0, 8, 9].map((index) => nextIndex(index, 10)), [1, 9, 0]);
  assert.deepEqual([0, 1, 9].map((index) => previousIndex(index, 10)), [9, 0, 8]);
  assert.equal(nextIndex(0, 0), 0);
  assert.equal(previousIndex(0, 1), 0);
});

test('the slide strip repeats the first title at the end so the last slide moves forward into the first, as in v1', () => {
  assert.deepEqual(loopedSlides(['a', 'b', 'c']), ['a', 'b', 'c', 'a']);
  assert.deepEqual(loopedSlides(['a']), ['a']);
  assert.deepEqual(loopedSlides([]), []);
  assert.deepEqual([0, 2, 3, -1].map((slide) => slideIndex(slide, 3)), [0, 2, 0, 0]);
  assert.equal(slideIndex(4, 1), 0);
});

test('a scroll offset picks the nearest slide, and only slides next to the current one load their artwork', () => {
  assert.equal(slideAt(0, 400, 3), 0);
  assert.equal(slideAt(590, 400, 3), 1);
  assert.equal(slideAt(1210, 400, 3), 3);
  assert.equal(slideAt(5000, 400, 3), 3);
  assert.equal(slideAt(100, 0, 3), 0);
  assert.deepEqual([0, 1, 2, 3, 9, 10].map((slide) => nearSlide(slide, 0, 10)), [true, true, false, false, false, true]);
  assert.deepEqual([8, 9, 10].map((slide) => nearSlide(slide, 9, 10)), [true, true, true]);
});
