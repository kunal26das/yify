import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isImageRef, MAX_IMAGE_URL_LENGTH} from '../artwork';
import type {TitleSnapshot} from '../library';
import {canonicalJson, utf8Bytes} from './canonical';
import {cleanRating, MAX_GENRE_LENGTH, MAX_GENRES} from './snapshot';
import type {SnapshotFact} from './trim';
import {bareSnapshot, DROP_ORDER, FACT_RESERVE_BYTES, factBytes, fitSnapshots} from './trim';

function snapshot(index: number, facts: Partial<TitleSnapshot> = {}): TitleSnapshot {
  const slug = `feature-film-${index}`;
  return {
    title: `Feature Film ${index}`,
    year: 2000 + (index % 25),
    posterPath: `https://yts.pw/assets/images/movies/feature_film_${index}/medium-cover.jpg`,
    slug,
    backdropPath: `https://yts.pw/assets/images/movies/feature_film_${index}/background.jpg`,
    rating: 5 + (index % 50) / 10,
    genres: ['Action', 'Adventure', 'Sci-Fi'],
    ...facts,
  };
}

function bytesOf(list: readonly TitleSnapshot[]): number {
  return utf8Bytes(canonicalJson(list));
}

function fit(list: readonly TitleSnapshot[], budget: number): TitleSnapshot[] {
  return fitSnapshots(list, budget, bytesOf(list));
}

function keptFlags(kept: readonly TitleSnapshot[], fact: SnapshotFact): boolean[] {
  return kept.map((item) => factBytes(item, fact) > 0);
}

function isPrefix(flags: readonly boolean[]): boolean {
  const first = flags.indexOf(false);
  return first === -1 || flags.slice(first).every((flag) => !flag);
}

test('the dropping order is backdrop, genres, rating, then poster', () => {
  assert.deepEqual(DROP_ORDER, ['backdropPath', 'genres', 'rating', 'posterPath']);
});

test('every valid fact fits inside its reserve, and the reserves are tight', () => {
  const head = 'https://images.filmhost.net/assets/';
  const tail = 'cover.jpg';
  let middle = '';
  while (head.length + middle.length + tail.length < MAX_IMAGE_URL_LENGTH) middle += 'abcdefgh/'.slice(0, MAX_IMAGE_URL_LENGTH - head.length - middle.length - tail.length);
  const longest = head + middle + tail;
  assert.equal(longest.length, MAX_IMAGE_URL_LENGTH);
  assert.ok(isImageRef(longest));
  const widest: TitleSnapshot = {
    title: 'x', year: null, posterPath: longest, slug: '', backdropPath: longest,
    genres: Array.from({length: MAX_GENRES}, (_, index) => `${'Genre'.padEnd(MAX_GENRE_LENGTH - 1, 'n')}${index}`),
    rating: 9.9,
  };
  for (const fact of DROP_ORDER) assert.equal(factBytes(widest, fact), FACT_RESERVE_BYTES[fact], fact);
  for (let tenths = 1; tenths <= 100; tenths += 1) {
    const rating = cleanRating(tenths / 10);
    assert.ok(rating !== null);
    assert.ok(factBytes({...widest, rating}, 'rating') <= FACT_RESERVE_BYTES.rating, String(rating));
  }
});

test('fact bytes are exactly what each fact adds to the encoded snapshot', () => {
  const full = snapshot(7);
  let total = utf8Bytes(canonicalJson(bareSnapshot(full)));
  for (const fact of DROP_ORDER) total += factBytes(full, fact);
  assert.equal(total, utf8Bytes(canonicalJson(full)));
  assert.equal(factBytes(bareSnapshot(full), 'posterPath'), 0);
});

test('with room for everything, every snapshot comes back as the same object', () => {
  const list = Array.from({length: 20}, (_, index) => snapshot(index));
  const kept = fit(list, 1_000_000);
  assert.ok(kept.every((item, index) => item === list[index]));
});

test('backdrops drop from the oldest entries first while every other fact stays', () => {
  const list = Array.from({length: 200}, (_, index) => snapshot(index));
  const budget = bytesOf(list) - 5_000;
  const kept = fit(list, budget);
  assert.ok(bytesOf(kept) <= budget);
  const backdrops = keptFlags(kept, 'backdropPath');
  assert.ok(isPrefix(backdrops));
  assert.ok(backdrops[0] && !backdrops.at(-1));
  for (const fact of ['genres', 'rating', 'posterPath'] as const) assert.ok(keptFlags(kept, fact).every(Boolean), fact);
});

test('a fact drops only after every fact before it in the dropping order has dropped from every entry', () => {
  const list = Array.from({length: 300}, (_, index) => snapshot(index));
  const bare = bytesOf(list.map(bareSnapshot));
  const factTotal = (fact: SnapshotFact) => list.reduce((sum, item) => sum + factBytes(item, fact), 0);
  const cases: {budget: number; partial: SnapshotFact}[] = [
    {budget: bare + factTotal('posterPath') + factTotal('rating') + factTotal('genres') / 2, partial: 'genres'},
    {budget: bare + factTotal('posterPath') + factTotal('rating') / 2, partial: 'rating'},
    {budget: bare + factTotal('posterPath') / 2, partial: 'posterPath'},
  ];
  for (const {budget, partial} of cases) {
    const kept = fit(list, budget);
    assert.ok(bytesOf(kept) <= budget, partial);
    const position = DROP_ORDER.indexOf(partial);
    const flags = keptFlags(kept, partial);
    assert.ok(isPrefix(flags) && flags[0] && !flags.at(-1), partial);
    for (const earlier of DROP_ORDER.slice(0, position)) assert.ok(keptFlags(kept, earlier).every((flag) => !flag), `${partial} keeps ${earlier}`);
    for (const later of DROP_ORDER.slice(position + 1)) assert.ok(keptFlags(kept, later).every(Boolean), `${partial} drops ${later}`);
  }
});

test('where the cut falls never depends on whether the entry at the cut has the fact', () => {
  const list = Array.from({length: 120}, (_, index) => snapshot(index));
  const budget = bytesOf(list) - 3_000;
  const kept = fit(list, budget);
  const cut = keptFlags(kept, 'backdropPath').indexOf(false);
  assert.ok(cut > 0);
  const {backdropPath, ...rest} = list[cut];
  assert.ok(backdropPath);
  const without = list.map((item, index) => (index === cut ? rest : item));
  const keptWithout = fit(without, budget);
  assert.deepEqual(keptFlags(keptWithout, 'backdropPath'), keptFlags(kept, 'backdropPath'));
  assert.ok(bytesOf(keptWithout) <= budget);
});

test('a list that cannot fit even without facts comes back bare', () => {
  const list = Array.from({length: 10}, (_, index) => snapshot(index));
  const kept = fit(list, 100);
  assert.deepEqual(kept, list.map(bareSnapshot));
});
