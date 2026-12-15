import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {orderedFeatures} from './benefits';
import {placementFromSource} from './placement';

describe('placement (A7.2)', () => {
  it('accepts known placements from ?source and falls back to plus_route', () => {
    for (const source of ['you_card', 'plus_route', 'list_limit', 'insights', 'ad_free_row', 'accent_theme']) {
      assert.equal(placementFromSource(source), source);
    }
    assert.equal(placementFromSource(['list_limit', 'insights']), 'list_limit');
    for (const source of [undefined, '', 'LIST_LIMIT', 'list-limit', 'promo', 'a'.repeat(41), 'insights ', []]) {
      assert.equal(placementFromSource(source as string | string[] | undefined), 'plus_route');
    }
  });
});

describe('benefits (B4.12)', () => {
  it('Android lists the four benefits and the placement leads', () => {
    assert.deepEqual(orderedFeatures('store', 'plus_route'), ['no_ads', 'unlimited_lists', 'insights', 'accent_themes']);
    assert.deepEqual(orderedFeatures('store', 'list_limit'), ['unlimited_lists', 'no_ads', 'insights', 'accent_themes']);
    assert.deepEqual(orderedFeatures('store', 'insights'), ['insights', 'no_ads', 'unlimited_lists', 'accent_themes']);
    assert.deepEqual(orderedFeatures('store', 'accent_theme'), ['accent_themes', 'no_ads', 'unlimited_lists', 'insights']);
    assert.deepEqual(orderedFeatures('store', 'ad_free_row'), ['no_ads', 'unlimited_lists', 'insights', 'accent_themes']);
  });

  it('the web never lists the ad benefit', () => {
    for (const mode of ['play_link', 'web_checkout'] as const) {
      assert.deepEqual(orderedFeatures(mode, 'plus_route'), ['unlimited_lists', 'insights', 'accent_themes']);
      assert.deepEqual(orderedFeatures(mode, 'ad_free_row'), ['unlimited_lists', 'insights', 'accent_themes']);
      assert.deepEqual(orderedFeatures(mode, 'accent_theme'), ['accent_themes', 'unlimited_lists', 'insights']);
    }
  });
});
