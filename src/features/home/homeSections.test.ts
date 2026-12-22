import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {decodeCatalogHomeResponse} from '@/core/api/decode';
import type {CatalogHomeResponse, CatalogRail} from '@/core/domain/catalog';
import type {HomeSection} from './homeSections';
import {buildHomeSections, genreHref, HOME_SECTIONS, MAX_HOME_SECTIONS} from './homeSections';

function fixture(): CatalogHomeResponse {
  return decodeCatalogHomeResponse(JSON.parse(readFileSync('src/server/fixtures/v2/home.json', 'utf8')));
}

function ids(sections: readonly HomeSection[]): string[] {
  return sections.map((section) => section.id);
}

function find<K extends HomeSection['kind']>(sections: readonly HomeSection[], kind: K, id?: string): Extract<HomeSection, {kind: K}> {
  const found = sections.find((section) => section.kind === kind && (id === undefined || section.id === id));
  assert.ok(found, `missing ${id ?? kind}`);
  return found as Extract<HomeSection, {kind: K}>;
}

function withRails(home: CatalogHomeResponse, keep: (rail: CatalogRail) => CatalogRail | null): CatalogHomeResponse {
  return {...home, rails: home.rails.map(keep).filter((rail): rail is CatalogRail => rail !== null)};
}

test('the section table restores the v1 Home order and titles', () => {
  assert.deepEqual(HOME_SECTIONS.map((spec) => [spec.id, spec.title]), [
    ['featured', 'Featured today'],
    ['just-added', 'Just Added'],
    ['latest-episodes', 'Just Added Episodes'],
    ['top-10', 'Top 10 of All Time'],
    ['uhd', '4K Ultra HD'],
    ['top-rated', 'Critically Acclaimed'],
    ['loved', 'Loved by Viewers'],
    ['genres', 'Browse by genre'],
  ]);
  assert.equal(HOME_SECTIONS.length, MAX_HOME_SECTIONS);
});

test('the fixture Home response renders all eight sections in order', () => {
  const sections = buildHomeSections(fixture());
  assert.deepEqual(ids(sections), ['featured', 'just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved', 'genres']);
  assert.equal(sections.length, MAX_HOME_SECTIONS);
  assert.equal(find(sections, 'featured').hero?.key, 'movie:80691');
  assert.equal(find(sections, 'rail', 'top-10').variant, 'ranked');
  assert.equal(find(sections, 'rail', 'just-added').variant, 'poster');
  assert.equal(find(sections, 'shows').items?.[0]?.key, 'tv:9100001');
  for (const section of sections) {
    if (section.kind === 'rail' || section.kind === 'shows') assert.ok((section.items?.length ?? 0) > 0, section.id);
  }
});

test('missing or empty rails are omitted and a missing hero collapses the featured section', () => {
  const home = fixture();
  const sparse = withRails({...home, hero: []}, (rail) => {
    if (rail.id === 'uhd') return null;
    if (rail.id === 'latest-episodes') return {...rail, items: []};
    return rail;
  });
  assert.deepEqual(ids(buildHomeSections(sparse)), ['just-added', 'top-10', 'top-rated', 'loved', 'genres']);
  assert.deepEqual(ids(buildHomeSections({...home, hero: home.hero.slice(0, 1), rails: []})), ['featured', 'genres']);
});

test('while Home loads every section renders as a skeleton', () => {
  const sections = buildHomeSections(undefined);
  assert.deepEqual(ids(sections), ['featured', 'just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved', 'genres']);
  assert.equal(find(sections, 'featured').hero, null);
  for (const section of sections) {
    if (section.kind === 'rail' || section.kind === 'shows') assert.equal(section.items, null, section.id);
  }
});

test('See all links open Search with the v1 filters each rail is built from', () => {
  const sections = buildHomeSections(fixture());
  assert.equal(find(sections, 'rail', 'just-added').seeAll, '/search?sort=date_added');
  assert.equal(find(sections, 'rail', 'top-10').seeAll, null);
  assert.equal(find(sections, 'rail', 'uhd').seeAll, '/search?quality=2160p&sort=download_count');
  assert.equal(find(sections, 'rail', 'top-rated').seeAll, '/search?rating=7&sort=rating');
  assert.equal(find(sections, 'rail', 'loved').seeAll, '/search?sort=like_count');
});

test('genre chips link to Search filtered by the v1 genre slug', () => {
  assert.equal(genreHref('action'), '/search?genre=action');
  assert.equal(genreHref('sci-fi'), '/search?genre=sci-fi');
  assert.equal(genreHref('western'), '/search?genre=western');
});
