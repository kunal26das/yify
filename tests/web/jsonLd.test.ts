import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {CatalogCastMember, MovieTitle} from '@/core/domain/catalog';
import {fixtureMovie} from '@/server/fixtures/catalog';
import {ACTOR_LIMIT, isoDuration, movieJsonLd, serializeJsonLd} from '@/server/seo/jsonLd';

function movie(overrides: Partial<MovieTitle> = {}): MovieTitle {
  const base = fixtureMovie(38698)?.title;
  assert.ok(base);
  return {...base, ...overrides};
}

function member(index: number): CatalogCastMember {
  return {name: `Actor ${index}`, character: 'Role', profilePath: null};
}

test('JSON-LD escapes < so a title or overview can never close the script element', () => {
  const json = movieJsonLd(movie({title: 'The </script><script>alert(1)</script> Movie', overview: 'a <b> c'}));
  assert.ok(!json.includes('<'));
  assert.ok(json.includes('\\u003c/script>'));
  assert.equal(JSON.parse(json).name, 'The </script><script>alert(1)</script> Movie');
  assert.equal(serializeJsonLd({name: '<'}), '{"name":"\\u003c"}');
});

test('a movie carries its canonical URL, poster, year, synopsis, runtime, rating label, genres and at most five actors', () => {
  const data = JSON.parse(movieJsonLd(movie({cast: Array.from({length: 8}, (_, index) => member(index + 1))})));
  assert.deepEqual(Object.keys(data), ['@context', '@type', 'name', 'url', 'image', 'datePublished', 'description', 'duration', 'contentRating', 'genre', 'actor']);
  assert.equal(data['@context'], 'https://schema.org');
  assert.equal(data['@type'], 'Movie');
  assert.equal(data.name, 'The Matrix Resurrections');
  assert.equal(data.url, 'https://yify.expo.app/title/movie/38698-the-matrix-resurrections');
  assert.equal(data.image, 'https://yts.pw/assets/images/movies/the_matrix_resurrections_2021/large-cover.jpg');
  assert.equal(data.datePublished, '2021');
  assert.match(data.description, /^Return to a world of two realities/);
  assert.equal(data.duration, 'PT2H28M');
  assert.equal(data.contentRating, 'TV-PG');
  assert.deepEqual(data.genre, ['Action', 'Sci-Fi']);
  assert.equal(ACTOR_LIMIT, 5);
  assert.deepEqual(data.actor, [1, 2, 3, 4, 5].map((index) => ({'@type': 'Person', 'name': `Actor ${index}`})));
  assert.equal(data.director, undefined);
});

test('the image falls back from the large poster to the poster to the backdrop and never takes an unsafe URL', () => {
  const image = (overrides: Partial<MovieTitle>) => JSON.parse(movieJsonLd(movie(overrides))).image;
  assert.equal(image({posterLargePath: null}), 'https://yts.pw/assets/images/movies/the_matrix_resurrections_2021/medium-cover.jpg');
  assert.equal(image({posterLargePath: null, posterPath: null}), 'https://yts.pw/assets/images/movies/the_matrix_resurrections_2021/background.jpg');
  assert.equal(image({posterLargePath: '/dXNAPwY7VrqMAo51EKhhCJfaGb5.jpg'}), 'https://image.tmdb.org/t/p/w780/dXNAPwY7VrqMAo51EKhhCJfaGb5.jpg');
  assert.equal(image({posterLargePath: 'javascript:alert(1)', posterPath: 'http://example.com/a.jpg', backdropPath: null}), undefined);
});

test('the YTS trailer has no upload date, so it is left out, and a dated YouTube trailer becomes a VideoObject', () => {
  assert.equal(movie().trailer?.publishedAt, null);
  assert.equal(JSON.parse(movieJsonLd(movie())).trailer, undefined);
  const trailer = movie().trailer;
  assert.ok(trailer);
  assert.deepEqual(JSON.parse(movieJsonLd(movie({trailer: {...trailer, publishedAt: '2021-09-09T16:00:00.000Z'}}))).trailer, {
    '@type': 'VideoObject',
    'name': 'Trailer',
    'embedUrl': 'https://www.youtube-nocookie.com/embed/nNpvWBuTfrc',
    'thumbnailUrl': 'https://i.ytimg.com/vi/nNpvWBuTfrc/hqdefault.jpg',
    'uploadDate': '2021-09-09T16:00:00.000Z',
  });
  assert.equal(JSON.parse(movieJsonLd(movie({trailer: {...trailer, key: 'not a key', publishedAt: '2021-09-09'}}))).trailer, undefined);
  assert.equal(JSON.parse(movieJsonLd(movie({trailer: null}))).trailer, undefined);
  const bare = JSON.parse(movieJsonLd(movie({runtimeMinutes: null, cast: [], genres: [], certification: null, year: null, overview: ' '})));
  assert.equal(bare.duration, undefined);
  assert.equal(bare.actor, undefined);
  assert.equal(bare.genre, undefined);
  assert.equal(bare.contentRating, undefined);
  assert.equal(bare.datePublished, undefined);
  assert.equal(bare.description, undefined);
  assert.equal(isoDuration(60), 'PT1H');
  assert.equal(isoDuration(45), 'PT45M');
  assert.equal(isoDuration(0), undefined);
});

test('no JSON-LD ever claims an aggregate rating, a vote count or release details', () => {
  const json = movieJsonLd(movie());
  for (const forbidden of ['aggregateRating', 'ratingValue', 'ratingCount', '5.6', 'releases', 'seeds', 'peers', '1080p', 'magnet']) {
    assert.ok(!json.includes(forbidden), forbidden);
  }
});
