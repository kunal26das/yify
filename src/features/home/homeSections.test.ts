import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {HomeResponse, Rail, RailId} from '@/core/domain/api';
import type {TitleSummary} from '@/core/domain/title';
import {HOME_COPY} from './copy';
import type {HomeSection, HomeSectionsInput} from './homeSections';
import {buildHomeSections, genreHref, HOME_SECTIONS, MAX_HOME_SECTIONS} from './homeSections';

const RAIL_IDS: readonly RailId[] = ['trending', 'popular-movies', 'in-theaters', 'streaming-now', 'popular-tv', 'acclaimed', 'new-episodes'];

function summary(id: number, type: 'movie' | 'tv' = 'movie'): TitleSummary {
  return {
    key: `${type}:${id}`,
    type,
    id,
    slug: `title-${id}`,
    title: `Title ${id}`,
    originalTitle: `Title ${id}`,
    year: 2024,
    releaseDate: null,
    overview: '',
    posterPath: null,
    backdropPath: null,
    rating: 7.5,
    voteCount: 500,
    genreIds: [],
    originalLanguage: 'en',
  };
}

function rail(id: RailId, count = 10): Rail {
  return {id, kind: id === 'trending' ? 'ranked' : 'posters', items: Array.from({length: count}, (_, index) => summary(index + 1, id === 'popular-tv' || id === 'new-episodes' ? 'tv' : 'movie'))};
}

function home(rails: readonly Rail[] = RAIL_IDS.map((id) => rail(id)), heroCount = 5): HomeResponse {
  const hero = Array.from({length: heroCount}, (_, index) => ({...summary(900 + index), trailer: null}));
  return {v: 2, region: 'IN', generatedAt: '2026-12-15T10:00:00.000Z', hero, rails: [...rails]};
}

function input(overrides: Partial<HomeSectionsInput> = {}): HomeSectionsInput {
  return {
    home: home(),
    services: {ids: [], status: 'loading', count: 0},
    genres: {status: 'ready', count: 19},
    popular: 'movie',
    ...overrides,
  };
}

function ids(sections: readonly HomeSection[]): string[] {
  return sections.map((section) => section.id);
}

function find<K extends HomeSection['kind']>(sections: readonly HomeSection[], kind: K, id?: string): Extract<HomeSection, {kind: K}> {
  const found = sections.find((section) => section.kind === kind && (id === undefined || section.id === id));
  assert.ok(found, `missing ${id ?? kind}`);
  return found as Extract<HomeSection, {kind: K}>;
}

test('the section table follows B4.1: order, titles and sources', () => {
  assert.deepEqual(HOME_SECTIONS.map((spec) => [spec.id, spec.title]), [
    ['featured', 'Featured today'],
    ['services', 'On your services'],
    ['streaming-now', 'New on streaming'],
    ['trending', 'Trending this week'],
    ['popular', 'Popular'],
    ['in-theaters', 'In theaters'],
    ['new-episodes', 'New episodes'],
    ['acclaimed', 'Critically acclaimed'],
    ['genres', 'Browse by genre'],
  ]);
  assert.deepEqual(HOME_SECTIONS.map((spec) => spec.when), ['always', 'services', 'no-services', 'always', 'always', 'always', 'always', 'always', 'always']);
});

test('with no services chosen, Home shows New on streaming with the services prompt and stays within eight sections', () => {
  const sections = buildHomeSections(input());
  assert.deepEqual(ids(sections), ['featured', 'streaming-now', 'trending', 'popular', 'in-theaters', 'new-episodes', 'acclaimed', 'genres']);
  assert.equal(sections.length, MAX_HOME_SECTIONS);
  const streaming = find(sections, 'rail', 'streaming-now');
  assert.equal(streaming.prompt, HOME_COPY.servicesPrompt);
  assert.equal(streaming.prompt, 'Pick your streaming services to personalize this');
  assert.equal(find(sections, 'rail', 'trending').prompt, null);
  assert.equal(find(sections, 'rail', 'trending').variant, 'ranked');
  assert.equal(find(sections, 'featured').hero?.key, 'movie:900');
});

test('with services chosen, On your services replaces New on streaming', () => {
  const sections = buildHomeSections(input({services: {ids: [8, 119], status: 'ready', count: 20}}));
  assert.deepEqual(ids(sections), ['featured', 'services', 'trending', 'popular', 'in-theaters', 'new-episodes', 'acclaimed', 'genres']);
  assert.equal(sections.length, MAX_HOME_SECTIONS);
  assert.equal(find(sections, 'services').title, 'On your services');
  const loading = buildHomeSections(input({services: {ids: [8], status: 'loading', count: 0}}));
  assert.deepEqual(ids(loading).slice(0, 3), ['featured', 'services', 'trending']);
  const failed = buildHomeSections(input({services: {ids: [8], status: 'error', count: 0}}));
  assert.deepEqual(ids(failed).slice(0, 3), ['featured', 'services', 'trending']);
  const empty = buildHomeSections(input({services: {ids: [8], status: 'ready', count: 0}}));
  assert.deepEqual(ids(empty), ['featured', 'trending', 'popular', 'in-theaters', 'new-episodes', 'acclaimed', 'genres']);
});

test('missing or empty rails are omitted and a missing hero collapses the featured section', () => {
  const rails = RAIL_IDS.filter((id) => id !== 'in-theaters').map((id) => rail(id, id === 'new-episodes' || id === 'streaming-now' ? 0 : 10));
  const sections = buildHomeSections(input({home: home(rails, 0)}));
  assert.deepEqual(ids(sections), ['trending', 'popular', 'acclaimed', 'genres']);
  const bare = buildHomeSections(input({home: home([], 1), genres: {status: 'ready', count: 0}}));
  assert.deepEqual(ids(bare), ['featured']);
});

test('while Home loads every section renders as a skeleton', () => {
  const sections = buildHomeSections(input({home: undefined, genres: {status: 'loading', count: 0}}));
  assert.deepEqual(ids(sections), ['featured', 'streaming-now', 'trending', 'popular', 'in-theaters', 'new-episodes', 'acclaimed', 'genres']);
  assert.equal(find(sections, 'featured').hero, null);
  for (const section of sections) {
    if (section.kind === 'rail' || section.kind === 'popular') assert.equal(section.rail, null, section.id);
  }
  assert.deepEqual(find(sections, 'popular').options, ['movie', 'tv']);
});

test('Popular keeps the stored type and falls back to the type that has a rail', () => {
  const tv = find(buildHomeSections(input({popular: 'tv'})), 'popular');
  assert.equal(tv.selected, 'tv');
  assert.equal(tv.rail?.id, 'popular-tv');
  assert.equal(tv.title, 'Popular');
  const noTv = home(RAIL_IDS.filter((id) => id !== 'popular-tv').map((id) => rail(id)));
  const fallback = find(buildHomeSections(input({home: noTv, popular: 'tv'})), 'popular');
  assert.deepEqual(fallback.options, ['movie']);
  assert.equal(fallback.selected, 'movie');
  assert.equal(fallback.seeAll, '/search?type=movie');
  const neither = home(RAIL_IDS.filter((id) => id !== 'popular-tv' && id !== 'popular-movies').map((id) => rail(id)));
  assert.equal(ids(buildHomeSections(input({home: neither}))).includes('popular'), false);
});

test('See all links match the B4.1 table', () => {
  const noServices = buildHomeSections(input());
  assert.equal(find(noServices, 'rail', 'streaming-now').seeAll, '/search?type=movie&monetization=stream&sort=release');
  assert.equal(find(noServices, 'rail', 'trending').seeAll, null);
  assert.equal(find(noServices, 'rail', 'in-theaters').seeAll, null);
  assert.equal(find(noServices, 'rail', 'new-episodes').seeAll, null);
  assert.equal(find(noServices, 'rail', 'acclaimed').seeAll, '/search?type=movie&sort=rating');
  assert.equal(find(noServices, 'popular').seeAll, '/search?type=movie');
  assert.equal(find(buildHomeSections(input({popular: 'tv'})), 'popular').seeAll, '/search?type=tv');
  const services = buildHomeSections(input({services: {ids: [8, 119, 350], status: 'ready', count: 20}}));
  assert.equal(find(services, 'services').seeAll, '/search?type=movie&providers=8,119,350&monetization=stream,free,ads');
});

test('genre chips link to Search filtered by the genre, preferring movies', () => {
  assert.equal(genreHref({id: 28, name: 'Action', types: ['movie']}), '/search?type=movie&genres=28');
  assert.equal(genreHref({id: 18, name: 'Drama', types: ['movie', 'tv']}), '/search?type=movie&genres=18');
  assert.equal(genreHref({id: 10765, name: 'Sci-Fi & Fantasy', types: ['tv']}), '/search?type=tv&genres=10765');
});

test('the genres section shows while loading or failed and hides when the list is empty', () => {
  assert.equal(ids(buildHomeSections(input({genres: {status: 'loading', count: 0}}))).at(-1), 'genres');
  assert.equal(ids(buildHomeSections(input({genres: {status: 'error', count: 0}}))).at(-1), 'genres');
  assert.equal(ids(buildHomeSections(input({genres: {status: 'ready', count: 0}}))).includes('genres'), false);
});
