import {MAX_IMAGE_URL_LENGTH} from '../artwork';
import type {TitleSnapshot} from '../library';
import {canonicalJson, utf8Bytes} from './canonical';
import {MAX_GENRE_LENGTH, MAX_GENRES, sameSnapshot} from './snapshot';

export type SnapshotFact = 'backdropPath' | 'genres' | 'rating' | 'posterPath';

export const DROP_ORDER: readonly SnapshotFact[] = ['backdropPath', 'genres', 'rating', 'posterPath'];

const KEEP_ORDER: readonly SnapshotFact[] = [...DROP_ORDER].reverse();
const NULL_BYTES = utf8Bytes('null');
const IMAGE_BYTES = MAX_IMAGE_URL_LENGTH + 2;
const RATING_BYTES = utf8Bytes('9.9');

function memberBytes(name: string, valueBytes: number): number {
  return utf8Bytes(JSON.stringify(name)) + valueBytes + 2;
}

export const FACT_RESERVE_BYTES: Readonly<Record<SnapshotFact, number>> = {
  backdropPath: memberBytes('backdropPath', IMAGE_BYTES),
  genres: memberBytes('genres', MAX_GENRES * (MAX_GENRE_LENGTH + 3) + 1),
  rating: memberBytes('rating', RATING_BYTES),
  posterPath: IMAGE_BYTES - NULL_BYTES,
};

export function factBytes(snapshot: TitleSnapshot, fact: SnapshotFact): number {
  if (fact === 'posterPath') return snapshot.posterPath === null ? 0 : utf8Bytes(JSON.stringify(snapshot.posterPath)) - NULL_BYTES;
  const value = snapshot[fact];
  return value === undefined ? 0 : memberBytes(fact, utf8Bytes(canonicalJson(value)));
}

export function bareSnapshot(snapshot: TitleSnapshot): TitleSnapshot {
  return {title: snapshot.title, year: snapshot.year, posterPath: null, slug: snapshot.slug};
}

function keep(target: TitleSnapshot, source: TitleSnapshot, fact: SnapshotFact): void {
  if (fact === 'posterPath') target.posterPath = source.posterPath;
  else if (fact === 'rating') target.rating = source.rating;
  else if (fact === 'genres') target.genres = source.genres;
  else target.backdropPath = source.backdropPath;
}

export function fitSnapshots(newestFirst: readonly TitleSnapshot[], budgetBytes: number, encodedBytes: number): TitleSnapshot[] {
  let factTotal = 0;
  for (const snapshot of newestFirst) for (const fact of DROP_ORDER) factTotal += factBytes(snapshot, fact);
  let remaining = budgetBytes - (encodedBytes - factTotal);
  const kept = newestFirst.map(bareSnapshot);
  for (const fact of KEEP_ORDER) {
    const reserve = FACT_RESERVE_BYTES[fact];
    let complete = true;
    for (let index = 0; index < newestFirst.length; index += 1) {
      if (remaining < reserve) {
        complete = false;
        break;
      }
      const bytes = factBytes(newestFirst[index], fact);
      if (bytes === 0 || bytes > reserve) continue;
      remaining -= bytes;
      keep(kept[index], newestFirst[index], fact);
    }
    if (!complete) break;
  }
  return kept.map((snapshot, index) => (sameSnapshot(snapshot, newestFirst[index]) ? newestFirst[index] : snapshot));
}
