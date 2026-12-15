import type {HeroItem, HomeResponse, Rail, RailId} from '@/core/domain/api';
import type {MediaType} from '@/core/domain/keys';
import type {OfferType} from '@/core/domain/providers';
import type {Genre} from '@/core/domain/title';
import {searchHref} from '@/core/navigation/hrefs';
import {HOME_COPY} from './copy';

export type HomeSectionId =
  | 'featured'
  | 'services'
  | 'streaming-now'
  | 'trending'
  | 'popular'
  | 'in-theaters'
  | 'new-episodes'
  | 'acclaimed'
  | 'genres';

export type RailSectionId = 'streaming-now' | 'trending' | 'in-theaters' | 'new-episodes' | 'acclaimed';

export interface SeeAllContext {
  services: readonly number[];
  popular: MediaType;
}

export type SectionSource =
  | {kind: 'hero'}
  | {kind: 'services'}
  | {kind: 'rail'; rail: RailId}
  | {kind: 'popular'; rails: Readonly<Record<MediaType, RailId>>}
  | {kind: 'genres'};

export interface HomeSectionSpec {
  id: HomeSectionId;
  title: string;
  source: SectionSource;
  when: 'always' | 'services' | 'no-services';
  variant: 'poster' | 'ranked' | null;
  seeAll: ((context: SeeAllContext) => string) | null;
}

export const SERVICE_MONETIZATION: readonly OfferType[] = ['stream', 'free', 'ads'];
export const MAX_HOME_SECTIONS = 8;

export const HOME_SECTIONS = [
  {id: 'featured', title: HOME_COPY.featuredEyebrow, source: {kind: 'hero'}, when: 'always', variant: null, seeAll: null},
  {
    id: 'services',
    title: 'On your services',
    source: {kind: 'services'},
    when: 'services',
    variant: 'poster',
    seeAll: ({services}) => searchHref({type: 'movie', providers: [...services], monetization: [...SERVICE_MONETIZATION]}),
  },
  {
    id: 'streaming-now',
    title: 'New on streaming',
    source: {kind: 'rail', rail: 'streaming-now'},
    when: 'no-services',
    variant: 'poster',
    seeAll: () => searchHref({type: 'movie', monetization: ['stream'], sort: 'release'}),
  },
  {id: 'trending', title: 'Trending this week', source: {kind: 'rail', rail: 'trending'}, when: 'always', variant: 'ranked', seeAll: null},
  {
    id: 'popular',
    title: 'Popular',
    source: {kind: 'popular', rails: {movie: 'popular-movies', tv: 'popular-tv'}},
    when: 'always',
    variant: 'poster',
    seeAll: ({popular}) => searchHref({type: popular, sort: 'popular'}),
  },
  {id: 'in-theaters', title: 'In theaters', source: {kind: 'rail', rail: 'in-theaters'}, when: 'always', variant: 'poster', seeAll: null},
  {id: 'new-episodes', title: 'New episodes', source: {kind: 'rail', rail: 'new-episodes'}, when: 'always', variant: 'poster', seeAll: null},
  {
    id: 'acclaimed',
    title: 'Critically acclaimed',
    source: {kind: 'rail', rail: 'acclaimed'},
    when: 'always',
    variant: 'poster',
    seeAll: () => searchHref({type: 'movie', sort: 'rating'}),
  },
  {id: 'genres', title: 'Browse by genre', source: {kind: 'genres'}, when: 'always', variant: null, seeAll: null},
] as const satisfies readonly HomeSectionSpec[];

export const POPULAR_TITLES: Readonly<Record<MediaType, string>> = {movie: 'Popular movies', tv: 'Popular TV'};

export type QueryStatus = 'loading' | 'ready' | 'error';

export type HomeSection =
  | {id: 'featured'; kind: 'featured'; hero: HeroItem | null}
  | {id: 'services'; kind: 'services'; title: string; seeAll: string}
  | {id: RailSectionId; kind: 'rail'; title: string; variant: 'poster' | 'ranked'; rail: Rail | null; seeAll: string | null; prompt: string | null}
  | {id: 'popular'; kind: 'popular'; title: string; options: readonly MediaType[]; selected: MediaType; rail: Rail | null; seeAll: string}
  | {id: 'genres'; kind: 'genres'; title: string};

export interface HomeSectionsInput {
  home: HomeResponse | undefined;
  services: {ids: readonly number[]; status: QueryStatus; count: number};
  genres: {status: QueryStatus; count: number};
  popular: MediaType;
}

const MEDIA_TYPES: readonly MediaType[] = ['movie', 'tv'];

function findRail(home: HomeResponse, id: RailId): Rail | null {
  return home.rails.find((rail) => rail.id === id && rail.items.length > 0) ?? null;
}

function visibleQuery(state: {status: QueryStatus; count: number}): boolean {
  return state.status !== 'ready' || state.count > 0;
}

export function genreHref(genre: Genre): string {
  return searchHref({type: genre.types.includes('movie') ? 'movie' : 'tv', genres: [genre.id]});
}

export function buildHomeSections(input: HomeSectionsInput): HomeSection[] {
  const {home, services, genres, popular} = input;
  const chosen = services.ids.length > 0;
  const context: SeeAllContext = {services: services.ids, popular};
  const sections: HomeSection[] = [];
  for (const spec of HOME_SECTIONS) {
    if (spec.when === 'services' && !chosen) continue;
    if (spec.when === 'no-services' && chosen) continue;
    const source: SectionSource = spec.source;
    if (source.kind === 'hero') {
      const hero = home === undefined ? null : home.hero[0] ?? null;
      if (home === undefined || hero !== null) sections.push({id: 'featured', kind: 'featured', hero});
    } else if (source.kind === 'services') {
      if (visibleQuery(services)) sections.push({id: 'services', kind: 'services', title: spec.title, seeAll: spec.seeAll?.(context) ?? ''});
    } else if (source.kind === 'rail') {
      const rail = home === undefined ? null : findRail(home, source.rail);
      if (home !== undefined && rail === null) continue;
      sections.push({
        id: spec.id as RailSectionId,
        kind: 'rail',
        title: spec.title,
        variant: spec.variant === 'ranked' ? 'ranked' : 'poster',
        rail,
        seeAll: spec.seeAll?.(context) ?? null,
        prompt: spec.id === 'streaming-now' ? HOME_COPY.servicesPrompt : null,
      });
    } else if (source.kind === 'popular') {
      const options = home === undefined ? MEDIA_TYPES : MEDIA_TYPES.filter((type) => findRail(home, source.rails[type]) !== null);
      if (options.length === 0) continue;
      const selected = options.includes(popular) ? popular : options[0];
      sections.push({
        id: 'popular',
        kind: 'popular',
        title: spec.title,
        options,
        selected,
        rail: home === undefined ? null : findRail(home, source.rails[selected]),
        seeAll: spec.seeAll?.({...context, popular: selected}) ?? '',
      });
    } else if (visibleQuery(genres)) {
      sections.push({id: 'genres', kind: 'genres', title: spec.title});
    }
  }
  return sections;
}
