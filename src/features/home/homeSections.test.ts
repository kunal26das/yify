import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import type {CatalogFilters} from '@/core/domain/catalog';
import {CATALOG_PAGE_SIZE, DEFAULT_CATALOG_FILTERS} from '@/core/domain/catalog';
import {DISCOVER_SHELVES, HOME_SECTIONS, HOME_SHELVES, LIBRARY_HREF, shelfHref, SHOWS_HREF} from './homeSections';

interface V1Query {
  quality?: string;
  genre?: string;
  minimum_rating?: number;
  sort_by?: string;
  order_by?: string;
}

interface V1Shelf {
  key: string;
  title: string;
  subtitle?: string;
  variant: 'standard' | 'ranked' | 'landscape';
  limit: number;
  query: V1Query;
  markNew?: boolean;
}

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const goldens = JSON.parse(readFileSync(join(ROOT, 'tests/contracts/v1-home/goldens.json'), 'utf8')) as {source: string; apiMaxLimit: number; shelves: V1Shelf[]};

function v1Filters(query: V1Query): CatalogFilters {
  return {
    genre: (query.genre ?? null) as CatalogFilters['genre'],
    quality: (query.quality ?? null) as CatalogFilters['quality'],
    minimumRating: query.minimum_rating ?? DEFAULT_CATALOG_FILTERS.minimumRating,
    sort: (query.sort_by ?? DEFAULT_CATALOG_FILTERS.sort) as CatalogFilters['sort'],
    order: (query.order_by ?? DEFAULT_CATALOG_FILTERS.order) as CatalogFilters['order'],
  };
}

test('the goldens come from v1-baseline homeShelves.ts', () => {
  assert.match(goldens.source, /^v1-baseline [0-9a-f]{12}$/);
  assert.equal(goldens.shelves.length, 20);
  assert.equal(goldens.apiMaxLimit, CATALOG_PAGE_SIZE);
});

test('every shelf matches v1 homeShelves.ts in order, copy, card style, size, query and New badge', () => {
  assert.deepEqual(HOME_SHELVES.map((shelf) => shelf.id), goldens.shelves.map((shelf) => shelf.key));
  assert.deepEqual(
    HOME_SHELVES.map((shelf) => ({title: shelf.title, subtitle: shelf.subtitle, variant: shelf.variant, size: shelf.size, filters: shelf.filters, markNew: shelf.markNew})),
    goldens.shelves.map((shelf) => ({
      title: shelf.title,
      subtitle: shelf.subtitle ?? null,
      variant: shelf.variant === 'standard' ? 'poster' : shelf.variant,
      size: shelf.limit,
      filters: v1Filters(shelf.query),
      markNew: shelf.markNew === true,
    })),
  );
});

test('the five first shelves come with /api/v2/home and the 15 genre rails load through discover', () => {
  assert.deepEqual(HOME_SHELVES.filter((shelf) => shelf.source === 'home').map((shelf) => shelf.id), ['just-added', 'top-10', 'uhd', 'top-rated', 'loved']);
  assert.equal(DISCOVER_SHELVES.length, 15);
  assert.ok(DISCOVER_SHELVES.every((shelf) => shelf.id === `genre-${shelf.filters.genre}`));
});

test('Home lays out sections in v1 order: hero, Just Added, the episodes strip, the shelves, then the watchlist', () => {
  assert.deepEqual(HOME_SECTIONS.map((section) => section.id), [
    'hero', 'just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved',
    ...goldens.shelves.slice(5).map((shelf) => shelf.key),
    'watchlist',
  ]);
  const shows = HOME_SECTIONS.find((section) => section.kind === 'shows');
  const watchlist = HOME_SECTIONS.find((section) => section.kind === 'watchlist');
  assert.deepEqual(shows, {id: 'latest-episodes', kind: 'shows', title: 'Just Added Episodes', seeAll: SHOWS_HREF});
  assert.deepEqual(watchlist, {id: 'watchlist', kind: 'watchlist', title: 'Watchlist', seeAll: LIBRARY_HREF});
  assert.equal(SHOWS_HREF, '/shows');
  assert.equal(LIBRARY_HREF, '/library');
});

test('See all opens Search with the shelf query, as v1 opened its browse grid', () => {
  const hrefs = Object.fromEntries(HOME_SHELVES.map((shelf) => [shelf.id, shelfHref(shelf)]));
  assert.equal(hrefs['just-added'], '/search?sort=date_added');
  assert.equal(hrefs['top-10'], '/search?sort=download_count');
  assert.equal(hrefs.uhd, '/search?quality=2160p&sort=download_count');
  assert.equal(hrefs['top-rated'], '/search?rating=7&sort=rating');
  assert.equal(hrefs.loved, '/search?sort=like_count');
  assert.equal(hrefs['genre-sci-fi'], '/search?genre=sci-fi&sort=download_count');
  assert.equal(shelfHref({filters: {...DEFAULT_CATALOG_FILTERS, order: 'asc'}}), '/search?sort=date_added&order=asc');
});
