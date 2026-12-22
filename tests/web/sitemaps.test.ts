import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {test} from 'node:test';
import {INDEXABLE_HOST, staticMetadata} from '@/core/config/seo';
import {
  escapeXml,
  pageRange,
  PAGES_PER_SITEMAP,
  parseSitemapName,
  SITEMAP_CACHE_CONTROL,
  sitemapFile,
  sitemapIndex,
  sitemapNames,
  STATIC_PATHS,
} from '@/server/seo/sitemaps';

process.env.YIFY_API_FIXTURES = '1';

function get(path: string): Request {
  return new Request(`https://yify-v2-abc123.expo.app${path}`);
}

function locs(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);
}

function assertSitemapResponse(response: Response): void {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/xml; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400, stale-if-error=604800');
  assert.equal(SITEMAP_CACHE_CONTROL, response.headers.get('cache-control'));
}

test('the sitemap index lists static, movie-1..5, tv-1..3 and person-1..2 on the canonical origin', async () => {
  const response = await sitemapIndex(get('/sitemap.xml'));
  assertSitemapResponse(response);
  const xml = await response.text();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.deepEqual(locs(xml), [
    'static', 'movie-1', 'movie-2', 'movie-3', 'movie-4', 'movie-5', 'tv-1', 'tv-2', 'tv-3', 'person-1', 'person-2',
  ].map((name) => `https://yify.expo.app/sitemaps/${name}.xml`));
  assert.equal(sitemapNames().length, 11);
  assert.ok(!xml.includes('<lastmod>'));
});

test('the static sitemap lists the five indexable static pages, the guide included, and leaves out the noindex search and plus pages', async () => {
  const response = await sitemapFile(get('/sitemaps/static.xml'), 'static.xml');
  assertSitemapResponse(response);
  assert.deepEqual(locs(await response.text()), [
    'https://yify.expo.app/',
    'https://yify.expo.app/guide.html',
    'https://yify.expo.app/privacy.html',
    'https://yify.expo.app/terms.html',
    'https://yify.expo.app/support.html',
  ]);
  assert.equal(staticMetadata('home', INDEXABLE_HOST).robots, undefined);
  for (const page of ['search', 'plus'] as const) {
    assert.deepEqual(staticMetadata(page, INDEXABLE_HOST).robots, {index: false, follow: true}, page);
  }
});

test('every static sitemap page other than Home is a file in public/', () => {
  for (const path of STATIC_PATHS.filter((entry) => entry !== '/')) {
    assert.ok(existsSync(new URL(`../../public${path}`, import.meta.url)), path);
  }
});

test('catalog sitemaps use canonical slug URLs, de-duplicate pages and omit lastmod', async () => {
  const movies = await sitemapFile(get('/sitemaps/movie-1.xml'), 'movie-1.xml');
  assertSitemapResponse(movies);
  const movieXml = await movies.text();
  const movieLocs = locs(movieXml);
  assert.equal(movieLocs.length, 20);
  assert.equal(new Set(movieLocs).size, movieLocs.length);
  assert.ok(movieLocs.every((loc) => /^https:\/\/yify\.expo\.app\/title\/movie\/[1-9]\d*(?:-[a-z0-9-]+)?$/.test(loc)), movieLocs.join('\n'));
  assert.ok(movieLocs.includes('https://yify.expo.app/title/movie/1726-iron-man'));
  assert.ok(!movieXml.includes('<lastmod>'));
  const tvLocs = locs(await (await sitemapFile(get('/sitemaps/tv-3.xml'), 'tv-3.xml')).text());
  assert.ok(tvLocs.length > 0 && tvLocs.every((loc) => loc.startsWith('https://yify.expo.app/title/tv/')));
  const people = locs(await (await sitemapFile(get('/sitemaps/person-2.xml'), 'person-2.xml')).text());
  assert.ok(people.length > 0 && people.every((loc) => /^https:\/\/yify\.expo\.app\/person\/[1-9]\d*-[a-z0-9-]+$/.test(loc)));
});

test('each catalog file covers 25 TMDB pages, inside the 40-fetch budget', () => {
  assert.equal(PAGES_PER_SITEMAP, 25);
  assert.deepEqual(pageRange(1), Array.from({length: 25}, (_, index) => index + 1));
  assert.deepEqual(pageRange(5).slice(0, 2), [101, 102]);
  assert.equal(pageRange(5).at(-1), 125);
});

test('unknown sitemap names answer 404', async () => {
  for (const name of ['movie-6.xml', 'tv-4.xml', 'person-3.xml', 'movie-0.xml', 'movie-01.xml', 'movie-1', 'static', 'anime-1.xml', '../sitemap.xml']) {
    assert.equal(parseSitemapName(name), null, name);
    const response = await sitemapFile(get(`/sitemaps/${name}`), name);
    assert.equal(response.status, 404, name);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
  }
  assert.deepEqual(parseSitemapName('tv-3.xml'), {kind: 'tv', index: 3});
  assert.deepEqual(parseSitemapName('static.xml'), {kind: 'static'});
});

test('XML text is escaped', () => {
  assert.equal(escapeXml(`a&b<c>"d'`), 'a&amp;b&lt;c&gt;&quot;d&apos;');
});
