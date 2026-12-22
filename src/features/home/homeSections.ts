import type {CatalogGenre, CatalogHeroItem, CatalogHomeResponse, MovieRailId, MovieSummary, ShowSummary} from '@/core/domain/catalog';
import {searchHref} from '@/core/navigation/hrefs';
import {HOME_COPY} from './copy';

export type HomeSectionId = 'featured' | MovieRailId | 'latest-episodes' | 'genres';

export type SectionSource =
  | {kind: 'hero'}
  | {kind: 'rail'; rail: MovieRailId}
  | {kind: 'shows'}
  | {kind: 'genres'};

export interface HomeSectionSpec {
  id: HomeSectionId;
  title: string;
  source: SectionSource;
  variant: 'poster' | 'ranked' | null;
  seeAll: string | null;
}

export const MAX_HOME_SECTIONS = 8;

export const HOME_SECTIONS = [
  {id: 'featured', title: HOME_COPY.featuredEyebrow, source: {kind: 'hero'}, variant: null, seeAll: null},
  {id: 'just-added', title: 'Just Added', source: {kind: 'rail', rail: 'just-added'}, variant: 'poster', seeAll: searchHref({sort: 'date_added'})},
  {id: 'latest-episodes', title: 'Just Added Episodes', source: {kind: 'shows'}, variant: 'poster', seeAll: null},
  {id: 'top-10', title: 'Top 10 of All Time', source: {kind: 'rail', rail: 'top-10'}, variant: 'ranked', seeAll: null},
  {id: 'uhd', title: '4K Ultra HD', source: {kind: 'rail', rail: 'uhd'}, variant: 'poster', seeAll: searchHref({quality: '2160p', sort: 'download_count'})},
  {id: 'top-rated', title: 'Critically Acclaimed', source: {kind: 'rail', rail: 'top-rated'}, variant: 'poster', seeAll: searchHref({rating: 7, sort: 'rating'})},
  {id: 'loved', title: 'Loved by Viewers', source: {kind: 'rail', rail: 'loved'}, variant: 'poster', seeAll: searchHref({sort: 'like_count'})},
  {id: 'genres', title: 'Browse by genre', source: {kind: 'genres'}, variant: null, seeAll: null},
] as const satisfies readonly HomeSectionSpec[];

export type HomeSection =
  | {id: 'featured'; kind: 'featured'; hero: CatalogHeroItem | null}
  | {id: MovieRailId; kind: 'rail'; title: string; variant: 'poster' | 'ranked'; items: MovieSummary[] | null; seeAll: string | null}
  | {id: 'latest-episodes'; kind: 'shows'; title: string; items: ShowSummary[] | null}
  | {id: 'genres'; kind: 'genres'; title: string};

function movieRail(home: CatalogHomeResponse, id: MovieRailId): MovieSummary[] | null {
  for (const rail of home.rails) {
    if (rail.id !== 'latest-episodes' && rail.id === id && rail.items.length > 0) return rail.items;
  }
  return null;
}

function showRail(home: CatalogHomeResponse): ShowSummary[] | null {
  for (const rail of home.rails) {
    if (rail.id === 'latest-episodes' && rail.items.length > 0) return rail.items;
  }
  return null;
}

export function genreHref(genre: CatalogGenre): string {
  return searchHref({genre});
}

export function buildHomeSections(home: CatalogHomeResponse | undefined): HomeSection[] {
  const sections: HomeSection[] = [];
  for (const spec of HOME_SECTIONS) {
    const source: SectionSource = spec.source;
    if (source.kind === 'hero') {
      const hero = home === undefined ? null : home.hero[0] ?? null;
      if (home === undefined || hero !== null) sections.push({id: 'featured', kind: 'featured', hero});
    } else if (source.kind === 'rail') {
      const items = home === undefined ? null : movieRail(home, source.rail);
      if (home !== undefined && items === null) continue;
      sections.push({id: source.rail, kind: 'rail', title: spec.title, variant: spec.variant === 'ranked' ? 'ranked' : 'poster', items, seeAll: spec.seeAll});
    } else if (source.kind === 'shows') {
      const items = home === undefined ? null : showRail(home);
      if (home !== undefined && items === null) continue;
      sections.push({id: 'latest-episodes', kind: 'shows', title: spec.title, items});
    } else {
      sections.push({id: 'genres', kind: 'genres', title: spec.title});
    }
  }
  return sections;
}
