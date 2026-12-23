const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, createKit, render, spy} = require('../../../core/ui/testing/kit.cjs');

const MOVIE = require('../../../server/fixtures/v2/title.movie.38698.json').title;

function setup() {
  const kit = createKit();
  const backfillSnapshot = spy();
  const {useLibraryBackfill} = kit.load('src/features/title/hooks/useLibraryBackfill.ts', {
    '@/features/library/public/backfill': {backfillSnapshot},
  });
  function Probe({titleKey, header}) {
    useLibraryBackfill(titleKey, header);
    return null;
  }
  return {backfillSnapshot, element: (titleKey, header) => React.createElement(Probe, {titleKey, header})};
}

test('a viewed title hands its snapshot, with backdrop, rating and genre names, to the library backfill', () => {
  const {backfillSnapshot, element} = setup();
  const view = render(element('movie:38698', null));
  assert.equal(backfillSnapshot.calls.length, 0);
  view.update(element('movie:38698', MOVIE));
  assert.deepEqual(backfillSnapshot.calls, [['movie:38698', {
    title: MOVIE.title, year: MOVIE.year, posterPath: MOVIE.posterPath, slug: MOVIE.slug,
    backdropPath: MOVIE.backdropPath, rating: MOVIE.rating, genres: MOVIE.genres.map((genre) => genre.name),
  }]]);
  view.update(element('movie:38698', MOVIE));
  assert.equal(backfillSnapshot.calls.length, 1);
  view.update(element('movie:38698', {...MOVIE, rating: 7.1}));
  assert.equal(backfillSnapshot.calls.length, 2);
  assert.equal(backfillSnapshot.calls[1][1].rating, 7.1);
});

test('the backfill makes no request of its own: it only reads the header the page already has', () => {
  const {backfillSnapshot, element} = setup();
  const originalFetch = globalThis.fetch;
  const fetches = [];
  globalThis.fetch = (...args) => {
    fetches.push(args);
    return Promise.reject(new Error('unexpected request'));
  };
  try {
    render(element('movie:38698', MOVIE));
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(backfillSnapshot.calls.length, 1);
  assert.deepEqual(fetches, []);
});
