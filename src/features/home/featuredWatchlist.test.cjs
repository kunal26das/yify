const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createKit, spy} = require('../../core/ui/testing/kit.cjs');

const HERO = {key: 'movie:171802', type: 'movie', id: 171802, title: 'Blade Runner 2099', year: 2026, posterPath: '/poster.jpg', backdropPath: '/backdrop.jpg', rating: 7.4, genres: [{name: 'Science Fiction', slug: 'sci-fi'}], slug: 'blade-runner-2099'};

function load(result) {
  const kit = createKit();
  const showSnackbar = spy();
  const track = spy();
  const toggleWatchlist = spy(() => result);
  const {toggleFeaturedWatchlist} = kit.load('src/features/home/featuredWatchlist.ts', {
    '@/core/platform/telemetry/events': {track, contentId: (type, id) => `${type}:${id}`},
    '@/core/ui/components/SnackbarHost': {showSnackbar, UNDO_LABEL: 'Undo'},
    '@/features/library/public/watchlist': {toggleWatchlist, removeFromWatchlist: spy(() => null), restoreWatchlistEntry: spy()},
  });
  return {toggleFeaturedWatchlist, showSnackbar, track, toggleWatchlist};
}

test('a full watchlist leaves the one limit message to the library and tracks nothing', () => {
  const full = load('full');
  full.toggleFeaturedWatchlist(HERO, false);
  assert.deepEqual(full.toggleWatchlist.calls, [['movie:171802', {title: 'Blade Runner 2099', year: 2026, posterPath: '/poster.jpg', slug: 'blade-runner-2099', backdropPath: '/backdrop.jpg', rating: 7.4, genres: ['Science Fiction']}]]);
  assert.deepEqual(full.showSnackbar.calls, []);
  assert.deepEqual(full.track.calls, []);
  const added = load('added');
  added.toggleFeaturedWatchlist(HERO, false);
  assert.deepEqual(added.showSnackbar.calls.map(([request]) => request.duration), ['short']);
  assert.deepEqual(added.track.calls.map(([event]) => event.name), ['watchlist_add']);
});
