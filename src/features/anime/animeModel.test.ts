import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AnimeRelease} from '@/core/domain/catalog';
import * as policy from '../../../tests/policy/bannedStrings.mts';
import {
  ANIME_COPY,
  ANIME_ENTRY_COPY,
  ANIME_FILTERS,
  ANIME_RELEASE_LIMIT,
  animeItems,
  categoryLabel,
  feedFooter,
  filterCategory,
  normalizeAnimeQuery,
  releaseStats,
  searchedFor,
  uploadedLabel,
} from './animeModel';

const RELEASE: AnimeRelease = {
  id: 1912345, title: 'Moonlight Party - 01 (1080p)', category: 'english', uploadedAt: '2026-12-20T08:00:00.000Z', size: '1.4 GiB', seeds: 1200, peers: 1, downloadCount: 0,
};

test('the categories keep v1 order and labels, and All asks for every category', () => {
  assert.deepEqual(ANIME_FILTERS.map(({label}) => label), ['All anime', 'English translated', 'Other translations', 'Untranslated', 'Music videos']);
  assert.deepEqual(ANIME_FILTERS.map(({value}) => filterCategory(value)), [null, 'english', 'non-english', 'raw', 'music-video']);
  assert.equal(categoryLabel('raw'), 'Untranslated');
});

test('a release line shows its counts, its upload time and a capped search query', () => {
  assert.equal(releaseStats(RELEASE), '1,200 seeds · 1 peer · 0 downloads');
  assert.match(uploadedLabel(RELEASE.uploadedAt), /^Uploaded \S/);
  assert.equal(uploadedLabel('not a date'), '');
  assert.equal(normalizeAnimeQuery(`  ${'x'.repeat(250)}  `).length, 200);
  assert.equal(normalizeAnimeQuery('  moonlight '), 'moonlight');
  assert.equal(searchedFor('moonlight'), 'For “moonlight”');
});

test('the footer counts a short feed and points to search when the feed is full', () => {
  assert.equal(feedFooter(1), '1 release in this feed.');
  assert.equal(feedFooter(12), '12 releases in this feed.');
  assert.equal(feedFooter(ANIME_RELEASE_LIMIT), 'Showing the latest 75 releases. Refine your search for a specific title.');
});

test('the list shows loading, the unavailable state, the empty state or the releases with a footer', () => {
  assert.deepEqual(animeItems({state: 'loading', releases: [], refreshFailed: false}).map(({type}) => type), ['loading']);
  assert.deepEqual(animeItems({state: 'unavailable', releases: [], refreshFailed: false}).map(({type}) => type), ['unavailable']);
  assert.deepEqual(animeItems({state: 'ready', releases: [], refreshFailed: false}).map(({type}) => type), ['empty']);
  const items = animeItems({state: 'ready', releases: [RELEASE, {...RELEASE, id: 2}], refreshFailed: true});
  assert.deepEqual(items.map(({type, key}) => `${type}:${key}`), ['banner:banner', 'release:1912345', 'release:2', 'footer:footer']);
});

test('no client copy names a source the client must not mention', () => {
  const copy = JSON.stringify([ANIME_COPY, ANIME_ENTRY_COPY, ANIME_FILTERS]);
  assert.deepEqual(policy.bannedMatches(copy), []);
});
