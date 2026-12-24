import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, createKit, hosts, render, texts} from '../testing/kit.mts';

test('a rating renders a star glyph and one decimal, named for screen readers', () => {
  const kit = createKit();
  const {RatingBadge} = kit.load<typeof import('@/core/ui/components/RatingBadge')>('src/core/ui/components/RatingBadge.tsx');
  const view = render(React.createElement(RatingBadge, {value: 7.84, votes: 1200}));
  const [badge] = hosts(view.root, 'View').filter((node) => node.props.role === 'img');
  assert.equal(badge.props['aria-label'], 'Rated 7.8 out of 10');
  assert.deepEqual(texts(view.root), ['7.8/10']);
  const [star] = hosts(view.root, 'Glyph');
  assert.equal(star.props.name, 'star');
  assert.equal(star.props.fontName, 'YifyIconsFilled');
  assert.equal(star.props.color, '#EEF1F6');
});

test('ratings are hidden without a value or with fewer than ten votes', () => {
  const kit = createKit();
  const {RatingBadge} = kit.load<typeof import('@/core/ui/components/RatingBadge')>('src/core/ui/components/RatingBadge.tsx');
  assert.equal(render(React.createElement(RatingBadge, {value: null})).root.children.length, 0);
  assert.equal(render(React.createElement(RatingBadge, {value: 8, votes: 9})).root.children.length, 0);
  assert.equal(render(React.createElement(RatingBadge, {value: 8, votes: 10})).root.children.length, 1);
});

test('a rating with no vote count, as catalog ratings come, shows without the vote threshold', () => {
  const kit = createKit();
  const {RatingBadge, isRatingShown} = kit.load<typeof import('@/core/ui/components/RatingBadge')>('src/core/ui/components/RatingBadge.tsx');
  assert.deepEqual(texts(render(React.createElement(RatingBadge, {value: 8.4, votes: null})).root), ['8.4/10']);
  assert.deepEqual(texts(render(React.createElement(RatingBadge, {value: 8.4})).root), ['8.4/10']);
  assert.equal(isRatingShown(8.4, null), true);
  assert.equal(isRatingShown(0, null), false);
  assert.equal(isRatingShown(null, null), false);
});

test('a badge without the scale shows the bare score, as v1 did for shows, and keeps the spoken scale', () => {
  const kit = createKit();
  const {RatingBadge, ratingText} = kit.load<typeof import('@/core/ui/components/RatingBadge')>('src/core/ui/components/RatingBadge.tsx');
  const view = render(React.createElement(RatingBadge, {value: 8.06, scale: false}));
  assert.deepEqual(texts(view.root), ['8.1']);
  const [badge] = hosts(view.root, 'View').filter((node) => node.props.role === 'img');
  assert.equal(badge.props['aria-label'], 'Rated 8.1 out of 10');
  assert.equal(ratingText(8.06), '8.1/10');
  assert.equal(ratingText(8.06, false), '8.1');
});
