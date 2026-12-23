import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME, PLUS_NAME} from './app';
import {
  HOME_DESCRIPTION, HOME_TITLE, MOVIE_NOT_FOUND, pageTitle, SHARE_DESCRIPTION, SHARE_TITLE, SHOW_NOT_FOUND, SHOW_UNAVAILABLE, staticMetadata,
  staticPageTitle, TEMPLATE_PAGE_NAMES, templateMetadata, titleDocumentTitle,
} from './seo';

test('document titles follow the metadata table', () => {
  assert.equal(pageTitle('Search'), `Search | ${APP_NAME}`);
  assert.equal(HOME_TITLE, `${APP_NAME} — find where to watch movies and TV`);
  assert.equal(titleDocumentTitle({type: 'movie', title: 'The Matrix', year: 1999}), `The Matrix (1999) — trailer, cast & where to watch | ${APP_NAME}`);
  assert.equal(titleDocumentTitle({type: 'movie', title: 'Untitled', year: null}), `Untitled — trailer, cast & where to watch | ${APP_NAME}`);
  assert.equal(titleDocumentTitle({type: 'tv', title: 'Dark', year: 2017}), `Dark (TV series 2017) — where to watch | ${APP_NAME}`);
  assert.equal(titleDocumentTitle({type: 'tv', title: 'Pilot', year: null}), `Pilot (TV series) — where to watch | ${APP_NAME}`);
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

test('home metadata is canonical and shareable, and app pages are never indexed', () => {
  const home = staticMetadata('home');
  assert.equal(home.title, HOME_TITLE);
  assert.equal(home.description, HOME_DESCRIPTION);
  assert.equal(home.robots, undefined);
  assert.deepEqual(home.alternates, {canonical: 'https://yify.expo.app/'});
  assert.deepEqual(home.openGraph?.images, [{url: 'https://yify.expo.app/og-card.png'}]);
  assert.equal(home.twitter?.card, 'summary_large_image');
  assert.deepEqual(staticMetadata('search'), {title: `Search | ${APP_NAME}`, robots: {index: false, follow: true}});
  assert.deepEqual(staticMetadata('shows'), {title: `Shows | ${APP_NAME}`, robots: {index: false, follow: true}});
  assert.deepEqual(staticMetadata('recent'), {title: `Recently viewed | ${APP_NAME}`, robots: {index: false, follow: true}});
});

test('the anime page is noindex,nofollow, as v1 had it', () => {
  assert.deepEqual(staticMetadata('anime'), {title: `Anime | ${APP_NAME}`, robots: {index: false, follow: false}});
});

test('the title, season and legacy templates carry v1\'s generic share card under their own title, noindex,nofollow and without a canonical', () => {
  assert.equal(SHARE_TITLE, `${APP_NAME} — Movie Discovery App for the Web`);
  assert.equal(SHARE_DESCRIPTION, 'Discover popular and newly added movies, explore trailers and ratings, and find where to watch. Keep your favorites in a personal watchlist.');
  assert.deepEqual(TEMPLATE_PAGE_NAMES, {movie: 'Movie', tv: 'TV series', season: 'Season', legacy: 'Opening link'});
  for (const page of ['movie', 'tv', 'season', 'legacy'] as const) {
    assert.deepEqual(templateMetadata(page), {
      title: `${TEMPLATE_PAGE_NAMES[page]} | ${APP_NAME}`,
      description: SHARE_DESCRIPTION,
      robots: {index: false, follow: false},
      openGraph: {
        title: SHARE_TITLE,
        description: SHARE_DESCRIPTION,
        siteName: APP_NAME,
        type: 'website',
        images: [{url: 'https://yify.expo.app/og-card.png', width: 1200, height: 630, alt: `${APP_NAME} — movie discovery app`}],
      },
      twitter: {card: 'summary_large_image', title: SHARE_TITLE, description: SHARE_DESCRIPTION, images: ['https://yify.expo.app/og-card.png']},
    }, page);
  }
});
