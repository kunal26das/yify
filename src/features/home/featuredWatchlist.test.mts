import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TitleSummary} from '@/core/domain/title';
import type {ToggleResult} from '@/features/library/public/watchlist';
import {createKit, spy} from '../../core/ui/testing/kit.mts';

type FeaturedTitle = Pick<TitleSummary, 'key' | 'type' | 'id' | 'title' | 'year' | 'posterPath' | 'backdropPath' | 'rating' | 'genres' | 'slug'>;

const HERO: FeaturedTitle = {key: 'movie:171802', type: 'movie', id: 171802, title: 'Blade Runner 2099', year: 2026, posterPath: '/poster.jpg', backdropPath: '/backdrop.jpg', rating: 7.4, genres: [{name: 'Science Fiction', slug: 'sci-fi'}], slug: 'blade-runner-2099'};

function load(result: ToggleResult) {
  const kit = createKit();
  const showSnackbar = spy();
  const track = spy();
  const toggleWatchlist = spy(() => result);
  const {toggleFeaturedWatchlist} = kit.load<typeof import('@/features/home/featuredWatchlist')>('src/features/home/featuredWatchlist.ts', {
    '@/core/platform/telemetry/events': {track, contentId: (type: string, id: number) => `${type}:${id}`},
    '@/core/ui/components/SnackbarHost': {showSnackbar, UNDO_LABEL: 'Undo'},
    '@/features/library/public/watchlist': {toggleWatchlist, removeFromWatchlist: spy(() => null), restoreWatchlistEntry: spy()},
  });
  return {toggleFeaturedWatchlist, showSnackbar, track, toggleWatchlist};
}

test('a full watchlist leaves the one limit message to the library and tracks nothing', () => {
  const full = load('full');
  full.toggleFeaturedWatchlist(HERO as TitleSummary, false);
  assert.deepEqual(full.toggleWatchlist.calls, [['movie:171802', {title: 'Blade Runner 2099', year: 2026, posterPath: '/poster.jpg', slug: 'blade-runner-2099', backdropPath: '/backdrop.jpg', rating: 7.4, genres: ['Science Fiction']}]]);
  assert.deepEqual(full.showSnackbar.calls, []);
  assert.deepEqual(full.track.calls, []);
  const added = load('added');
  added.toggleFeaturedWatchlist(HERO as TitleSummary, false);
  assert.deepEqual(added.showSnackbar.calls.map(([request]) => request.duration), ['short']);
  assert.deepEqual(added.track.calls.map(([event]) => event.name), ['watchlist_add']);
});
