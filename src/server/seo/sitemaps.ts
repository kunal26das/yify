import {SITE_ORIGIN} from '@/core/config/app';
import type {MediaType} from '@/core/domain/keys';
import type {Paged} from '@/core/domain/search';
import {errorCacheControl} from '@/server/http/cachePolicy';
import {UpstreamError} from '@/server/tmdb/client';
import {discover, popularPeople} from '@/server/tmdb/titles';
import {personPath, titlePath} from './metadata';
import {UNAVAILABLE_RETRY_AFTER_SECONDS} from './securityHeaders';

export const SITEMAP_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400, stale-if-error=604800';
export const PAGES_PER_SITEMAP = 25;
export const FETCH_CONCURRENCY = 5;
export const SITEMAP_FILES: Readonly<Record<SitemapSource, number>> = {movie: 5, tv: 3, person: 2};
export const STATIC_PATHS: readonly string[] = ['/', '/search', '/plus', '/privacy.html', '/terms.html', '/support.html'];

export type SitemapSource = MediaType | 'person';
export type SitemapName = {kind: 'static'} | {kind: SitemapSource; index: number};

const XML_TYPE = 'application/xml; charset=utf-8';
const TEXT_TYPE = 'text/plain; charset=utf-8';
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const SOURCES: readonly SitemapSource[] = ['movie', 'tv', 'person'];
const NAME = /^(movie|tv|person)-([1-9]\d{0,2})\.xml$/;

interface Listed {
  id: number;
  name: string;
}

export function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function sitemapNames(): string[] {
  return ['static', ...SOURCES.flatMap((source) => Array.from({length: SITEMAP_FILES[source]}, (_, index) => `${source}-${index + 1}`))];
}

export function parseSitemapName(name: string): SitemapName | null {
  if (name === 'static.xml') return {kind: 'static'};
  const match = NAME.exec(name);
  if (match === null) return null;
  const kind = match[1] as SitemapSource;
  const index = Number(match[2]);
  return index <= SITEMAP_FILES[kind] ? {kind, index} : null;
}

export function pageRange(index: number): number[] {
  return Array.from({length: PAGES_PER_SITEMAP}, (_, offset) => (index - 1) * PAGES_PER_SITEMAP + offset + 1);
}

export function sitemapIndexXml(): string {
  const entries = sitemapNames().map((name) => `<sitemap><loc>${escapeXml(`${SITE_ORIGIN}/sitemaps/${name}.xml`)}</loc></sitemap>`);
  return `${XML_DECLARATION}\n<sitemapindex xmlns="${SITEMAP_NAMESPACE}">${entries.join('')}</sitemapindex>\n`;
}

export function urlSetXml(paths: readonly string[]): string {
  const entries = paths.map((path) => `<url><loc>${escapeXml(`${SITE_ORIGIN}${path}`)}</loc></url>`);
  return `${XML_DECLARATION}\n<urlset xmlns="${SITEMAP_NAMESPACE}">${entries.join('')}</urlset>\n`;
}

async function listPages(pages: readonly number[], load: (page: number) => Promise<Paged<Listed>>): Promise<Listed[]> {
  const seen = new Set<number>();
  const items: Listed[] = [];
  for (let start = 0; start < pages.length; start += FETCH_CONCURRENCY) {
    const results = await Promise.all(pages.slice(start, start + FETCH_CONCURRENCY).map(load));
    let exhausted = false;
    for (const result of results) {
      if (result.results.length === 0 || result.page >= result.totalPages) exhausted = true;
      for (const item of result.results) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
      }
    }
    if (exhausted) break;
  }
  return items;
}

async function sourcePaths(kind: SitemapSource, index: number, signal: AbortSignal): Promise<string[]> {
  const pages = pageRange(index);
  if (kind === 'person') {
    const people = await listPages(pages, (page) => popularPeople(page, signal));
    return people.map((person) => personPath(person.id, person.name));
  }
  const titles = await listPages(pages, async (page) => {
    const result = await discover(kind, page, signal);
    return {...result, results: result.results.map((title) => ({id: title.id, name: title.title}))};
  });
  return titles.map((title) => titlePath(kind, title.id, title.name));
}

export function sitemapResponse(xml: string): Response {
  return new Response(xml, {headers: {'Content-Type': XML_TYPE, 'Cache-Control': SITEMAP_CACHE_CONTROL, 'X-Content-Type-Options': 'nosniff'}});
}

function textResponse(status: 404 | 503, body: string, headers: Record<string, string>): Response {
  return new Response(body, {status, headers: {'Content-Type': TEXT_TYPE, 'X-Content-Type-Options': 'nosniff', ...headers}});
}

export async function sitemapIndex(_request: Request): Promise<Response> {
  return sitemapResponse(sitemapIndexXml());
}

export async function sitemapFile(request: Request, name: string): Promise<Response> {
  const parsed = parseSitemapName(name);
  if (parsed === null) return textResponse(404, 'Not found', {'Cache-Control': errorCacheControl(404)});
  if (parsed.kind === 'static') return sitemapResponse(urlSetXml(STATIC_PATHS));
  try {
    return sitemapResponse(urlSetXml(await sourcePaths(parsed.kind, parsed.index, request.signal)));
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error;
    return textResponse(503, 'The catalog is unavailable. Try again later.', {
      'Cache-Control': 'no-store',
      'Retry-After': String(UNAVAILABLE_RETRY_AFTER_SECONDS),
    });
  }
}
