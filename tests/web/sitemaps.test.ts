import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {test} from 'node:test';
import {INDEXABLE_HOST, staticMetadata} from '@/core/config/seo';
import {
  escapeXml,
  SITEMAP_CACHE_CONTROL,
  sitemapFile,
  sitemapIndex,
  sitemapNames,
  STATIC_PATHS,
} from '@/server/seo/sitemaps';
import type {Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';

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

test('the sitemap index lists only the static sitemap on the canonical origin', async () => {
  const response = await sitemapIndex(get('/sitemap.xml'));
  assertSitemapResponse(response);
  const xml = await response.text();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.deepEqual(locs(xml), ['https://yify.expo.app/sitemaps/static.xml']);
  assert.deepEqual(sitemapNames(), ['static']);
  assert.ok(!xml.includes('<lastmod>'));
});

test('the static sitemap lists the five indexable static pages, the guide included, and no movie, show or search page', async () => {
  const response = await sitemapFile(get('/sitemaps/static.xml'), 'static.xml');
  assertSitemapResponse(response);
  const xml = await response.text();
  assert.deepEqual(locs(xml), [
    'https://yify.expo.app/',
    'https://yify.expo.app/guide.html',
    'https://yify.expo.app/privacy.html',
    'https://yify.expo.app/terms.html',
    'https://yify.expo.app/support.html',
  ]);
  assert.doesNotMatch(xml, /\/title\/|\/person\/|\/search|\/shows|\/anime/);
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

test('the sitemaps never reach the catalog or TMDB', async () => {
  const upstreams: Upstreams = stubUpstreams();
  try {
    await sitemapIndex(get('/sitemap.xml'));
    await sitemapFile(get('/sitemaps/static.xml'), 'static.xml');
    assert.deepEqual(upstreams.urls, []);
  } finally {
    upstreams.restore();
  }
});

test('the old catalog sitemaps and every other name answer 404', async () => {
  for (const name of ['movie-1.xml', 'movie-5.xml', 'tv-1.xml', 'tv-3.xml', 'person-1.xml', 'person-2.xml', 'movie-0.xml', 'static', 'anime-1.xml', '../sitemap.xml']) {
    const response = await sitemapFile(get(`/sitemaps/${name}`), name);
    assert.equal(response.status, 404, name);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
  }
});

test('XML text is escaped', () => {
  assert.equal(escapeXml(`a&b<c>"d'`), 'a&amp;b&lt;c&gt;&quot;d&apos;');
});
