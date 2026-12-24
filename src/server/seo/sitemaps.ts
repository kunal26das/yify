import {SITE_ORIGIN} from '@/core/config/app';
import {errorCacheControl} from '@/server/http/cachePolicy';

export const SITEMAP_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400, stale-if-error=604800';
export const STATIC_PATHS: readonly string[] = ['/', '/guide.html', '/privacy.html', '/terms.html', '/support.html'];
export const SITEMAP_NAMES: readonly string[] = ['static'];

const XML_TYPE = 'application/xml; charset=utf-8';
const TEXT_TYPE = 'text/plain; charset=utf-8';
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9';

export function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function sitemapNames(): string[] {
  return [...SITEMAP_NAMES];
}

export function sitemapIndexXml(): string {
  const entries = sitemapNames().map((name) => `<sitemap><loc>${escapeXml(`${SITE_ORIGIN}/sitemaps/${name}.xml`)}</loc></sitemap>`);
  return `${XML_DECLARATION}\n<sitemapindex xmlns="${SITEMAP_NAMESPACE}">${entries.join('')}</sitemapindex>\n`;
}

export function urlSetXml(paths: readonly string[]): string {
  const entries = paths.map((path) => `<url><loc>${escapeXml(`${SITE_ORIGIN}${path}`)}</loc></url>`);
  return `${XML_DECLARATION}\n<urlset xmlns="${SITEMAP_NAMESPACE}">${entries.join('')}</urlset>\n`;
}

export function sitemapResponse(xml: string): Response {
  return new Response(xml, {headers: {'Content-Type': XML_TYPE, 'Cache-Control': SITEMAP_CACHE_CONTROL, 'X-Content-Type-Options': 'nosniff'}});
}

export async function sitemapIndex(_request: Request): Promise<Response> {
  return sitemapResponse(sitemapIndexXml());
}

export async function sitemapFile(_request: Request, name: string): Promise<Response> {
  if (name !== 'static.xml') {
    return new Response('Not found', {status: 404, headers: {'Content-Type': TEXT_TYPE, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': errorCacheControl(404)}});
  }
  return sitemapResponse(urlSetXml(STATIC_PATHS));
}
