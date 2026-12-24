import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {MovieTitleResponse} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import type {TitleSnapshot} from '@/core/domain/library';
import type {TitleSummary} from '@/core/domain/title';
import {React, createKit, render, spy} from '../../../core/ui/testing/kit.mts';
import movieResponse from '../../../server/fixtures/v2/title.movie.38698.json' with {type: 'json'};

const MOVIE = (movieResponse as MovieTitleResponse).title;

function setup() {
  const kit = createKit();
  const backfillSnapshot = spy();
  const {useLibraryBackfill} = kit.load<typeof import('@/features/title/hooks/useLibraryBackfill')>('src/features/title/hooks/useLibraryBackfill.ts', {
    '@/features/library/public/backfill': {backfillSnapshot},
  });
  function Probe({titleKey, header}: {titleKey: TitleKey; header: TitleSummary | null}) {
    useLibraryBackfill(titleKey, header);
    return null;
  }
  return {backfillSnapshot, element: (titleKey: TitleKey, header: TitleSummary | null) => React.createElement(Probe, {titleKey, header})};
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
  assert.equal((backfillSnapshot.calls[1][1] as TitleSnapshot).rating, 7.1);
});

test('the backfill makes no request of its own: it only reads the header the page already has', () => {
  const {backfillSnapshot, element} = setup();
  const originalFetch = globalThis.fetch;
  const fetches: unknown[][] = [];
  globalThis.fetch = (...args: unknown[]) => {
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
