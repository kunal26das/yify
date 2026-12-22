import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {API_CLIENT_ACCEPT, documentTitle, isAllowedLocation, isNoindex, jsonLdBlocks, linkHrefs, LOADER_DATA_ACCEPT, metaContent, SITE_ORIGIN} from './check-web-export.mjs';

const require = createRequire(import.meta.url);
const {HTML_CACHE} = require('../config/webHeaders.cjs');
const APP_NAME = require('../config/brand.json').appName;

export const ADS_PUBLISHER_ID = 'pub-2292299294214510';
export const LIVE_CATALOG_MOVIE = '8462';
export const LIVE_TITLE = {
  redirect: `/title/movie/${LIVE_CATALOG_MOVIE}`,
  path: `/title/movie/${LIVE_CATALOG_MOVIE}-avengers-infinity-war`,
  loader: `/_expo/loaders/title/movie/${LIVE_CATALOG_MOVIE}`,
};
export const LIVE_HEALTH = {v: 2, ok: true, upstream: 'ok'};
export const LIVE_LEGACY_REDIRECTS = [
  {path: '/show/0069658', location: '/title/tv/69658'},
  {path: '/movies?genre=action&quality=2160p&minimum_rating=7&sort_by=like_count&order_by=asc', location: '/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc'},
];
export const LIVE_SHOW_PATH = '/title/tv/69658';
export const LIVE_LEGAL_FILES = ['/privacy.html', '/terms.html', '/delete-account.html', '/support.html'];
export const LIVE_LEGAL_REDIRECTS = ['/privacy', '/privacy/', '/terms/', '/delete-account/', '/support/'];
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const LINK_FIELDS = ['"hash"', '"url"', '"magnetUrl"', 'magnet:', 'urn:btih:'];
const PUBLIC_CATALOG_CACHE = 'public, max-age=60, s-maxage=300';
const REQUEST_TIMEOUT_MS = 30_000;

function liveOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`--origin must be an absolute URL, received ${value}`);
  }
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw new Error('--origin must use https');
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('--origin must be a bare origin');
  return url;
}

function hasMovieJsonLd(html) {
  try {
    const blocks = jsonLdBlocks(html);
    return blocks.length === 1 && blocks[0]['@type'] === 'Movie';
  } catch {
    return false;
  }
}

function isNoindexNofollow(html) {
  const robots = metaContent(html, 'robots') ?? '';
  return /noindex/.test(robots) && /nofollow/.test(robots);
}

function hasNoindexHeader(headers) {
  return /noindex/i.test(headers.get('x-robots-tag') ?? '');
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function checkLiveWeb(origin, {preview = false} = {}) {
  const base = liveOrigin(origin);
  const failures = [];
  const passed = [];
  const redirects = [];
  async function load(path, init = {}) {
    const url = new URL(path, base);
    try {
      const response = await fetch(url, {redirect: 'manual', ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
      const text = await response.text();
      if (REDIRECT_STATUSES.has(response.status)) redirects.push({url: url.href, status: response.status, location: response.headers.get('location')});
      return {url: url.href, status: response.status, headers: response.headers, text};
    } catch (error) {
      return {url: url.href, status: 'network error', headers: new Headers(), text: '', error: error.message};
    }
  }
  function expect(result, ok, assertion) {
    if (ok && result.error === undefined) passed.push(`${result.url} ${assertion}`);
    else failures.push({url: result.url, status: result.status, assertion: result.error === undefined ? assertion : `${assertion} (${result.error})`});
  }
  async function reachWithin(path, maxRedirects) {
    let result = await load(path);
    for (let hops = 0; REDIRECT_STATUSES.has(result.status) && hops < maxRedirects; hops += 1) {
      result = await load(new URL(result.headers.get('location') ?? '', result.url).href);
    }
    return result;
  }

  const health = await load('/api/v2/health');
  let healthBody = null;
  try {
    healthBody = JSON.parse(health.text);
  } catch {
    healthBody = null;
  }
  expect(health, health.status === 200 && JSON.stringify(healthBody) === JSON.stringify(LIVE_HEALTH), `is 200 with ${JSON.stringify(LIVE_HEALTH)}`);

  const home = await load('/');
  expect(home, home.status === 200 && (home.headers.get('content-type') ?? '').includes('text/html') && (documentTitle(home.text) ?? '').startsWith(APP_NAME), `is 200 HTML whose <title> starts with ${APP_NAME}`);
  if (preview) {
    expect(home, isNoindexNofollow(home.text), 'is noindex,nofollow on the preview alias');
  } else {
    expect(home, !isNoindex(home.text, home.headers), 'has no noindex in production');
  }

  const moved = await load(LIVE_TITLE.redirect);
  expect(moved, moved.status === 301 && moved.headers.get('location') === LIVE_TITLE.path, `answers 301 with the relative Location ${LIVE_TITLE.path}`);
  const title = await load(LIVE_TITLE.path);
  const canonical = `${SITE_ORIGIN}${LIVE_TITLE.path}`;
  expect(title, title.status === 200, 'is 200');
  expect(title, linkHrefs(title.text, 'canonical').includes(canonical), 'has the canonical link');
  expect(title, hasMovieJsonLd(title.text), 'has the Movie JSON-LD');
  expect(title, title.headers.get('cache-control') === HTML_CACHE, `has Cache-Control ${HTML_CACHE}`);
  expect(title, /noindex/i.test(metaContent(title.text, 'robots') ?? '') && hasNoindexHeader(title.headers), 'is noindex in the robots meta and the X-Robots-Tag header');
  const apiClient = await load(LIVE_TITLE.path, {headers: {accept: API_CLIENT_ACCEPT}});
  expect(apiClient, apiClient.status === 200 && linkHrefs(apiClient.text, 'canonical').includes(canonical) && hasMovieJsonLd(apiClient.text), `is the full document (canonical link and Movie JSON-LD) with Accept: ${API_CLIENT_ACCEPT}`);
  if (preview) {
    const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const acceptProbe = `${LIVE_TITLE.path}?accept-probe=${nonce}`;
    await load(acceptProbe, {headers: {accept: LOADER_DATA_ACCEPT}});
    const afterAccept = await load(acceptProbe);
    expect(afterAccept, afterAccept.status === 200 && hasMovieJsonLd(afterAccept.text), `still has the Movie JSON-LD right after an Accept: ${LOADER_DATA_ACCEPT} request for the same URL, so the edge cache never serves the loader-less HTML to every client`);
    const hostProbe = `/?host-probe=${nonce}`;
    const forwarded = await load(hostProbe, {headers: {'x-forwarded-host': 'yify.expo.app'}});
    expect(forwarded, forwarded.status === 200 && !isNoindex(forwarded.text, forwarded.headers), 'is indexable with X-Forwarded-Host: yify.expo.app');
    const afterHost = await load(hostProbe);
    expect(afterHost, isNoindexNofollow(afterHost.text), 'stays noindex,nofollow right after an X-Forwarded-Host: yify.expo.app request for the same URL, so the forwarded host never leaks into the shared cache');
  }

  const missing = await load('/title/movie/999999999');
  expect(missing, missing.status === 404, 'is 404');
  const loader = await load(LIVE_TITLE.loader, {headers: {accept: LOADER_DATA_ACCEPT}});
  expect(loader, loader.status === 200 && loader.text.trim() === 'null' && (loader.headers.get('cache-control') ?? '').includes('no-store'), 'is 200 null with Cache-Control no-store');

  const legacyMovie = await load(`/movie/${LIVE_CATALOG_MOVIE}`);
  expect(legacyMovie, legacyMovie.status === 301 && [LIVE_TITLE.path, LIVE_TITLE.redirect].includes(legacyMovie.headers.get('location')), `answers 301 to ${LIVE_TITLE.path}, or ${LIVE_TITLE.redirect} when the lookup misses its budget`);
  for (const row of LIVE_LEGACY_REDIRECTS) {
    const redirected = await load(row.path);
    expect(redirected, redirected.status === 301 && redirected.headers.get('location') === row.location, `answers 301 with the relative Location ${row.location}`);
  }
  const show = await load(LIVE_SHOW_PATH);
  expect(show, show.status === 200 && hasNoindexHeader(show.headers), 'is 200 with X-Robots-Tag noindex');

  const catalog = await load('/api/catalog/movies?v=2&page=1');
  const catalogBody = parseJson(catalog.text);
  expect(catalog, catalog.status === 200 && Array.isArray(catalogBody?.movies) && catalogBody.movies.length > 0, 'is 200 JSON with a movies list');
  expect(catalog, catalog.headers.get('cache-control') === PUBLIC_CATALOG_CACHE && catalog.headers.get('access-control-allow-origin') === '*', `carries Cache-Control ${PUBLIC_CATALOG_CACHE} and Access-Control-Allow-Origin *`);
  expect(catalog, LINK_FIELDS.every((field) => !catalog.text.includes(field)), `contains none of ${LINK_FIELDS.join(', ')}`);
  const movie = await load(`/api/catalog/movie?id=${LIVE_CATALOG_MOVIE}&v=2`);
  const movieBody = parseJson(movie.text);
  expect(movie, movie.status === 200 && Array.isArray(movieBody?.torrents) && movieBody.torrents.length > 0, 'is 200 with the v1 torrent metadata');
  expect(movie, LINK_FIELDS.every((field) => !movie.text.includes(field)), `contains none of ${LINK_FIELDS.join(', ')}`);
  const subscriber = await load('/api/subscriber-catalog/movies?v=2');
  const subscriberBody = parseJson(subscriber.text);
  expect(subscriber, subscriber.status === 401 && subscriber.headers.get('cache-control') === 'private, no-store'
    && subscriberBody?.error === 'Sign in to access subscriber catalog data', 'is the v1 sign-in 401 with Cache-Control private, no-store');

  const robots = await load('/robots.txt');
  expect(robots, robots.status === 200 && robots.text.split(/\r?\n/).some((line) => line.trim() === 'Disallow: /api/'), 'disallows /api/');
  const appAds = await load('/app-ads.txt');
  expect(appAds, appAds.status === 200 && appAds.text.includes(ADS_PUBLISHER_ID), `contains ${ADS_PUBLISHER_ID}`);
  const assetLinks = await load('/.well-known/assetlinks.json');
  expect(assetLinks, assetLinks.status === 200, 'is 200');

  for (const path of LIVE_LEGAL_FILES) {
    const page = await load(path);
    expect(page, page.status === 200, 'is 200');
  }
  for (const path of LIVE_LEGAL_REDIRECTS) {
    const page = await reachWithin(path, 1);
    expect(page, page.status === 200, `reaches a 200 page from ${path} in at most one redirect`);
  }

  for (const redirect of redirects) {
    expect({url: redirect.url, status: redirect.status}, isAllowedLocation(redirect.location), `Location ${redirect.location ?? '(none)'} starts with / or ${SITE_ORIGIN}/`);
  }
  return {origin: base.origin, preview, failures, passed};
}

export function parseLiveArguments(argv) {
  let origin = null;
  let preview = false;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--origin' && argv[index + 1] !== undefined) {
      origin = argv[index + 1];
      index += 1;
    } else if (argv[index] === '--preview') preview = true;
    else return null;
  }
  return origin === null ? null : {origin, preview};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseLiveArguments(process.argv.slice(2));
  if (parsed === null) {
    console.error('usage: node scripts/check-live-web.mjs --origin <https-origin> [--preview]');
    process.exit(2);
  }
  try {
    const {failures, passed} = await checkLiveWeb(parsed.origin, {preview: parsed.preview});
    for (const failure of failures) console.error(`FAIL ${failure.url} (${failure.status}): ${failure.assertion}`);
    console.log(`${passed.length} live web assertions passed, ${failures.length} failed on ${parsed.origin}${parsed.preview ? ' (preview)' : ''}.`);
    if (failures.length > 0) process.exitCode = 1;
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exitCode = 1;
  }
}
