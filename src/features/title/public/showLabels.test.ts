import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import type {ShowsResponse} from '@/core/domain/catalog';
import {latestEpisodeLabel, NEW_RELEASES} from './showLabels';

const FIXTURE = JSON.parse(readFileSync(new URL('../../../server/fixtures/v2/shows.json', import.meta.url), 'utf8')) as Record<string, ShowsResponse>;
const SHOWS = FIXTURE['1'].results;

test('every show card, on Home and on /shows, names its latest episode as v1 did, or New releases without one', () => {
  assert.equal(latestEpisodeLabel(SHOWS[0]), 'Latest S01E05');
  assert.equal(latestEpisodeLabel(SHOWS[1]), 'Latest S03E12');
  assert.equal(latestEpisodeLabel({latestEpisode: {season: 0, episode: 0}}), NEW_RELEASES);
  assert.equal(NEW_RELEASES, 'New releases');
  assert.equal(latestEpisodeLabel({latestEpisode: {season: 0, episode: 3}}), 'Latest S00E03');
  assert.equal(latestEpisodeLabel({latestEpisode: {season: 4, episode: 0}}), 'Latest S04E00');
  assert.equal(latestEpisodeLabel({latestEpisode: {season: 12, episode: 105}}), 'Latest S12E105');
});
