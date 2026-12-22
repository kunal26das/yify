import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import {OG_IMAGE_URL, personDocumentTitle, titleDocumentTitle} from '@/core/config/seo';
import type {MovieDetails, TvDetails} from '@/core/domain/title';
import {fixtureMovie, fixturePerson, fixtureTv} from '@/server/fixtures/titles';
import {
  canonicalTitlePath,
  cutDescription,
  DESCRIPTION_LIMIT,
  personPageMetadata,
  titlePageMetadata,
  titlePath,
} from '@/server/seo/metadata';
import {publicHost} from '@/server/seo/page';
import {personMetadata} from '@/server/seo/personPage';
import {titleMetadata} from '@/server/seo/titlePage';

process.env.YIFY_API_FIXTURES = '1';

const HOST = 'yify.expo.app';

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

function documentRequest(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`https://yify-v2-abc123.expo.app${path}`, {headers: {accept: 'text/html', ...headers}});
}

test('title and person titles follow the C3.2 table and match the client document titles', () => {
  assert.equal(titlePageMetadata(movie(), HOST).title, `The Matrix (1999) — trailer, cast & where to watch | ${APP_NAME}`);
  assert.equal(titlePageMetadata(movie({year: null}), HOST).title, `The Matrix — trailer, cast & where to watch | ${APP_NAME}`);
  assert.equal(titlePageMetadata(show(), HOST).title, `Game of Thrones (TV series 2011) — trailer & where to watch | ${APP_NAME}`);
  assert.equal(titlePageMetadata(show({year: null}), HOST).title, `Game of Thrones (TV series) — trailer & where to watch | ${APP_NAME}`);
  const person = fixturePerson(6384);
  assert.ok(person);
  assert.equal(personPageMetadata(person, HOST).title, `Keanu Reeves — movies and TV shows | ${APP_NAME}`);
  assert.equal(titlePageMetadata(movie(), HOST).title, titleDocumentTitle({type: 'movie', title: 'The Matrix', year: 1999}));
  assert.equal(personPageMetadata(person, HOST).title, personDocumentTitle('Keanu Reeves'));
});

test('descriptions are cut at a word boundary to at most 155 characters plus an ellipsis, with fallbacks', () => {
  const overview = movie().overview;
  const description = titlePageMetadata(movie(), HOST).description;
  assert.ok(typeof description === 'string');
  assert.ok(overview.length > DESCRIPTION_LIMIT);
  assert.ok(description.endsWith('…'));
  assert.ok(Array.from(description).length <= DESCRIPTION_LIMIT + 1);
  const kept = description.slice(0, -1);
  assert.ok(overview.startsWith(kept));
  assert.match(overview.slice(kept.length), /^[\s,.;:!?–—-]/);
  assert.equal(cutDescription('Short and   spaced\noverview.'), 'Short and spaced overview.');
  assert.equal(cutDescription('x'.repeat(200)), `${'x'.repeat(DESCRIPTION_LIMIT)}…`);
  assert.equal(titlePageMetadata(movie({overview: '  '}), HOST).description, 'Watch the The Matrix trailer, see the cast and find where to stream it.');
  const person = fixturePerson(6384);
  assert.ok(person);
  assert.equal(personPageMetadata({...person, biography: ''}, HOST).description, "See Keanu Reeves's movies and TV shows, with trailers and where to watch.");
  assert.ok(Array.from(personPageMetadata(person, HOST).description ?? '').length <= DESCRIPTION_LIMIT + 1);
});

test('the canonical URL, Open Graph and Twitter fields use the slug and the production origin', () => {
  const metadata = titlePageMetadata(movie(), HOST);
  assert.deepEqual(metadata.alternates, {canonical: 'https://yify.expo.app/title/movie/603-the-matrix'});
  assert.equal(metadata.openGraph?.url, 'https://yify.expo.app/title/movie/603-the-matrix');
  assert.equal(metadata.openGraph?.type, 'video.movie');
  assert.equal(metadata.openGraph?.siteName, APP_NAME);
  assert.equal(metadata.twitter?.card, 'summary_large_image');
  assert.equal(titlePageMetadata(show(), HOST).openGraph?.type, 'video.tv_show');
  assert.equal(titlePageMetadata(show(), HOST).alternates?.canonical, 'https://yify.expo.app/title/tv/1399-game-of-thrones');
  const person = fixturePerson(6384);
  assert.ok(person);
  assert.equal(personPageMetadata(person, HOST).openGraph?.type, 'profile');
  assert.equal(personPageMetadata(person, HOST).alternates?.canonical, 'https://yify.expo.app/person/6384-keanu-reeves');
  assert.equal(canonicalTitlePath(movie({slug: ''})), '/title/movie/603');
  assert.equal(titlePath('movie', 129, 'Spirited Away & Friends'), '/title/movie/129-spirited-away-and-friends');
});

test('the share image falls back from the w1280 backdrop to the w780 poster to the site card', () => {
  const images = (details: MovieDetails) => {
    const metadata = titlePageMetadata(details, HOST);
    return {og: metadata.openGraph?.images, twitter: metadata.twitter?.images};
  };
  assert.deepEqual(images(movie()), {
    og: [{url: 'https://image.tmdb.org/t/p/w1280/tlm8UkiQsitc8rSuIAscQDCnP8d.jpg'}],
    twitter: ['https://image.tmdb.org/t/p/w1280/tlm8UkiQsitc8rSuIAscQDCnP8d.jpg'],
  });
  assert.deepEqual(images(movie({backdropPath: null})).og, [{url: 'https://image.tmdb.org/t/p/w780/dXNAPwY7VrqMAo51EKhhCJfaGb5.jpg'}]);
  assert.deepEqual(images(movie({backdropPath: null, posterPath: null})).og, [{url: OG_IMAGE_URL}]);
  assert.deepEqual(images(movie({backdropPath: '/../../evil.svg', posterPath: null})).og, [{url: OG_IMAGE_URL}]);
  assert.equal(OG_IMAGE_URL, 'https://yify.expo.app/og-card.png');
  const person = fixturePerson(6384);
  assert.ok(person);
  assert.deepEqual(personPageMetadata(person, HOST).openGraph?.images, [{url: 'https://image.tmdb.org/t/p/h632/8RZLOyYGsoRe9p44q3xin9QkMHv.jpg'}]);
  assert.deepEqual(personPageMetadata({...person, profilePath: null}, HOST).openGraph?.images, [{url: OG_IMAGE_URL}]);
});

test('noindex is decided by X-Forwarded-Host, never by the deployment URL', async () => {
  assert.equal(publicHost(undefined), HOST);
  assert.equal(publicHost(documentRequest('/title/movie/603-the-matrix')), HOST);
  assert.equal(publicHost(documentRequest('/', {'x-forwarded-host': 'Yify--V2.expo.app, proxy.internal'})), 'yify--v2.expo.app');
  const production = await titleMetadata('movie', documentRequest('/title/movie/603-the-matrix'), {id: '603-the-matrix'});
  assert.equal(production?.robots, undefined);
  const forwarded = await titleMetadata('movie', documentRequest('/title/movie/603-the-matrix', {'x-forwarded-host': HOST}), {id: '603-the-matrix'});
  assert.equal(forwarded?.robots, undefined);
  const preview = await titleMetadata('movie', documentRequest('/title/movie/603-the-matrix', {'x-forwarded-host': 'yify--v2.expo.app'}), {id: '603-the-matrix'});
  assert.deepEqual(preview?.robots, {index: false, follow: false});
  assert.equal(preview?.alternates?.canonical, 'https://yify.expo.app/title/movie/603-the-matrix');
  const person = await personMetadata(documentRequest('/person/6384-keanu-reeves', {'x-forwarded-host': 'example.com'}), {id: '6384-keanu-reeves'});
  assert.deepEqual(person?.robots, {index: false, follow: false});
});

test('a document request whose Accept merely lists application/json still gets the full head', async () => {
  const accept = {accept: 'application/json, text/plain, */*'};
  const movie = await titleMetadata('movie', documentRequest('/title/movie/603-the-matrix', accept), {id: '603-the-matrix'});
  assert.equal(movie.title, `The Matrix (1999) — trailer, cast & where to watch | ${APP_NAME}`);
  assert.deepEqual(movie.alternates, {canonical: 'https://yify.expo.app/title/movie/603-the-matrix'});
  assert.deepEqual(movie.openGraph?.images, [{url: 'https://image.tmdb.org/t/p/w1280/tlm8UkiQsitc8rSuIAscQDCnP8d.jpg'}]);
  assert.equal(movie.robots, undefined);
  const person = await personMetadata(documentRequest('/person/6384-keanu-reeves', accept), {id: '6384-keanu-reeves'});
  assert.equal(person.title, `Keanu Reeves — movies and TV shows | ${APP_NAME}`);
  assert.equal(person.alternates?.canonical, 'https://yify.expo.app/person/6384-keanu-reeves');
});

test('metadata never short-circuits, because only a document render runs it', async () => {
  const exact = {accept: 'application/json'};
  const tv = await titleMetadata('tv', documentRequest('/title/tv/1399-game-of-thrones', exact), {id: '1399-game-of-thrones'});
  assert.equal(tv.title, `Game of Thrones (TV series 2011) — trailer & where to watch | ${APP_NAME}`);
  assert.equal(tv.alternates?.canonical, 'https://yify.expo.app/title/tv/1399-game-of-thrones');
  const person = await personMetadata(documentRequest('/person/6384-keanu-reeves', exact), {id: '6384-keanu-reeves'});
  assert.equal(person.openGraph?.type, 'profile');
});
