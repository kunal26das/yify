import type {CatalogHeroItem, CatalogHomeResponse, ShowSummary} from '@/core/domain/catalog';
import type {HomeShelf, ShelfId} from './homeSections';
import {HOME_SECTIONS} from './homeSections';
import type {VisibleShelf} from './shelfSelection';

export type HomeBlock =
  | {id: 'hero'; kind: 'hero'; heroes: readonly CatalogHeroItem[] | null}
  | {id: ShelfId; kind: 'shelf'; shelf: HomeShelf; visible: VisibleShelf}
  | {id: 'latest-episodes'; kind: 'shows'; title: string; seeAll: string; shows: readonly ShowSummary[] | null}
  | {id: 'watchlist'; kind: 'watchlist'; title: string; seeAll: string};

function latestShows(home: CatalogHomeResponse): readonly ShowSummary[] {
  for (const rail of home.rails) {
    if (rail.id === 'latest-episodes') return rail.items;
  }
  return [];
}

export function homeBlocks(home: CatalogHomeResponse | undefined, shelves: ReadonlyMap<ShelfId, VisibleShelf>, hasWatchlist: boolean): HomeBlock[] {
  const blocks: HomeBlock[] = [];
  for (const section of HOME_SECTIONS) {
    if (section.kind === 'hero') {
      if (home === undefined) blocks.push({id: 'hero', kind: 'hero', heroes: null});
      else if (home.hero.length > 0) blocks.push({id: 'hero', kind: 'hero', heroes: home.hero});
    } else if (section.kind === 'shelf') {
      const visible = shelves.get(section.id);
      if (visible !== undefined && visible.status !== 'empty') blocks.push({id: section.id, kind: 'shelf', shelf: section.shelf, visible});
    } else if (section.kind === 'shows') {
      const shows = home === undefined ? null : latestShows(home);
      if (shows === null || shows.length > 0) blocks.push({id: 'latest-episodes', kind: 'shows', title: section.title, seeAll: section.seeAll, shows});
    } else if (hasWatchlist) {
      blocks.push({id: 'watchlist', kind: 'watchlist', title: section.title, seeAll: section.seeAll});
    }
  }
  return blocks;
}
