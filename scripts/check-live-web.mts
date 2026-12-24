import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {isCpuLimit} from './check-hosted-cpu.mts';
import {BUILD_PATH, buildIdentifier} from './finalize-web-export.mts';
import {
  API_CLIENT_ACCEPT, documentTitle, isAllowedLocation, isNoindex, jsonLdBlocks, linkHrefs, LOADER_DATA_ACCEPT, metaContent, robotsMetas, sameCacheControl, SHARE_CARD, SITE_ORIGIN,
} from './check-web-export.mts';

export interface LiveResult {
  url: string;
  status: number | string;
  headers: Headers;
  text: string;
  ms: number;
  error?: string;
}

export interface LiveFailure {
  url: string;
  status: number | string;
  assertion: string;
}

export interface LiveWebOptions {
  preview?: boolean;
  counterpart?: string | null;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  retryDelayMs?: number;
  nonce?: () => string;
}

export interface LiveWebResult {
  origin: string;
  preview: boolean;
  counterpart: string | null;
  failures: LiveFailure[];
  passed: string[];
  cpuLimited: string[];
}

export interface LiveArguments {
  origin: string;
  preview: boolean;
  counterpart?: string;
}

interface Redirect {
  url: string;
  status: number | string;
  location: string | null;
}

type JsonFields = Partial<Record<string, unknown>> | null;

const require = createRequire(import.meta.url);
const {HTML_CACHE}: typeof import('../config/webHeaders.cjs') = require('../config/webHeaders.cjs');
const APP_NAME: string = require('../config/brand.json').appName;

export const ADS_PUBLISHER_ID = 'pub-2292299294214510';
export const LIVE_CATALOG_MOVIE = '8462';
export const LIVE_TITLE = {
  idOnly: `/title/movie/${LIVE_CATALOG_MOVIE}`,
  path: `/title/movie/${LIVE_CATALOG_MOVIE}-avengers-infinity-war`,
  loader: `/_expo/loaders/title/movie/${LIVE_CATALOG_MOVIE}`,
  template: `Movie | ${APP_NAME}`,
};
export const LIVE_MISSING_TITLE = '/title/movie/999999999';
export const LIVE_HEALTH = {v: 2, ok: true, upstream: 'ok'};
export const LIVE_LEGACY_REDIRECTS = [
  {path: '/show/0069658', location: '/title/tv/69658'},
  {path: '/movies?genre=action&quality=2160p&minimum_rating=7&sort_by=like_count&order_by=asc', location: '/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc'},
];
export const LIVE_SHOW_PATH = '/title/tv/69658';
export const LIVE_SHOW_COLD_ALLOWANCE_MS = 5000;
export const LIVE_LEGAL_FILES = ['/privacy.html', '/terms.html', '/delete-account.html', '/support.html', '/licenses.html'];
export const LIVE_LEGAL_REDIRECTS = ['/privacy', '/privacy/', '/terms/', '/delete-account/', '/support/'];
export const CPU_RETRY_DELAY_MS = 1000;
const PREVIEW_ROBOTS = 'noindex, nofollow';
const REDIRECT_STATUSES = new Set<number | string>([301, 302, 303, 307, 308]);
const LINK_FIELDS = ['"hash"', '"url"', '"magnetUrl"', 'magnet:', 'urn:btih:'];
const PUBLIC_CATALOG_CACHE = 'public, max-age=60, s-maxage=300';
const REQUEST_TIMEOUT_MS = 30_000;

function liveOrigin(value: string, flag = '--origin'): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${flag} must be an absolute URL, received ${value}`);
  }
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw new Error(`${flag} must use https`);
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error(`${flag} must be a bare origin`);
  return url;
}

function jsonLdCount(html: string): number {
  try {
    return jsonLdBlocks(html).length;
  } catch {
    return -1;
  }
}

export function isPreviewRobots(html: string, headers: Headers): boolean {
  return robotsMetas(html).join('|') === PREVIEW_ROBOTS && (headers.get('x-robots-tag') ?? '').toLowerCase() === PREVIEW_ROBOTS;
}

export function isPreviewMeta(html: string): boolean {
  return robotsMetas(html).join('|') === PREVIEW_ROBOTS;
}

function isHtml(result: Pick<LiveResult, 'headers'>): boolean {
  return (result.headers.get('content-type') ?? '').includes('text/html');
}

export function isMovieTemplate(result: Pick<LiveResult, 'status' | 'headers' | 'text'>): boolean {
  return result.status === 200 && isHtml(result) && documentTitle(result.text) === LIVE_TITLE.template && linkHrefs(result.text, 'canonical').length === 0
    && jsonLdCount(result.text) === 0 && metaContent(result.text, 'og:image') === SHARE_CARD.image && !result.headers.has('location');
}

function parseJson(text: string): JsonFields {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

export async function checkLiveWeb(origin: string, {preview = false, counterpart = undefined, fetch: fetchImpl = globalThis.fetch, now = () => performance.now(), retryDelayMs = CPU_RETRY_DELAY_MS, nonce = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`}: LiveWebOptions = {}): Promise<LiveWebResult> {
  const base = liveOrigin(origin);
  const isolationOrigin = counterpart === null ? null : counterpart !== undefined ? liveOrigin(counterpart, '--counterpart') : preview ? liveOrigin(SITE_ORIGIN) : null;
  const failures: LiveFailure[] = [];
  const passed: string[] = [];
  const redirects: Redirect[] = [];
  const cpuLimited: string[] = [];
  async function attempt(url: URL, init: RequestInit): Promise<LiveResult> {
    const started = now();
    try {
      const response = await fetchImpl(url, {redirect: 'manual', ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
      const text = await response.text();
      return {url: url.href, status: response.status, headers: response.headers, text, ms: now() - started};
    } catch (error) {
      return {url: url.href, status: 'network error', headers: new Headers(), text: '', ms: now() - started, error: (error as Error).message};
    }
  }
  async function load(path: string, init: RequestInit = {}, from: URL = base): Promise<LiveResult> {
    const url = new URL(path, from);
    let result = await attempt(url, init);
    if (isCpuLimit(result.status, result.text)) {
      cpuLimited.push(url.href);
      await delay(retryDelayMs);
      result = await attempt(url, init);
      if (isCpuLimit(result.status, result.text)) result = {...result, status: `${result.status} CPU limit`};
    }
    if (REDIRECT_STATUSES.has(result.status)) redirects.push({url: url.href, status: result.status, location: result.headers.get('location')});
    return result;
  }
  function expect(result: Pick<LiveResult, 'url' | 'status' | 'error'>, ok: boolean, assertion: string): void {
    if (ok && result.error === undefined) passed.push(`${result.url} ${assertion}`);
    else failures.push({url: result.url, status: result.status, assertion: result.error === undefined ? assertion : `${assertion} (${result.error})`});
  }
  async function reachWithin(path: string, maxRedirects: number): Promise<LiveResult> {
    let result = await load(path);
    for (let hops = 0; REDIRECT_STATUSES.has(result.status) && hops < maxRedirects; hops += 1) {
      result = await load(new URL(result.headers.get('location') ?? '', result.url).href);
    }
    return result;
  }
  const probe = nonce();

  const health = await load('/api/v2/health');
  expect(health, health.status === 200 && JSON.stringify(parseJson(health.text)) === JSON.stringify(LIVE_HEALTH), `is 200 with ${JSON.stringify(LIVE_HEALTH)}`);

  const home = await load('/');
  expect(home, home.status === 200 && isHtml(home) && (documentTitle(home.text) ?? '').startsWith(APP_NAME), `is 200 HTML whose <title> starts with ${APP_NAME}`);
  if (preview) {
    expect(home, isPreviewRobots(home.text, home.headers), `is ${PREVIEW_ROBOTS} in the robots meta and the X-Robots-Tag header on the preview`);
  } else {
    expect(home, !isNoindex(home.text, home.headers) && JSON.stringify(linkHrefs(home.text, 'canonical')) === JSON.stringify([`${SITE_ORIGIN}/`]),
      `is indexable in production: no noindex in the robots meta or the X-Robots-Tag header, and the canonical ${SITE_ORIGIN}/`);
  }

  if (isolationOrigin !== null) {
    const previewSide = preview ? base : isolationOrigin;
    const productionSide = preview ? isolationOrigin : base;
    const robotsHold = (answer: LiveResult, onPreview: boolean): boolean => answer.status === 200 && (onPreview ? isPreviewRobots(answer.text, answer.headers) : !isNoindex(answer.text, answer.headers));
    for (const [first, second] of [[productionSide, previewSide], [previewSide, productionSide]]) {
      const path = `/?host-probe=${probe}-${first === previewSide ? 'p' : 'q'}`;
      const before = await load(path, {}, first);
      const after = await load(path, {}, second);
      expect(before, robotsHold(before, first === previewSide), first === previewSide ? `is ${PREVIEW_ROBOTS} on the preview host` : 'is indexable on the production host');
      expect(after, robotsHold(after, second === previewSide), second === previewSide
        ? `stays ${PREVIEW_ROBOTS} on the preview host right after the production host answered the same URL, so the edge keys its cache by host`
        : 'stays indexable on the production host right after the preview host answered the same URL, so the preview\'s noindex never reaches production');
    }
  }

  const idOnly = await load(LIVE_TITLE.idOnly);
  expect(idOnly, isMovieTemplate(idOnly), `answers 200 with the "${LIVE_TITLE.template}" template and no redirect; the page replaces the URL with the canonical slug in place`);
  const title = await load(LIVE_TITLE.path);
  expect(title, isMovieTemplate(title), `is the "${LIVE_TITLE.template}" template with the generic share card, and no canonical or JSON-LD`);
  expect(title, sameCacheControl(title.headers.get('cache-control'), HTML_CACHE), `has the Cache-Control directives ${HTML_CACHE}, in any order`);
  expect(title, isNoindex(title.text, null) && /noindex/i.test(title.headers.get('x-robots-tag') ?? '') && (!preview || isPreviewRobots(title.text, title.headers)),
    preview ? `is ${PREVIEW_ROBOTS} in the robots meta and the X-Robots-Tag header` : 'is noindex in the robots meta and the X-Robots-Tag header');
  const apiClient = await load(LIVE_TITLE.path, {headers: {accept: API_CLIENT_ACCEPT}});
  expect(apiClient, apiClient.status === 200 && isHtml(apiClient) && apiClient.text === title.text, `answers the same HTML bytes with Accept: ${API_CLIENT_ACCEPT}`);
  const acceptProbe = `${LIVE_TITLE.path}?accept-probe=${probe}`;
  const jsonFirst = await load(acceptProbe, {headers: {accept: LOADER_DATA_ACCEPT}});
  expect(jsonFirst, jsonFirst.status === 200 && isHtml(jsonFirst) && jsonFirst.text === title.text, `answers the same HTML bytes with Accept: ${LOADER_DATA_ACCEPT}; pages have no JSON variant`);
  const afterAccept = await load(acceptProbe);
  expect(afterAccept, afterAccept.status === 200 && afterAccept.text === title.text, `answers the same HTML bytes right after an Accept: ${LOADER_DATA_ACCEPT} request for the same URL, so nothing an Accept header changes can reach the shared cache`);

  const missing = await load(LIVE_MISSING_TITLE);
  expect(missing, isMovieTemplate(missing) && isNoindex(missing.text, missing.headers), `answers the noindex "${LIVE_TITLE.template}" template; the page shows not-found once the catalog answers`);
  const loader = await load(LIVE_TITLE.loader, {headers: {accept: LOADER_DATA_ACCEPT}});
  expect(loader, loader.status === 404 && isHtml(loader), 'is the 404 not-found page; no page has a loader');
  const legacyMovie = await load(`/movie/${LIVE_CATALOG_MOVIE}`);
  expect(legacyMovie, legacyMovie.status === 301 && [LIVE_TITLE.path, LIVE_TITLE.idOnly].includes(legacyMovie.headers.get('location') ?? ''), `answers 301 to ${LIVE_TITLE.path}, or ${LIVE_TITLE.idOnly} when the lookup misses its budget`);
  for (const row of LIVE_LEGACY_REDIRECTS) {
    const redirected = await load(row.path);
    expect(redirected, redirected.status === 301 && redirected.headers.get('location') === row.location, `answers 301 with the relative Location ${row.location}`);
  }
  const show = await load(LIVE_SHOW_PATH);
  expect(show, show.status === 200 && /noindex/i.test(show.headers.get('x-robots-tag') ?? ''), 'is 200 with X-Robots-Tag noindex');
  const coldShow = await load(`${LIVE_SHOW_PATH}?cold-probe=${probe}`);
  expect(coldShow, coldShow.status === 200 && coldShow.ms <= LIVE_SHOW_COLD_ALLOWANCE_MS, `answers 200 on a cold edge within ${LIVE_SHOW_COLD_ALLOWANCE_MS} ms (took ${Math.round(coldShow.ms)} ms)`);

  const catalog = await load('/api/catalog/movies?v=2&page=1');
  const catalogBody = parseJson(catalog.text);
  expect(catalog, catalog.status === 200 && Array.isArray(catalogBody?.movies) && catalogBody.movies.length > 0, 'is 200 JSON with a movies list');
  expect(catalog, sameCacheControl(catalog.headers.get('cache-control'), PUBLIC_CATALOG_CACHE) && catalog.headers.get('access-control-allow-origin') === '*', `carries the Cache-Control directives ${PUBLIC_CATALOG_CACHE} and Access-Control-Allow-Origin *`);
  expect(catalog, LINK_FIELDS.every((field) => !catalog.text.includes(field)), `contains none of ${LINK_FIELDS.join(', ')}`);
  const movie = await load(`/api/catalog/movie?id=${LIVE_CATALOG_MOVIE}&v=2`);
  const movieBody = parseJson(movie.text);
  expect(movie, movie.status === 200 && Array.isArray(movieBody?.torrents) && movieBody.torrents.length > 0, 'is 200 with the v1 torrent metadata');
  expect(movie, LINK_FIELDS.every((field) => !movie.text.includes(field)), `contains none of ${LINK_FIELDS.join(', ')}`);
  const subscriber = await load('/api/subscriber-catalog/movies?v=2');
  const subscriberBody = parseJson(subscriber.text);
  expect(subscriber, subscriber.status === 401 && sameCacheControl(subscriber.headers.get('cache-control'), 'private, no-store')
    && subscriberBody?.error === 'Sign in to access subscriber catalog data', 'is the v1 sign-in 401 with the Cache-Control directives private, no-store');

  const robots = await load('/robots.txt');
  expect(robots, robots.status === 200 && robots.text.split(/\r?\n/).some((line) => line.trim() === 'Disallow: /api/'), 'disallows /api/');
  const appAds = await load('/app-ads.txt');
  expect(appAds, appAds.status === 200 && appAds.text.includes(ADS_PUBLISHER_ID), `contains ${ADS_PUBLISHER_ID}`);
  const assetLinks = await load('/.well-known/assetlinks.json');
  expect(assetLinks, assetLinks.status === 200, 'is 200');
  const build = await load(BUILD_PATH);
  expect(build, build.status === 200 && buildIdentifier(build.text) !== null, 'is 200 with the build identifier the deploy waits for');

  for (const path of LIVE_LEGAL_FILES) {
    const page = await load(path);
    expect(page, page.status === 200, 'is 200');
    if (preview) expect(page, isPreviewMeta(page.text), `carries the ${PREVIEW_ROBOTS} robots meta on the preview`);
    else expect(page, !isNoindex(page.text, page.headers), 'is indexable in production');
  }
  for (const path of LIVE_LEGAL_REDIRECTS) {
    const page = await reachWithin(path, 1);
    expect(page, page.status === 200, `reaches a 200 page from ${path} in at most one redirect`);
  }

  for (const redirect of redirects) {
    expect({url: redirect.url, status: redirect.status}, isAllowedLocation(redirect.location), `Location ${redirect.location ?? '(none)'} starts with / or ${SITE_ORIGIN}/`);
  }
  return {origin: base.origin, preview, counterpart: isolationOrigin?.origin ?? null, failures, passed, cpuLimited};
}

export function parseLiveArguments(argv: readonly string[]): LiveArguments | null {
  let origin: string | null = null;
  let preview = false;
  let counterpart: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index + 1];
    if (argv[index] === '--origin' && value !== undefined && !value.startsWith('--')) {
      origin = value;
      index += 1;
    } else if (argv[index] === '--counterpart' && value !== undefined && !value.startsWith('--')) {
      counterpart = value;
      index += 1;
    } else if (argv[index] === '--preview') preview = true;
    else return null;
  }
  if (origin === null) return null;
  return counterpart === undefined ? {origin, preview} : {origin, preview, counterpart};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseLiveArguments(process.argv.slice(2));
  if (parsed === null) {
    console.error('usage: node scripts/check-live-web.mts --origin <https-origin> [--preview] [--counterpart <https-origin>]');
    process.exit(2);
  }
  try {
    const {failures, passed, cpuLimited, counterpart} = await checkLiveWeb(parsed.origin, parsed);
    for (const failure of failures) console.error(`FAIL ${failure.url} (${failure.status}): ${failure.assertion}`);
    if (cpuLimited.length > 0) console.log(`CPU limit: ${cpuLimited.length} responses hit the hosting platform's per-request CPU limit and were retried once (a second hit is a failure above): ${cpuLimited.join(', ')}`);
    console.log(`${passed.length} live web assertions passed, ${failures.length} failed on ${parsed.origin}${parsed.preview ? ' (preview)' : ''}${counterpart === null ? '' : `, host isolation against ${counterpart}`}.`);
    if (failures.length > 0) process.exitCode = 1;
  } catch (error) {
    console.error(`FAIL ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
