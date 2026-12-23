import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME, PLUS_NAME} from './app';
import {
  HOME_DESCRIPTION, HOME_TITLE, isIndexableHost, MOVIE_NOT_FOUND, pageTitle, SHOW_NOT_FOUND, SHOW_UNAVAILABLE, showDocumentTitle, staticMetadata,
  staticPageTitle, titleDocumentTitle,
} from './seo';

test('document titles follow the metadata table', () => {
  assert.equal(pageTitle('Search'), `Search | ${APP_NAME}`);
  assert.equal(HOME_TITLE, `${APP_NAME} — find where to watch movies and TV`);
  assert.equal(titleDocumentTitle({type: 'movie', title: 'The Matrix', year: 1999}), `The Matrix (1999) — trailer, cast & where to watch | ${APP_NAME}`);
  assert.equal(titleDocumentTitle({type: 'movie', title: 'Untitled', year: null}), `Untitled — trailer, cast & where to watch | ${APP_NAME}`);
  assert.equal(titleDocumentTitle({type: 'tv', title: 'Dark', year: 2017}), `Dark (TV series 2017) — where to watch | ${APP_NAME}`);
  assert.equal(titleDocumentTitle({type: 'tv', title: 'Pilot', year: null}), `Pilot (TV series) — where to watch | ${APP_NAME}`);
  assert.equal(showDocumentTitle('Lantern Street'), `Lantern Street (TV series) — where to watch | ${APP_NAME}`);
  assert.equal(showDocumentTitle(null), `TV show | ${APP_NAME}`);
  assert.equal(staticPageTitle('browse'), `Browse defaults | ${APP_NAME}`);
  assert.equal(staticPageTitle('plus'), `${PLUS_NAME} | ${APP_NAME}`);
  assert.equal(staticPageTitle('home'), HOME_TITLE);
});

test('a missing show reads as v1 did, with the title v1 gave every series page', () => {
  assert.deepEqual(SHOW_NOT_FOUND, {
    documentTitle: `Series — ${APP_NAME}`,
    heading: 'Series not found',
    body: 'This series is not listed in the catalog. Browse other shows or try again.',
    browse: 'Browse shows',
    retry: 'Try again',
  });
});

test('a show whose scan failed reads as v1 did, with its curly apostrophes, Try again and Browse shows', () => {
  assert.deepEqual(SHOW_UNAVAILABLE, {
    documentTitle: `Series — ${APP_NAME}`,
    heading: 'Series information couldn\u2019t load',
    body: 'We couldn\u2019t check this series right now. Check your connection and try again.',
    browse: 'Browse shows',
    retry: 'Try again',
    retryLabel: 'Retry series information',
  });
});

test('a missing movie reads as v1 did, under the bare app name v1 gave a movie page without details', () => {
  assert.deepEqual(MOVIE_NOT_FOUND, {
    documentTitle: 'Yify',
    heading: 'Couldn\u0027t load this movie',
    body: 'This movie is no longer available in the catalog.',
    retry: 'Try again',
    home: 'Go to Home',
  });
  assert.equal(MOVIE_NOT_FOUND.documentTitle, APP_NAME);
});

test('only the production host is indexable', () => {
  assert.equal(isIndexableHost(null), true);
  assert.equal(isIndexableHost('yify.expo.app'), true);
  assert.equal(isIndexableHost('YIFY.EXPO.APP'), true);
  assert.equal(isIndexableHost('yify.expo.app, proxy.example'), true);
  assert.equal(isIndexableHost('yify--v2.expo.app'), false);
  assert.equal(isIndexableHost('localhost:8081'), false);
});

test('home metadata is canonical and shareable, and app pages are never indexed', () => {
  const home = staticMetadata('home', 'yify.expo.app');
  assert.equal(home.title, HOME_TITLE);
  assert.equal(home.description, HOME_DESCRIPTION);
  assert.equal(home.robots, undefined);
  assert.deepEqual(home.alternates, {canonical: 'https://yify.expo.app/'});
  assert.deepEqual(home.openGraph?.images, [{url: 'https://yify.expo.app/og-card.png'}]);
  assert.equal(home.twitter?.card, 'summary_large_image');
  assert.deepEqual(staticMetadata('home', 'yify--v2.expo.app').robots, {index: false, follow: false});
  assert.deepEqual(staticMetadata('search', null), {title: `Search | ${APP_NAME}`, robots: {index: false, follow: true}});
  assert.deepEqual(staticMetadata('shows', null), {title: `Shows | ${APP_NAME}`, robots: {index: false, follow: true}});
  assert.deepEqual(staticMetadata('recent', 'yify--v2.expo.app'), {title: `Recently viewed | ${APP_NAME}`, robots: {index: false, follow: false}});
});

test('the anime page is noindex,nofollow on every host, as v1 had it', () => {
  assert.deepEqual(staticMetadata('anime', 'yify.expo.app'), {title: `Anime | ${APP_NAME}`, robots: {index: false, follow: false}});
  assert.deepEqual(staticMetadata('anime', null).robots, {index: false, follow: false});
  assert.deepEqual(staticMetadata('anime', 'yify--v2.expo.app').robots, {index: false, follow: false});
});
