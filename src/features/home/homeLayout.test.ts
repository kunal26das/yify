import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {CatalogHomeResponse, MovieSummary} from '@/core/domain/catalog';
import {homeBlocks} from './homeLayout';
import type {ShelfId} from './homeSections';
import {HOME_SHELVES} from './homeSections';
import type {VisibleShelf} from './shelfSelection';

function movie(id: number): MovieSummary {
  return {
    key: `movie:${id}`, type: 'movie', id, slug: `movie-${id}`, title: `Movie ${id}`, originalTitle: `Movie ${id}`, year: 2026, releaseDate: null,
    overview: '', posterPath: null, backdropPath: null, rating: 7, voteCount: null, genres: [], originalLanguage: 'en',
  };
}

function visible(status: VisibleShelf['status']): ReadonlyMap<ShelfId, VisibleShelf> {
  return new Map(HOME_SHELVES.map((shelf) => [shelf.id, {id: shelf.id, movies: status === 'empty' ? [] : [movie(1)], status, page: 1, needsRequest: false}]));
}

const SHOW = {
  key: 'tv:9100001' as const, type: 'tv' as const, id: 9100001, imdbId: 'tt9100001', slug: 'harbor-lights', title: 'Harbor Lights', episodeCount: 4,
  latestEpisode: {id: 1, season: 1, episode: 2, name: 'Harbor Lights S01E02', sizeBytes: 1, seeds: 1, peers: 1, releasedAt: '2026-12-20T10:00:00.000Z'},
  updatedAt: '2026-12-20T10:00:00.000Z', thumbnailPath: null,
};

function home(heroCount: number, shows: number): CatalogHomeResponse {
  return {
    v: 2,
    generatedAt: 'now',
    hero: Array.from({length: heroCount}, (_, index) => ({...movie(500 + index), trailer: null})),
    rails: shows > 0 ? [{id: 'latest-episodes', kind: 'shows', items: Array.from({length: shows}, () => SHOW)}] : [],
  };
}

test('before Home arrives every section holds its place as a skeleton, with no watchlist rail yet', () => {
  const blocks = homeBlocks(undefined, visible('loading'), false);
  assert.equal(blocks.length, 22);
  assert.deepEqual(blocks[0], {id: 'hero', kind: 'hero', heroes: null});
  assert.deepEqual(blocks[2], {id: 'latest-episodes', kind: 'shows', title: 'Just Added Episodes', seeAll: '/shows', shows: null});
});

test('a missing hero, an empty episodes strip and empty shelves collapse, and the watchlist rail closes Home when it has titles', () => {
  const blocks = homeBlocks(home(0, 0), visible('empty'), true);
  assert.deepEqual(blocks.map((block) => block.id), ['watchlist']);
  const full = homeBlocks(home(2, 1), visible('loaded'), true);
  assert.equal(full.length, 23);
  assert.deepEqual(full.map((block) => block.kind).slice(0, 3), ['hero', 'shelf', 'shows']);
  assert.equal(full.at(-1)?.kind, 'watchlist');
  const first = full[0];
  assert.equal(first.kind === 'hero' ? first.heroes?.length : null, 2);
  const errors = homeBlocks(home(1, 1), visible('error'), false);
  assert.equal(errors.filter((block) => block.kind === 'shelf').length, 20);
});
