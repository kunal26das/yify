import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {WatchlistState} from '@/core/domain/library';
import {writeValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import {readWatchlistMovies} from './library';

function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    getString: (key) => data.get(key),
    setString: (key, value) => {
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
}

test('saved movies carry the rating and genres of their snapshots, and older snapshots read as unrated without genres', () => {
  const store = memoryStore();
  const state: WatchlistState = {entries: {
    'movie:603': {addedAt: 30, snapshot: {title: 'The Matrix', year: 1999, posterPath: null, slug: 'the-matrix', rating: 8.7, genres: ['Action', 'Sci-Fi']}},
    'movie:949': {addedAt: 20, snapshot: {title: 'Heat', year: 1995, posterPath: null, slug: 'heat'}},
    'tv:1399': {addedAt: 10, snapshot: {title: 'Game of Thrones', year: 2011, posterPath: null, slug: 'game-of-thrones', rating: 8.4, genres: ['Drama']}},
  }, removed: {}};
  assert.equal(writeValue(store, KEYS.watchlist, CODECS.watchlist, {rev: 1, state}), true);
  assert.deepEqual(readWatchlistMovies(store), [
    {id: 603, title: 'The Matrix', year: 1999, rating: 8.7, genres: ['Action', 'Sci-Fi']},
    {id: 949, title: 'Heat', year: 1995, rating: 0, genres: []},
  ]);
  assert.deepEqual(readWatchlistMovies(memoryStore()), []);
});
