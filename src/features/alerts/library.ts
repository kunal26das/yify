import {parseTitleKey} from '@/core/domain/keys';
import {liveEntries as liveDiaryEntries} from '@/core/domain/sync/diary';
import {liveEntries as liveWatchlistEntries} from '@/core/domain/sync/watchlist';
import {readValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {AlertMovie} from './newMovies';

function movieId(key: string): number | null {
  const parsed = parseTitleKey(key);
  return parsed !== null && parsed.type === 'movie' ? parsed.id : null;
}

export function readWatchlistMovies(store: KeyValueStore): AlertMovie[] {
  const record = readValue(store, KEYS.watchlist, CODECS.watchlist);
  if (record === null) return [];
  const movies: AlertMovie[] = [];
  for (const entry of liveWatchlistEntries(record.state)) {
    const id = movieId(entry.key);
    if (id !== null) movies.push({id, title: entry.snapshot.title, year: entry.snapshot.year, rating: entry.snapshot.rating ?? 0, genres: [...(entry.snapshot.genres ?? [])]});
  }
  return movies;
}

export function readWatchedIds(store: KeyValueStore): Set<number> {
  const watched = new Set<number>();
  const record = readValue(store, KEYS.diary, CODECS.diary);
  if (record === null) return watched;
  for (const entry of liveDiaryEntries(record.state)) {
    const id = movieId(entry.key);
    if (id !== null) watched.add(id);
  }
  return watched;
}
