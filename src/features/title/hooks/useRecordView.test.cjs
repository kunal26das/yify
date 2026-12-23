const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, render, spy} = require('../../../core/ui/testing/kit.cjs');

const MOVIE = require('../../../server/fixtures/v2/title.movie.38698.json').title;
const SHOW_DETAILS = require('../../../server/fixtures/v2/title.tv.910001.json').show;

const SUMMARY_FIELDS = ['key', 'type', 'id', 'slug', 'title', 'originalTitle', 'year', 'releaseDate', 'overview', 'posterPath', 'backdropPath', 'rating', 'voteCount', 'genres', 'originalLanguage'];
const SHOW = {
  key: SHOW_DETAILS.key, type: 'tv', id: SHOW_DETAILS.id, slug: SHOW_DETAILS.slug, title: SHOW_DETAILS.title, originalTitle: SHOW_DETAILS.title,
  year: null, releaseDate: null, overview: '', posterPath: SHOW_DETAILS.thumbnailPath, backdropPath: null, rating: null, voteCount: null, genres: [], originalLanguage: '',
};

function summaryOf(details) {
  return Object.fromEntries(SUMMARY_FIELDS.map((field) => [field, details[field]]));
}

function snapshot(title) {
  const facts = {};
  if (title.backdropPath !== null) facts.backdropPath = title.backdropPath;
  if (title.rating !== null) facts.rating = title.rating;
  if (title.genres.length > 0) facts.genres = title.genres.map((genre) => genre.name);
  return {title: title.title, year: title.year, posterPath: title.posterPath, slug: title.slug, ...facts};
}

function setup(options = {}) {
  const kit = createKit();
  let preferences = {recentPaused: options.paused === true, trailerCaptions: false};
  const listeners = new Set();
  const store = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (patch) => {
      preferences = {...preferences, ...patch};
      for (const listener of [...listeners]) listener();
    },
  };
  const recordView = spy();
  const {useRecordView} = kit.load('src/features/title/hooks/useRecordView.ts', {
    '@/features/library/public/recent': {recordView},
    '@/features/settings/public/preferences': {usePreferences: (select) => React.useSyncExternalStore(store.subscribe, () => select(preferences))},
  });
  function Probe({titleKey, header}) {
    useRecordView(titleKey, header);
    return null;
  }
  const element = (titleKey, header) => React.createElement(Probe, {titleKey, header});
  return {recordView, store, element};
}

test('a title open records one view with the snapshot of the first header, even when the details replace the cached summary', () => {
  const {recordView, element} = setup();
  const view = render(element('movie:38698', null));
  assert.equal(recordView.calls.length, 0, 'nothing is recorded before a header exists');
  view.update(element('movie:38698', summaryOf(MOVIE)));
  view.update(element('movie:38698', MOVIE));
  view.update(element('movie:38698', {...MOVIE}));
  assert.deepEqual(recordView.calls, [['movie:38698', snapshot(MOVIE)]]);
});

test('nothing is recorded while Recent is paused, even when other preferences change', () => {
  const {recordView, store, element} = setup({paused: true});
  const view = render(element('movie:38698', null));
  view.update(element('movie:38698', MOVIE));
  assert.equal(recordView.calls.length, 0);
  act(() => store.set({trailerCaptions: true}));
  assert.equal(recordView.calls.length, 0);
});

test('turning pausing off records the open title once, and pausing again does not record it twice', () => {
  const {recordView, store, element} = setup({paused: true});
  render(element('movie:38698', MOVIE));
  assert.equal(recordView.calls.length, 0);
  act(() => store.set({recentPaused: false}));
  assert.deepEqual(recordView.calls, [['movie:38698', snapshot(MOVIE)]]);
  act(() => store.set({recentPaused: true}));
  act(() => store.set({recentPaused: false}));
  assert.equal(recordView.calls.length, 1);
});

test('another title, or opening the same title again, records a new view', () => {
  const {recordView, element} = setup();
  const view = render(element('movie:38698', MOVIE));
  view.update(element('tv:910001', SHOW));
  assert.deepEqual(recordView.calls, [['movie:38698', snapshot(MOVIE)], ['tv:910001', snapshot(SHOW)]]);
  view.unmount();
  render(element('movie:38698', MOVIE));
  assert.deepEqual(recordView.calls.at(-1), ['movie:38698', snapshot(MOVIE)]);
  assert.equal(recordView.calls.length, 3);
});
