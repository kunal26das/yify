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
  it('every surface lists the four benefits, as v1 did on the website, and the placement leads', () => {
    assert.deepEqual(orderedFeatures('plus_route'), ['no_ads', 'unlimited_lists', 'insights', 'accent_themes']);
    assert.deepEqual(orderedFeatures('you_card'), ['no_ads', 'unlimited_lists', 'insights', 'accent_themes']);
    assert.deepEqual(orderedFeatures('list_limit'), ['unlimited_lists', 'no_ads', 'insights', 'accent_themes']);
    assert.deepEqual(orderedFeatures('insights'), ['insights', 'no_ads', 'unlimited_lists', 'accent_themes']);
    assert.deepEqual(orderedFeatures('accent_theme'), ['accent_themes', 'no_ads', 'unlimited_lists', 'insights']);
    assert.deepEqual(orderedFeatures('ad_free_row'), ['no_ads', 'unlimited_lists', 'insights', 'accent_themes']);
  });
});
