import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TitleSnapshot} from '../library';
import {canonicalJson} from './canonical';
import {
  cleanSnapshot,
  decodeSnapshot,
  fillSnapshot,
  joinSnapshots,
  legacySnapshot,
  MAX_GENRE_LENGTH,
  MAX_GENRES,
  titleSnapshot,
  UNAVAILABLE_TITLE,
} from './snapshot';

const POSTER = 'https://yts.pw/assets/images/movies/the_matrix_1999/medium-cover.jpg';
const BACKDROP = 'https://yts.pw/assets/images/movies/the_matrix_1999/background.jpg';
const OLD: TitleSnapshot = {title: 'The Matrix', year: 1999, posterPath: POSTER, slug: 'the-matrix'};
const FULL: TitleSnapshot = {...OLD, backdropPath: BACKDROP, rating: 8.7, genres: ['Action', 'Sci-Fi']};

test('a snapshot from before the facts decodes to exactly its four fields', () => {
  assert.deepEqual(decodeSnapshot(JSON.parse(JSON.stringify(OLD))), OLD);
  assert.deepEqual(Object.keys(decodeSnapshot(OLD) ?? {}).sort(), ['posterPath', 'slug', 'title', 'year']);
  assert.deepEqual(decodeSnapshot({title: 'Heat'}), {title: 'Heat', year: null, posterPath: null, slug: ''});
});

test('backdrop, rating and genres decode when valid and are left out when not', () => {
  assert.deepEqual(decodeSnapshot(JSON.parse(JSON.stringify(FULL))), FULL);
  const dirty = decodeSnapshot({
    ...OLD,
    backdropPath: 'https://img.example.invalid/background.jpg',
    rating: 11,
    genres: 'Action',
  });
  assert.deepEqual(dirty, OLD);
  for (const rating of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, '8.7', null, 0.04]) {
    assert.equal(decodeSnapshot({...OLD, rating})?.rating, undefined, String(rating));
  }
  assert.equal(decodeSnapshot({...OLD, rating: 7.836})?.rating, 7.8);
  assert.equal(decodeSnapshot({...OLD, rating: 10})?.rating, 10);
  assert.equal(decodeSnapshot({...OLD, backdropPath: '/9fbAbcdEfgh1234.jpg'})?.backdropPath, '/9fbAbcdEfgh1234.jpg');
});

test('genres keep the first distinct clean names up to the cap', () => {
  const long = 'G'.repeat(MAX_GENRE_LENGTH + 1);
  const decoded = decodeSnapshot({...OLD, genres: ['  Action  ', 'Action', 7, '', long, 'Sci-Fi & Fantasy', '<b>', 'Drama', 'War', 'Crime', 'Horror', 'Comedy', 'Music']});
  assert.deepEqual(decoded?.genres, ['Action', 'Sci-Fi & Fantasy', 'Drama', 'War', 'Crime', 'Horror']);
  assert.equal(decoded?.genres?.length, MAX_GENRES);
  assert.equal(decodeSnapshot({...OLD, genres: []})?.genres, undefined);
  assert.equal(decodeSnapshot({...OLD, genres: [long, '!']})?.genres, undefined);
});

test('a title summary becomes a snapshot that carries its backdrop, rating and genre names', () => {
  const summary = {
    title: 'The Matrix', year: 1999, posterPath: POSTER, slug: 'the-matrix', backdropPath: BACKDROP, rating: 8.7,
    genres: [{name: 'Action', slug: 'action'}, {name: 'Sci-Fi', slug: 'sci-fi'}, {name: 'Biography', slug: null}],
  };
  assert.deepEqual(titleSnapshot(summary), {...FULL, genres: ['Action', 'Sci-Fi', 'Biography']});
  const show = {title: 'Severance', year: null, posterPath: null, slug: 'severance', backdropPath: null, rating: null, genres: []};
  assert.deepEqual(titleSnapshot(show), {title: 'Severance', year: null, posterPath: null, slug: 'severance'});
  assert.deepEqual(titleSnapshot({...show, title: '   '}), {title: UNAVAILABLE_TITLE, year: null, posterPath: null, slug: ''});
});

test('legacy snapshots take v1 facts and reject unsafe ones', () => {
  assert.deepEqual(legacySnapshot('The Matrix', 1999, POSTER, {backdropUrl: BACKDROP, rating: 8.7, genres: ['Action', 'Sci-Fi']}), {...FULL, slug: ''});
  assert.deepEqual(legacySnapshot('The Matrix', 1999, POSTER, {backdropUrl: 'https://img.example.invalid/b.jpg', rating: 0, genres: []}), {...OLD, slug: ''});
  assert.deepEqual(legacySnapshot('The Matrix', 1999), {title: 'The Matrix', year: 1999, posterPath: null, slug: ''});
});

test('cleaning keeps facts and never adds members for absent ones', () => {
  assert.deepEqual(cleanSnapshot(FULL), FULL);
  assert.deepEqual(cleanSnapshot(OLD), OLD);
  assert.equal(canonicalJson(cleanSnapshot(OLD)), canonicalJson(OLD));
});

test('joining two copies of one entry keeps every known fact, whichever side it came from', () => {
  const trimmed: TitleSnapshot = {...OLD, posterPath: null};
  assert.deepEqual(joinSnapshots(FULL, trimmed), FULL);
  assert.deepEqual(joinSnapshots(trimmed, FULL), FULL);
  const backfilled: TitleSnapshot = {title: 'The Matrix', year: null, posterPath: null, slug: '', rating: 8.7};
  assert.deepEqual(joinSnapshots(backfilled, {...OLD, genres: ['Action']}), {...OLD, rating: 8.7, genres: ['Action']});
  const placeholder: TitleSnapshot = {title: UNAVAILABLE_TITLE, year: null, posterPath: null, slug: ''};
  assert.equal(joinSnapshots(placeholder, OLD).title, 'The Matrix');
  assert.equal(joinSnapshots(FULL, FULL), FULL);
  assert.equal(joinSnapshots(FULL, {...FULL}), FULL);
});

test('joining is commutative, associative and idempotent, and conflicting facts resolve the same way on every side', () => {
  const samples: TitleSnapshot[] = [
    OLD,
    FULL,
    {...OLD, posterPath: null, rating: 6.1},
    {...OLD, backdropPath: '/9fbAbcdEfgh1234.jpg', genres: ['Drama']},
    {title: 'Matrix', year: 2000, posterPath: null, slug: 'matrix'},
    {title: UNAVAILABLE_TITLE, year: null, posterPath: null, slug: '', genres: ['Action', 'Sci-Fi']},
  ];
  const text = (snapshot: TitleSnapshot) => canonicalJson(snapshot);
  for (const a of samples) {
    assert.equal(text(joinSnapshots(a, a)), text(a));
    for (const b of samples) {
      assert.equal(text(joinSnapshots(a, b)), text(joinSnapshots(b, a)));
      for (const c of samples) assert.equal(text(joinSnapshots(joinSnapshots(a, b), c)), text(joinSnapshots(a, joinSnapshots(b, c))));
    }
  }
});

test('filling adds only the facts a snapshot lacks and keeps the ones it has', () => {
  const saved: TitleSnapshot = {title: 'The Matrix', year: null, posterPath: null, slug: '', rating: 8.1};
  const filled = fillSnapshot(saved, FULL);
  assert.deepEqual(filled, {...FULL, rating: 8.1});
  assert.equal(fillSnapshot(filled, FULL), filled);
  assert.equal(fillSnapshot(FULL, {...OLD, rating: 1, genres: ['Drama']}), FULL);
  assert.equal(fillSnapshot({title: UNAVAILABLE_TITLE, year: null, posterPath: null, slug: ''}, FULL).title, 'The Matrix');
  assert.equal(fillSnapshot(OLD, {title: 'Another', year: 2001, posterPath: null, slug: 'another'}), OLD);
});
