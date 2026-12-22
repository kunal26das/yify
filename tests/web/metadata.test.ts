import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import {OG_IMAGE_URL, showDocumentTitle, titleDocumentTitle} from '@/core/config/seo';
import type {MovieTitle} from '@/core/domain/catalog';
import {fixtureMovie, fixtureShow} from '@/server/fixtures/catalog';
import {
  canonicalMoviePath,
  cutDescription,
  DESCRIPTION_LIMIT,
  moviePageMetadata,
  moviePath,
  NOINDEX,
  showPageMetadata,
  showPath,
} from '@/server/seo/metadata';
import {movieMetadata, showMetadata} from '@/server/seo/titlePage';

process.env.YIFY_API_FIXTURES = '1';

const CANONICAL = 'https://yify.expo.app/title/movie/38698-the-matrix-resurrections';
const POSTER = 'https://yts.pw/assets/images/movies/the_matrix_resurrections_2021/large-cover.jpg';

function movie(overrides: Partial<MovieTitle> = {}): MovieTitle {
  const base = fixtureMovie(38698)?.title;
  assert.ok(base);
  return {...base, ...overrides};
}

function documentRequest(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`https://yify-v2-abc123.expo.app${path}`, {headers: {accept: 'text/html', ...headers}});
}

test('movie and show titles follow the document title table and match the client document titles', () => {
  assert.equal(moviePageMetadata(movie()).title, `The Matrix Resurrections (2021) — trailer, cast & where to watch | ${APP_NAME}`);
  assert.equal(moviePageMetadata(movie({year: null})).title, `The Matrix Resurrections — trailer, cast & where to watch | ${APP_NAME}`);
  assert.equal(moviePageMetadata(movie()).title, titleDocumentTitle({type: 'movie', title: 'The Matrix Resurrections', year: 2021}));
  const show = fixtureShow(910001)?.show ?? null;
  assert.ok(show);
  assert.equal(showPageMetadata(910001, show).title, `Lantern Street (TV series) — trailer & where to watch | ${APP_NAME}`);
  assert.equal(showPageMetadata(910001, show).title, showDocumentTitle('Lantern Street'));
  assert.equal(showPageMetadata(1, null).title, `TV show | ${APP_NAME}`);
});

test('descriptions are the synopsis cut at a word boundary to at most 155 characters plus an ellipsis, with a fallback', () => {
  const overview = movie().overview;
  const description = moviePageMetadata(movie()).description;
  assert.ok(typeof description === 'string');
  assert.ok(overview.length > DESCRIPTION_LIMIT);
  assert.ok(description.endsWith('…'));
  assert.ok(Array.from(description).length <= DESCRIPTION_LIMIT + 1);
  const kept = description.slice(0, -1);
  assert.ok(overview.startsWith(kept));
  assert.match(overview.slice(kept.length), /^[\s,.;:!?–—-]/);
  assert.equal(cutDescription('Short and   spaced\noverview.'), 'Short and spaced overview.');
  assert.equal(cutDescription('x'.repeat(200)), `${'x'.repeat(DESCRIPTION_LIMIT)}…`);
  assert.equal(moviePageMetadata(movie({overview: '  '})).description, 'Watch the The Matrix Resurrections trailer, see the cast and find where to stream it.');
});

test('a movie page is noindex, with the slug canonical, Open Graph and Twitter fields on the production origin', () => {
  const metadata = moviePageMetadata(movie());
  assert.deepEqual(metadata.robots, {index: false, follow: false});
  assert.deepEqual(metadata.robots, NOINDEX);
  assert.deepEqual(metadata.alternates, {canonical: CANONICAL});
  assert.equal(metadata.openGraph?.url, CANONICAL);
  assert.equal(metadata.openGraph?.type, 'video.movie');
  assert.equal(metadata.openGraph?.siteName, APP_NAME);
  assert.equal(metadata.openGraph?.title, metadata.title);
  assert.equal(metadata.twitter?.card, 'summary_large_image');
  assert.equal(canonicalMoviePath(movie({slug: ''})), '/title/movie/38698');
  assert.equal(moviePath(129, 'Spirited Away & Friends'), '/title/movie/129-spirited-away-and-friends');
  assert.equal(showPath(69658), '/title/tv/69658');
});

test('the share image is the poster, falling back to the backdrop and then the site card, and never an unsafe URL', () => {
  const images = (title: MovieTitle) => {
    const metadata = moviePageMetadata(title);
    return {og: metadata.openGraph?.images, twitter: metadata.twitter?.images};
  };
  assert.deepEqual(images(movie()), {og: [{url: POSTER}], twitter: [POSTER]});
  assert.deepEqual(images(movie({posterLargePath: null})).og, [{url: 'https://yts.pw/assets/images/movies/the_matrix_resurrections_2021/medium-cover.jpg'}]);
  assert.deepEqual(images(movie({posterLargePath: null, posterPath: null})).og, [{url: 'https://yts.pw/assets/images/movies/the_matrix_resurrections_2021/background.jpg'}]);
  assert.deepEqual(images(movie({posterLargePath: null, posterPath: null, backdropPath: null})).og, [{url: OG_IMAGE_URL}]);
  assert.deepEqual(images(movie({posterLargePath: '/../../evil.svg', posterPath: 'http://example.com/poster.jpg', backdropPath: null})).og, [{url: OG_IMAGE_URL}]);
  assert.equal(OG_IMAGE_URL, 'https://yify.expo.app/og-card.png');
});

test('a show page carries only its title, description, canonical and noindex', () => {
  const show = fixtureShow(910001)?.show ?? null;
  const metadata = showPageMetadata(910001, show);
  assert.deepEqual(Object.keys(metadata).sort(), ['alternates', 'description', 'robots', 'title']);
  assert.deepEqual(metadata.robots, NOINDEX);
  assert.deepEqual(metadata.alternates, {canonical: 'https://yify.expo.app/title/tv/910001'});
  assert.equal(metadata.description, 'See the latest episodes of Lantern Street and where to watch it.');
  assert.equal(showPageMetadata(1, null).description, 'See the latest episodes and where to watch this show.');
});

test('every host gets noindex on movie and show pages, the production host included', async () => {
  for (const headers of [{}, {'x-forwarded-host': 'yify.expo.app'}, {'x-forwarded-host': 'yify--v2.expo.app'}]) {
    const movieHead = await movieMetadata(documentRequest('/title/movie/38698-the-matrix-resurrections', headers), {id: '38698-the-matrix-resurrections'});
    assert.deepEqual(movieHead.robots, NOINDEX);
    assert.equal(movieHead.alternates?.canonical, CANONICAL);
    const showHead = await showMetadata(documentRequest('/title/tv/910001', headers), {id: '910001'});
    assert.deepEqual(showHead.robots, NOINDEX);
  }
});

test('metadata never short-circuits on the Accept header, because only a document render runs it', async () => {
  for (const accept of ['application/json', 'application/json, text/plain, */*']) {
    const movieHead = await movieMetadata(documentRequest('/title/movie/38698-the-matrix-resurrections', {accept}), {id: '38698-the-matrix-resurrections'});
    assert.equal(movieHead.title, `The Matrix Resurrections (2021) — trailer, cast & where to watch | ${APP_NAME}`);
    assert.deepEqual(movieHead.openGraph?.images, [{url: POSTER}]);
    const showHead = await showMetadata(documentRequest('/title/tv/910001-lantern-street', {accept}), {id: '910001-lantern-street'});
    assert.equal(showHead.title, showDocumentTitle('Lantern Street'));
    assert.equal(showHead.alternates?.canonical, 'https://yify.expo.app/title/tv/910001');
  }
});
