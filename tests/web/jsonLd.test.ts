import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PersonKey} from '@/core/domain/keys';
import type {CastCredit, MovieDetails, TvDetails} from '@/core/domain/title';
import {fixtureMovie, fixturePerson, fixtureTv} from '@/server/fixtures/titles';
import {ACTOR_LIMIT, isoDuration, personJsonLd, serializeJsonLd, titleJsonLd} from '@/server/seo/jsonLd';

function movie(overrides: Partial<MovieDetails> = {}): MovieDetails {
  const base = fixtureMovie(603, null);
  assert.ok(base);
  return {...base, ...overrides};
}

function show(overrides: Partial<TvDetails> = {}): TvDetails {
  const base = fixtureTv(1399, null);
  assert.ok(base);
  return {...base, ...overrides};
}

function credit(index: number): CastCredit {
  return {personKey: `person:${index}` as PersonKey, personId: index, slug: `actor-${index}`, name: `Actor ${index}`, character: 'Role', profilePath: null, episodeCount: null};
}

test('JSON-LD escapes < so a title or overview can never close the script element', () => {
  const json = titleJsonLd(movie({title: 'The </script><script>alert(1)</script> Movie', overview: 'a <b> c'}));
  assert.ok(!json.includes('<'));
  assert.ok(json.includes('\\u003c/script>'));
  assert.equal(JSON.parse(json).name, 'The </script><script>alert(1)</script> Movie');
  assert.equal(serializeJsonLd({name: '<'}), '{"name":"\\u003c"}');
});

test('a movie carries the C3.2 fields, at most five actors and a YouTube trailer with its upload date', () => {
  const data = JSON.parse(titleJsonLd(movie({cast: Array.from({length: 8}, (_, index) => credit(index + 1))})));
  assert.equal(data['@context'], 'https://schema.org');
  assert.equal(data['@type'], 'Movie');
  assert.equal(data.name, 'The Matrix');
  assert.equal(data.url, 'https://yify.expo.app/title/movie/603-the-matrix');
  assert.equal(data.image, 'https://image.tmdb.org/t/p/w780/dXNAPwY7VrqMAo51EKhhCJfaGb5.jpg');
  assert.equal(data.datePublished, '1999-03-31');
  assert.equal(data.duration, 'PT2H16M');
  assert.deepEqual(data.genre, ['Action', 'Science Fiction']);
  assert.deepEqual(data.director, [{'@type': 'Person', 'name': 'Lana Wachowski'}, {'@type': 'Person', 'name': 'Lilly Wachowski'}]);
  assert.equal(ACTOR_LIMIT, 5);
  assert.equal(data.actor.length, 5);
  assert.deepEqual(data.actor[0], {'@type': 'Person', 'name': 'Actor 1', 'url': 'https://yify.expo.app/person/1-actor-1'});
  assert.deepEqual(data.trailer, {
    '@type': 'VideoObject',
    'name': 'Official 25th Anniversary Trailer #3',
    'embedUrl': 'https://www.youtube-nocookie.com/embed/FVI84Dfx2-I',
    'thumbnailUrl': 'https://i.ytimg.com/vi/FVI84Dfx2-I/hqdefault.jpg',
    'uploadDate': '2024-09-17T17:49:33.000Z',
  });
});

test('an actor without a person link is named without a URL', () => {
  const unlinked: CastCredit = {personKey: null, personId: null, slug: '', name: 'Carrie-Anne Moss', character: 'Trinity', profilePath: null, episodeCount: null};
  const data = JSON.parse(titleJsonLd(movie({cast: [credit(1), unlinked]})));
  assert.deepEqual(data.actor, [
    {'@type': 'Person', 'name': 'Actor 1', 'url': 'https://yify.expo.app/person/1-actor-1'},
    {'@type': 'Person', 'name': 'Carrie-Anne Moss'},
  ]);
});

test('the trailer is left out without a valid YouTube key or a publish date', () => {
  const trailer = movie().trailer;
  assert.ok(trailer);
  assert.equal(JSON.parse(titleJsonLd(movie({trailer: {...trailer, publishedAt: null}}))).trailer, undefined);
  assert.equal(JSON.parse(titleJsonLd(movie({trailer: {...trailer, key: 'not a key'}}))).trailer, undefined);
  assert.equal(JSON.parse(titleJsonLd(movie({trailer: null}))).trailer, undefined);
  assert.equal(JSON.parse(titleJsonLd(movie({runtimeMinutes: null, cast: [], genres: []}))).duration, undefined);
  assert.equal(isoDuration(60), 'PT1H');
  assert.equal(isoDuration(45), 'PT45M');
  assert.equal(isoDuration(0), undefined);
});

test('a TV series carries its start date and season count, and a person links to IMDb', () => {
  const tv = JSON.parse(titleJsonLd(show()));
  assert.equal(tv['@type'], 'TVSeries');
  assert.equal(tv.url, 'https://yify.expo.app/title/tv/1399-game-of-thrones');
  assert.equal(tv.startDate, '2011-04-17');
  assert.equal(tv.numberOfSeasons, 8);
  assert.equal(tv.actor.length, ACTOR_LIMIT);
  assert.equal(tv.director, undefined);
  assert.equal(tv.trailer.embedUrl, 'https://www.youtube-nocookie.com/embed/KPLWWIOCOOQ');
  const keanu = fixturePerson(6384);
  assert.ok(keanu);
  const person = JSON.parse(personJsonLd(keanu));
  assert.deepEqual(person, {
    '@context': 'https://schema.org',
    '@type': 'Person',
    'name': 'Keanu Reeves',
    'url': 'https://yify.expo.app/person/6384-keanu-reeves',
    'image': 'https://image.tmdb.org/t/p/h632/8RZLOyYGsoRe9p44q3xin9QkMHv.jpg',
    'birthDate': '1964-09-02',
    'birthPlace': 'Beirut, Lebanon',
    'sameAs': ['https://www.imdb.com/name/nm0000206/'],
  });
  assert.equal(JSON.parse(personJsonLd({...keanu, imdbId: 'javascript:alert(1)'})).sameAs, undefined);
});

test('no JSON-LD ever claims an aggregate rating', () => {
  const keanu = fixturePerson(6384);
  assert.ok(keanu);
  for (const json of [titleJsonLd(movie()), titleJsonLd(show()), personJsonLd(keanu)]) {
    assert.ok(!json.includes('aggregateRating'));
    assert.ok(!json.includes('ratingValue'));
  }
});
