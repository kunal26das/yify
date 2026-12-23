import assert from 'node:assert/strict';
import {test} from 'node:test';
import spec from '@/server/sources/fixtures/loaderRecordings.json';
import {catalogRecording} from '@/server/sources/fixtures/fixtureFetch';
import {linkedTitleIds} from './fixtureGenerator';
import {LOADER_RECORDINGS, MOVIES_BASE, RECORDED_MOVIES, SHOWS_BASE, loaderRecording} from './loaderRecordings';

type Movie = Record<string, unknown>;

function movieOf(url: string): Movie {
  const entry = loaderRecording(url);
  assert.ok(entry, `${url} is not recorded`);
  return ((entry.json as {data: {movie: Movie}}).data).movie;
}

test('a composed movie detail is the recorded list object without its list-only fields, with the summary as its intro', () => {
  const list = RECORDED_MOVIES.get(80691) as Movie;
  const detail = movieOf(`${MOVIES_BASE}movie_details.json?movie_id=80691&with_images=true&with_cast=true`);
  assert.equal(detail.description_intro, list.summary);
  for (const field of ['summary', 'synopsis', 'state', 'cast', 'like_count', 'medium_screenshot_image1']) assert.equal(field in detail, false, field);
  const kept = Object.entries(list).filter(([field]) => !['summary', 'synopsis', 'state'].includes(field));
  assert.deepEqual(Object.entries(detail).filter(([field]) => field !== 'description_intro'), kept);
});

test('every composed movie has its suggestions among the recorded movies, and no recorded detail is composed over', () => {
  for (const {id, suggestions} of spec.movieDetails) {
    assert.equal(catalogRecording(`${MOVIES_BASE}movie_details.json?movie_id=${id}&with_images=true&with_cast=true`), undefined, `${id}`);
    const entry = loaderRecording(`${MOVIES_BASE}movie_suggestions.json?movie_id=${id}`);
    const movies = (entry?.json as {data: {movies: {id: number}[]}}).data.movies;
    assert.deepEqual(movies.map((movie) => movie.id), suggestions);
    assert.ok(suggestions.every((other) => other !== id && RECORDED_MOVIES.has(other)), `${id}`);
  }
  assert.ok(catalogRecording(`${MOVIES_BASE}movie_details.json?movie_id=38698&with_images=true&with_cast=true`));
});

test('every show on the first shows page has episode pages that end with an exhausted page', () => {
  for (const imdbId of ['9100003', '9100004', '9100005', '9100006']) {
    const first = loaderRecording(`${SHOWS_BASE}get-torrents?page=1&limit=50&imdb_id=${imdbId}`);
    const second = loaderRecording(`${SHOWS_BASE}get-torrents?page=2&limit=50&imdb_id=${imdbId}`);
    const torrents = (first?.json as {torrents: {imdb_id: string}[]}).torrents;
    assert.ok(torrents.length > 0 && torrents.every((torrent) => torrent.imdb_id === imdbId), imdbId);
    assert.equal((second?.json as {torrents?: unknown}).torrents, undefined, imdbId);
  }
  assert.equal(new Set(LOADER_RECORDINGS.map((entry) => entry.url)).size, LOADER_RECORDINGS.length);
});

test('the fixture generator follows title keys anywhere in a body, by media type', () => {
  const body = {hero: [{key: 'movie:24'}], rails: [{items: [{key: 'movie:23'}, {key: 'tv:910001'}]}], title: {key: 'movie:24', recommendations: [{key: 'movie:29'}]}, other: {key: 'v1:5'}};
  assert.deepEqual(linkedTitleIds(body, 'movie'), [23, 24, 29]);
  assert.deepEqual(linkedTitleIds(body, 'tv'), [910001]);
  assert.deepEqual(linkedTitleIds([null, 'movie:1', {key: 7}], 'movie'), []);
});
