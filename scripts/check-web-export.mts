import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {dirname, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createContext as createSandbox, runInContext} from 'node:vm';
import type {FindResponse} from '@/core/domain/api';
import type {CatalogHomeResponse, EpisodeRelease, MovieReleasesResponse, MovieSummary, MovieTitleResponse, Release, ShowResponse, ShowSeasonResponse, ShowsResponse, ShowSummary} from '@/core/domain/catalog';
import {CASES} from '../tests/contracts/v1-goldens/harness.mts';
import {
  BUILD_FILE, buildIdentifier, exportFiles, exportIdentifier, groupFreePage, htmlFiles, hydratedCopies, MANIFEST_FILE, perRequestRenderFailures, PREVIEW_ROBOTS, previewHtml, previewManifest, previewRewrites,
} from './finalize-web-export.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const {bannedMatches}: typeof import('../tests/policy/bannedStrings.mts') = createRequire(import.meta.url)('../tests/policy/bannedStrings.mts');
const {CLIENT_ONLY_MESSAGE, FIXTURE_FLAG, FIXTURE_STUB}: typeof import('./metro/serverBundles.mts') = createRequire(import.meta.url)('./metro/serverBundles.mts');
const {HTML_CACHE, NOINDEX}: typeof import('../config/webHeaders.cjs') = createRequire(import.meta.url)('../config/webHeaders.cjs');
const APP_NAME = readJson<{appName: string}>('config/brand.json').appName;

export const SITE_ORIGIN = 'https://yify.expo.app';
export const PREVIEW_HOST = 'yify--v2.expo.app';
const FIXTURE_MOVIE = readJson<MovieTitleResponse>('src/server/fixtures/v2/title.movie.38698.json').title;
const FIXTURE_SHOW = readJson<ShowResponse>('src/server/fixtures/v2/title.tv.910001.json').show;
const FIXTURE_PARTIAL_SHOW = readJson<ShowResponse>('src/server/fixtures/v2/title.tv.9100002.json').show;
const FIXTURE_RELEASES = readJson<MovieReleasesResponse>('src/server/fixtures/v2/releases.movie.38698.json').releases;
const FIXTURE_SEASON = readJson<ShowSeasonResponse>('src/server/fixtures/v2/season.tv.910001.2.json').episodes;
const FIXTURE_SHOW_PAGES = readJson<Readonly<Record<string, ShowsResponse>>>('src/server/fixtures/v2/shows.json');
const FIXTURE_SHOWS = FIXTURE_SHOW_PAGES['1'].results;
export const FIXTURE_SHOW_KEYS = [...new Set(Object.values(FIXTURE_SHOW_PAGES).flatMap((page) => page.results.map((show) => show.key)))];
export const FIXTURE_SHOW_PAGE_NUMBERS = Object.keys(FIXTURE_SHOW_PAGES).map(Number).sort((a, b) => a - b);
export const FIXTURE_DIRECTORY = 'src/server/fixtures/v2';
export const MOVIE_PATH = `/title/movie/${FIXTURE_MOVIE.id}-${FIXTURE_MOVIE.slug}`;
export const SHOW_PATH = `/title/tv/${FIXTURE_SHOW.id}`;
export const SEASON_PATH = `${SHOW_PATH}/season/2`;
export const PARTIAL_SHOW_PATH = `/title/tv/${FIXTURE_PARTIAL_SHOW.id}`;
export const SHOWS_PATH = '/shows';
export const SHOW_TITLE = `${FIXTURE_SHOW.title} (TV series) — where to watch | ${APP_NAME}`;
export const PARTIAL_SHOW_TITLE = `${FIXTURE_PARTIAL_SHOW.title} (TV series) — where to watch | ${APP_NAME}`;
export const SHOWS_TITLE = `Shows | ${APP_NAME}`;
export const NOTICE_TITLE = "Downloads aren't available";
export const NOTICE_COPY = [
  "This app is a browsing companion for discovering movies — ratings, trailers, cast, and release details. The file listings you see here are shown for information only, and downloading them isn't supported in this app.",
  'Many titles are protected by copyright, and we want to keep things safe and legal for everyone. To watch this movie, please check your favorite streaming service, digital store, or local cinema.',
  'Got it',
];
export const NOTICE_TARGETS = [
  {path: MOVIE_PATH, selector: `[role="button"][aria-label="${releaseCardLabel(FIXTURE_RELEASES[0])}"]`, texts: [FIXTURE_RELEASES[0].quality, capitalized(releaseLabel(FIXTURE_RELEASES[0]))]},
  {path: MOVIE_PATH, name: 'download', selector: '[role="button"][aria-label="Download"]', texts: [FIXTURE_RELEASES[0].quality, capitalized(releaseLabel(FIXTURE_RELEASES[0]))]},
  {path: SEASON_PATH, selector: `[role="button"][aria-label^="${episodeCode(FIXTURE_SEASON[0])}. "]`, texts: [episodeCode(FIXTURE_SEASON[0]), 'Episode']},
];
export const HTML_ROUTES = ['/', '/search', '/library', '/you', '/plus', '/settings/browse', '/anime', MOVIE_PATH, SHOW_PATH, SHOWS_PATH];
export const CLIENT_MARKERS = ['api.themoviedb.org', 'TMDB_API_KEY', 'YIFY_API_FIXTURES', 'RNGoogleMobileAds', FIXTURE_FLAG, CLIENT_ONLY_MESSAGE, 'scripts/metro/'];
export const TMDB_KEY_FILE = 'src/server/tmdb/key.ts';
export const LEGAL_PAGES = new Set(['privacy.html', 'privacy/index.html']);
export const MANIFEST_HTML_ROUTES = ['/', '/search', '/library', '/you', '/plus', '/settings/browse', '/anime', '/shows', '/title/movie/[id]', '/title/tv/[id]', '/title/tv/[id]/season/[season]'];
export const MANIFEST_API_ROUTES = [
  '/sitemap.xml',
  '/sitemaps/[name]',
  '/api/catalog/[operation]',
  '/api/subscriber-catalog/[operation]',
  '/api/native-subscriber-catalog/[operation]',
  '/api/availability-alerts/status',
  '/api/v2/home',
  '/api/v2/discover',
  '/api/v2/search',
  '/api/v2/shows',
  '/api/v2/providers',
  '/api/v2/regions',
  '/api/v2/geo',
  '/api/v2/health',
  '/api/v2/title/[type]/[id]',
  '/api/v2/title/[type]/[id]/releases',
  '/api/v2/title/[type]/[id]/season/[season]',
  '/api/v2/availability',
  '/api/v2/find',
  '/api/v2/find/[imdbId]',
  '/api/v2/facts',
  '/api/v2/img/[size]/[file]',
  '/api/v2/anime',
  '/api/v2/anime/access',
  '/__/auth/[...path]',
  '/__/firebase/[...path]',
];
export const REMOVED_ROUTES = ['/person/[id]', '/api/v2/genres', '/api/v2/person/[id]'];
export const MOVIE_DOCUMENT_TITLE = `${FIXTURE_MOVIE.title} (${FIXTURE_MOVIE.year}) — trailer, cast & where to watch | ${APP_NAME}`;
export const SHARE_CARD = {
  title: `${APP_NAME} — Movie Discovery App for the Web`,
  description: 'Discover popular and newly added movies, explore trailers and ratings, and find where to watch. Keep your favorites in a personal watchlist.',
  image: `${SITE_ORIGIN}/og-card.png`,
  width: '1200',
  height: '630',
  alt: `${APP_NAME} — movie discovery app`,
};
export const TEMPLATE_PAGES = [
  {path: MOVIE_PATH, title: `Movie | ${APP_NAME}`, tab: true},
  {path: SHOW_PATH, title: `TV series | ${APP_NAME}`, tab: true},
  {path: SEASON_PATH, title: `Season | ${APP_NAME}`, tab: true},
  {path: '/movie/abc', title: `Opening link | ${APP_NAME}`, tab: false},
  {path: '/show/abc', title: `Opening link | ${APP_NAME}`, tab: false},
];
export const RELEASE_VALUES = [...new Set(readJson<MovieReleasesResponse>('src/server/fixtures/v2/releases.movie.38698.json').releases.map((release) => release.size))];
export const RELEASE_WORDS = /\b(?:seeds|peers|bluray|magnet|torrent)\b|urn:btih/i;
export const STATIC_PAGES = [
  {path: '/', title: `${APP_NAME} — find where to watch movies and TV`, indexable: true},
  {path: '/search', title: `Search | ${APP_NAME}`, indexable: false},
  {path: '/plus', title: `${APP_NAME} Plus | ${APP_NAME}`, indexable: false},
  {path: '/anime', title: `Anime | ${APP_NAME}`, indexable: false, nofollow: true},
  {path: SHOWS_PATH, title: SHOWS_TITLE, indexable: false},
];
export const HOME_CANONICAL = `${SITE_ORIGIN}/`;
export const NOINDEX_PAGES = [
  {path: MOVIE_PATH, robots: 'noindex, nofollow'},
  {path: `/title/movie/${FIXTURE_MOVIE.id}`, robots: 'noindex, nofollow'},
  {path: SHOW_PATH, robots: 'noindex, nofollow'},
  {path: `${SHOW_PATH}-${FIXTURE_SHOW.slug}`, robots: 'noindex, nofollow'},
  {path: SEASON_PATH, robots: 'noindex, nofollow'},
  {path: `${SHOW_PATH}/season/0`, robots: 'noindex, nofollow'},
  {path: PARTIAL_SHOW_PATH, robots: 'noindex, nofollow'},
  {path: SHOWS_PATH, robots: 'noindex, follow'},
  {path: '/anime', robots: 'noindex, nofollow'},
];
export const CANONICAL_REPLACEMENTS = [
  {path: `/title/movie/${FIXTURE_MOVIE.id}`, url: MOVIE_PATH},
  {path: `/title/movie/${FIXTURE_MOVIE.id}-matrix?ref=share`, url: `${MOVIE_PATH}?ref=share`},
];
export const CLIENT_NOT_FOUND_PATHS = [
  {path: '/title/movie/999999', template: `Movie | ${APP_NAME}`, title: APP_NAME, heading: "Couldn't load this movie", text: 'This movie is no longer available in the catalog.'},
  {path: '/title/tv/abc', template: `TV series | ${APP_NAME}`, title: `Series — ${APP_NAME}`, heading: 'Series not found', text: 'This series is not listed in the catalog. Browse other shows or try again.'},
  {path: '/title/tv/9999999', template: `TV series | ${APP_NAME}`, title: `Series — ${APP_NAME}`, heading: 'Series not found', text: 'This series is not listed in the catalog. Browse other shows or try again.'},
];
export const SERVER_NOT_FOUND_PATHS = ['/person/6384-keanu-reeves', '/no-such-page', `/_expo/loaders/title/movie/${FIXTURE_MOVIE.id}`, '/_expo/loaders/title/movie/999999'];
export const LEGAL_REDIRECTS = ['/privacy', '/privacy/', '/terms/', '/delete-account/', '/support/'];
export const GUIDE_PAGE = {paths: ['/guide', '/guide/', '/guide.html'], title: `How ${APP_NAME} works · ${APP_NAME}`, canonical: `${SITE_ORIGIN}/guide.html`, widths: [1280, 390]};

export interface PublicPage {
  path: string;
  title: string;
  canonical: string;
  tall?: boolean;
}

export const PUBLIC_PAGES: PublicPage[] = [
  {path: '/privacy.html', title: `Privacy Policy · ${APP_NAME}`},
  {path: '/terms.html', title: `Terms of Use · ${APP_NAME}`},
  {path: '/support.html', title: `Plus and support · ${APP_NAME}`},
  {path: '/delete-account.html', title: `Delete your account · ${APP_NAME}`},
  {path: '/licenses.html', title: `Open-source licenses · ${APP_NAME}`, tall: true},
].map((page) => ({...page, canonical: `${SITE_ORIGIN}${page.path}`}));
export const STATIC_SITEMAP_URLS = ['/', '/guide.html', '/privacy.html', '/terms.html', '/support.html'].map((path) => `${SITE_ORIGIN}${path}`);
export const RETIRED_SITEMAPS = ['/sitemaps/movie-1.xml', '/sitemaps/tv-1.xml', '/sitemaps/person-1.xml'];
export const LEGACY_REDIRECT_ROWS = [
  {path: `/movie/${FIXTURE_MOVIE.id}`, location: MOVIE_PATH, status: 200},
  {path: '/movie/999999', location: '/title/movie/999999', status: 200, text: CLIENT_NOT_FOUND_PATHS[0].text},
  {path: '/show/0069658', location: '/title/tv/69658', status: 200, text: CLIENT_NOT_FOUND_PATHS[2].text},
  {path: `/show/0${FIXTURE_SHOW.id}`, location: SHOW_PATH, status: 200},
  {path: '/movies?genre=action&quality=2160p&minimum_rating=7&sort_by=like_count&order_by=asc', location: '/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc', status: 200},
  {path: '/movies?query=the%20matrix&genre=sci-fi&minimum_rating=7.4&sort_by=rating&quality=1080p&focus=search', location: '/search?q=the%20matrix&genre=sci-fi&quality=1080p&rating=7&sort=rating', status: 200},
];
export const CLIENT_LEGACY_ROWS = [
  {path: '/movie/abc', destination: '/movie/abc', text: `This link is from an older version of ${APP_NAME}`},
  {path: '/show/abc', destination: '/show/abc', text: `This link is from an older version of ${APP_NAME}`},
];
export const QUERY_KEPT_REDIRECTS: Partial<Record<string, string>> = {'/journal': '?tab=insights', '/upgrade': '?source=website'};
export const LOADER_DATA_ACCEPT = 'application/json';
export const API_CLIENT_ACCEPT = 'application/json, text/plain, */*';
export const ACCEPT_VARIANTS = [LOADER_DATA_ACCEPT, API_CLIENT_ACCEPT, 'text/html'];
export const TITLED_PATHS = [
  {path: SEASON_PATH, title: `Season | ${APP_NAME}`},
  {path: '/movie/abc', title: `Opening link | ${APP_NAME}`},
  {path: '/show/abc', title: `Opening link | ${APP_NAME}`},
  {path: '/no-such-page', title: APP_NAME},
];
export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
export const BROWSER_PAGES = [
  {path: '/', title: STATIC_PAGES[0].title},
  {path: '/search', title: STATIC_PAGES[1].title},
  {path: MOVIE_PATH, title: MOVIE_DOCUMENT_TITLE, name: FIXTURE_MOVIE.title, texts: ['Available qualities']},
  {path: SHOW_PATH, title: SHOW_TITLE, name: FIXTURE_SHOW.title},
  {path: SEASON_PATH, title: `Season 2 — ${FIXTURE_SHOW.title} | ${APP_NAME}`, name: 'Season 2'},
  {path: PARTIAL_SHOW_PATH, title: PARTIAL_SHOW_TITLE, name: FIXTURE_PARTIAL_SHOW.title, texts: ['Episode releases unavailable', 'Episode releases couldn’t load']},
  {path: SHOWS_PATH, title: SHOWS_TITLE, name: FIXTURE_SHOWS[0].title, texts: [latestLabel(FIXTURE_SHOWS[0])]},
  {path: '/library', title: `Watchlist | ${APP_NAME}`},
  {path: '/you', title: `You | ${APP_NAME}`},
];
export const BROWSER_WIDTHS = [1280, 390];
export const SERVER_BUDGET_BYTES = 5_000_000;
export const SERVER_CONTRIBUTOR_LIMIT = 8;
export const UNMAPPED_CONTRIBUTOR = '(unmapped)';
export const RUNTIME_CONTRIBUTOR = '(runtime)';
export const RENDER_P50_BUDGET_MS = 150;
export const HOST_RESOLVER_RULES = 'MAP * ~NOTFOUND , EXCLUDE 127.0.0.1';
export const GENRE_RAIL_REACH_SCREENS = 2;
export const FIRST_GENRE_RAIL = 'Action';
export const NAV_WIDTHS = [{width: 360, nav: 'bar'}, {width: 700, nav: 'rail'}, {width: 1280, nav: 'header'}];
export const TELEMETRY_HOSTS = ['*.ingest.us.sentry.io', '*.google-analytics.com', '*.analytics.google.com', 'www.googletagmanager.com'];
export const SERVICE_HOSTS = [...TELEMETRY_HOSTS, '*.googleapis.com', '*.firebaseapp.com', '*.firebaseio.com', '*.revenuecat.com'];
export const PROGRAMMATIC_REQUEST_TYPES = new Set(['Fetch', 'XHR', 'EventSource', 'WebSocket', 'Ping', 'Preflight']);
export const WELCOME_KEY = 'v2.welcome';
export const WELCOME_LINES = [`Welcome to ${APP_NAME}`, `${APP_NAME} is for adults aged 18 and over.`, 'I am 18 or older', 'Usage analytics', 'Privacy policy', 'Terms and conditions', `About ${APP_NAME}`, 'Continue'];
export const PRELUDE_POLYFILLS = ['Array.prototype.at', 'Array.prototype.findLast', 'Array.prototype.findLastIndex', 'Array.prototype.toSpliced', 'Object.hasOwn'];
const PRELUDE_PROBE = "(() => { try { return JSON.stringify([[1, 2, 3].findLast((n) => n < 3), [1, 2, 3].findLastIndex((n) => n > 3), [1, 2, 3].at(-1), [1, 2, 3].toSpliced(1, 1), Object.hasOwn({a: 1}, 'a')]); } catch (error) { return String(error); } })()";

const TEXT_FILE = /\.(?:js|mjs|cjs|map|css|html|json|txt|xml|webmanifest|svg)$/;
const READY_TIMEOUT_MS = 90_000;
const THEME_SETTLE_MS = 1000;
const THEME_SCRIPT_DELAY_MS = 750;
const WELCOME_HOLD_MS = 2500;
const WELCOME_RESUME_MS = 15_000;
const CLICK_THROUGH_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 30_000;
const RENDER_SAMPLES = 15;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const HYDRATION_ERROR = /hydrat|did not match|server rendered HTML|Minified React error #(?:418|423|425)/i;
const ENTITIES: Partial<Record<string, string>> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};

export type EpisodeNumber = Pick<EpisodeRelease, 'season' | 'episode'>;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function episodeCode(episode: EpisodeNumber): string {
  return episode.season === 0 && episode.episode === 0 ? 'Release' : `S${pad2(episode.season)}E${pad2(episode.episode)}`;
}

export function releaseLabel(release: Pick<Release, 'type' | 'codec'>): string {
  return [release.type, release.codec].map((part) => part.trim()).filter((part) => part !== '').join(' · ') || 'Release';
}

export function releaseCardLabel(release: Pick<Release, 'quality' | 'type' | 'codec' | 'size'>): string {
  return `${release.quality} ${releaseLabel(release)}, ${release.size}`;
}

export function capitalized(text: string): string {
  return text.replace(/(^|\s)(\S)/g, (match: string, space: string, letter: string) => `${space}${letter.toUpperCase()}`);
}

export function latestLabel(show: {latestEpisode: EpisodeNumber}): string {
  const {season, episode} = show.latestEpisode;
  return season === 0 && episode === 0 ? 'New releases' : `Latest ${episodeCode(show.latestEpisode)}`;
}

function readJson<Value>(path: string): Value {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
}

function delay(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

function hostMatches(hostname: string, pattern: string): boolean {
  return pattern.startsWith('*.') ? hostname.endsWith(pattern.slice(1)) : hostname === pattern;
}

export interface NetworkEntry {
  url: string;
  type: string;
}

export function serviceRequests(entries: readonly NetworkEntry[], origin: string): string[] {
  const local = new URL(origin).origin;
  return entries.filter(({url, type}) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (PROGRAMMATIC_REQUEST_TYPES.has(type)) return true;
    if (parsed.origin !== local) return SERVICE_HOSTS.some((pattern) => hostMatches(parsed.hostname, pattern));
    const path = parsed.pathname;
    return path.startsWith('/_expo/loaders/') || path.startsWith('/__/') || (path.startsWith('/api/') && !path.startsWith('/api/v2/img/'));
  }).map(({url}) => url);
}

export function apiRequests(entries: readonly NetworkEntry[], origin: string): string[] {
  const local = new URL(origin).origin;
  return entries.filter(({url, type}) => PROGRAMMATIC_REQUEST_TYPES.has(type) && url.startsWith(`${local}/api/`)).map(({url}) => url);
}

export function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const {port} = server.address() as AddressInfo;
      server.close(() => resolvePort(port));
    });
  });
}

interface ChildExit {
  code: number | string | null | undefined;
  signal: NodeJS.Signals | null;
}

export interface ServedExport {
  origin: string;
  dist: string;
  stop: () => Promise<void>;
  output: string[];
}

export async function serveExport(distDirectory: string): Promise<ServedExport> {
  const dist = resolve(ROOT, distDirectory);
  if (!existsSync(join(dist, 'server')) || !existsSync(join(dist, 'client'))) {
    throw new Error(`${relative(ROOT, dist) || dist} is not a server-output web export (expected client/ and server/). Run yarn export:web first.`);
  }
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const output: string[] = [];
  const child = spawn(process.execPath, [join(ROOT, 'node_modules/expo/bin/cli'), 'serve', dist, '--port', String(port)], {
    cwd: ROOT,
    env: {...process.env, YIFY_API_FIXTURES: '1', CI: '1', EXPO_NO_TELEMETRY: '1'},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => output.push(String(chunk)));
  child.stderr.on('data', (chunk) => output.push(String(chunk)));
  let exited = null as ChildExit | null;
  child.on('exit', (code, signal) => {
    exited = {code, signal};
  });
  const stop = async () => {
    if (exited !== null) return;
    child.kill('SIGTERM');
    for (let waited = 0; exited === null && waited < 5000; waited += 100) await delay(100);
    if (exited === null) child.kill('SIGKILL');
  };
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited !== null) throw new Error(`expo serve exited (${exited.code ?? exited.signal}) before it answered:\n${output.join('')}`);
    try {
      const response = await fetch(`${origin}/api/v2/health`, {headers: {connection: 'close'}, signal: AbortSignal.timeout(2000)});
      await response.arrayBuffer();
      return {origin, dist, stop, output};
    } catch {
      await delay(250);
    }
  }
  await stop();
  throw new Error(`expo serve did not answer within ${READY_TIMEOUT_MS / 1000} s:\n${output.join('')}`);
}

export async function request(origin: string, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('connection', 'close');
  return fetch(new URL(path, origin), {redirect: 'manual', ...init, headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
}

interface ErrorChain {
  cause?: unknown;
  code?: unknown;
}

export function describeError(error: unknown): string {
  const parts: string[] = [];
  for (let current = error as ErrorChain | null | undefined; current !== undefined && current !== null && parts.length < 8; current = current.cause as ErrorChain | null | undefined) {
    const message = current instanceof Error ? current.message : String(current);
    const code = typeof current === 'object' && typeof current.code === 'string' && !message.includes(current.code) ? ` (${current.code})` : '';
    parts.push(`${message}${code}`);
  }
  return parts.join(' <- ');
}

export function fixtureExportDirectory(distDirectory: string, fixtures: string | null = null): string {
  return fixtures ?? `${distDirectory.replace(/[\\/]+$/, '')}-fixtures`;
}

export function filesUnder(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match: string, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? match;
    return String.fromCodePoint(code[1].toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1)));
  });
}

export function visibleText(html: string): string {
  return decodeEntities(html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function documentTitles(html: string): string[] {
  return [...html.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map((match) => decodeEntities(match[1].trim()));
}

export function documentTitle(html: string): string | null {
  return documentTitles(html)[0] ?? null;
}

export type Attributes = Partial<Record<string, string>>;

export function tagAttributes(html: string, name: string): Attributes[] {
  return [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map((match) => {
    const values: Attributes = {};
    for (const attribute of match[1].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      values[attribute[1].toLowerCase()] = decodeEntities(attribute[2] ?? attribute[3] ?? attribute[4] ?? '');
    }
    return values;
  });
}

function headOf(html: string): string {
  const end = html.search(/<\/head>/i);
  return end < 0 ? html : html.slice(0, end);
}

export function metaContent(html: string, key: string): string | null {
  const tag = tagAttributes(headOf(html), 'meta').find((attributes) => attributes.name === key || attributes.property === key);
  return tag?.content ?? null;
}

export function linkHrefs(html: string, rel: string): (string | undefined)[] {
  return tagAttributes(headOf(html), 'link')
    .filter((attributes) => (attributes.rel ?? '').toLowerCase().split(/\s+/).includes(rel))
    .map((attributes) => attributes.href);
}

export function jsonLdBlocks(html: string): unknown[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((match) => JSON.parse(match[1]));
}

export function loaderDataKeys(html: string): string[] | null {
  const match = /globalThis\.__EXPO_ROUTER_LOADER_DATA__ = JSON\.parse\(("(?:[^"\\]|\\.)*")\);/.exec(html);
  if (match === null) return null;
  return Object.keys(JSON.parse(JSON.parse(match[1])));
}

export function isNoindex(html: string, headers?: Headers | null): boolean {
  return /noindex/i.test(metaContent(html, 'robots') ?? '') || /noindex/i.test(headers?.get?.('x-robots-tag') ?? '');
}

export interface BootColors {
  light: string;
  dark: string;
}

export function bootColors(html: string): BootColors | null {
  const match = /\}\)\((\{"prefsKey":[^<]*?\})\);/.exec(html);
  if (match === null) return null;
  const config: {light?: unknown; dark?: unknown} = JSON.parse(match[1]);
  return typeof config.light === 'string' && typeof config.dark === 'string' ? {light: config.light, dark: config.dark} : null;
}

export function routePattern(page: string): string {
  const segments = page.split(/[?#]/)[0].split('/').filter((segment) => segment !== '' && !/^\(.*\)$/.test(segment));
  const path = `/${segments.join('/')}`.replace(/\/index$/, '');
  return path === '' ? '/' : path;
}

export interface ManifestRoute {
  page: string;
  file?: string;
  namedRegex?: string;
  routeKeys?: Record<string, string>;
  loader?: string;
}

export interface PageHeaderRule {
  namedRegex: string;
  headers?: Record<string, string | null | undefined>;
}

export interface RoutesManifest {
  htmlRoutes?: ManifestRoute[];
  apiRoutes?: ManifestRoute[];
  notFoundRoutes?: ManifestRoute[];
  redirects?: ManifestRoute[];
  rewrites?: ManifestRoute[];
  middleware?: {file?: string};
  rendering?: {mode?: string};
  headers?: Record<string, string>;
  pageHeaders?: PageHeaderRule[];
}

export interface StaticExportManifest extends RoutesManifest {
  htmlRoutes: ManifestRoute[];
  notFoundRoutes: ManifestRoute[];
}

export function missingRoutes(manifest: RoutesManifest): {html: string[]; api: string[]} {
  const html = new Set((manifest.htmlRoutes ?? []).map((route) => routePattern(route.page)));
  const api = new Set((manifest.apiRoutes ?? []).map((route) => routePattern(route.page)));
  return {
    html: MANIFEST_HTML_ROUTES.filter((route) => !html.has(route)),
    api: MANIFEST_API_ROUTES.filter((route) => !api.has(route)),
  };
}

export function removedRoutes(manifest: RoutesManifest): string[] {
  const present = new Set([...(manifest.htmlRoutes ?? []), ...(manifest.apiRoutes ?? [])].map((route) => routePattern(route.page)));
  return REMOVED_ROUTES.filter((route) => present.has(route));
}

export function resolvePageHeaders(manifest: RoutesManifest, path: string): Partial<Record<string, string>> {
  const merged: Partial<Record<string, string>> = Object.fromEntries(Object.entries(manifest.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]));
  for (const rule of manifest.pageHeaders ?? []) {
    if (!new RegExp(rule.namedRegex).test(path)) continue;
    for (const [name, value] of Object.entries(rule.headers ?? {})) if (value !== null && value !== undefined) merged[name.toLowerCase()] = value;
  }
  return merged;
}

export function cacheDirectives(value: string | null | undefined): string[] {
  return (value ?? '').split(',').map((directive) => directive.trim().toLowerCase()).filter(Boolean).sort();
}

export function sameCacheControl(actual: string | null | undefined, expected: string | null | undefined): boolean {
  return JSON.stringify(cacheDirectives(actual)) === JSON.stringify(cacheDirectives(expected));
}

export function securityHeaderFailures(label: string, read: (name: string) => string | null | undefined): string[] {
  const failures: string[] = [];
  const csp = read('content-security-policy') ?? '';
  if (!csp.includes("frame-ancestors 'none'")) failures.push(`${label}: content-security-policy lacks frame-ancestors 'none' (${csp || 'absent'})`);
  if (!(read('content-security-policy-report-only') ?? '').includes('report-uri')) failures.push(`${label}: content-security-policy-report-only is ${read('content-security-policy-report-only') ?? 'absent'}`);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if ((read(name) ?? '').toLowerCase() !== value) failures.push(`${label}: ${name} is ${read(name) ?? 'absent'}, expected ${value}`);
  }
  return failures;
}

export function urlGroups(routes: readonly ManifestRoute[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const route of routes) {
    const key = routePattern(groupFreePage(route.page));
    groups.set(key, [...(groups.get(key) ?? []), route.page]);
  }
  return groups;
}

export function staticExportFailures(manifest: StaticExportManifest, serverDirectory: string): string[] {
  const failures = perRequestRenderFailures(manifest, serverDirectory).map((failure) => `routes.json: ${failure}`);
  for (const [url, pages] of urlGroups(manifest.htmlRoutes ?? [])) {
    if (pages.length !== 1) failures.push(`routes.json: ${url} has ${pages.length} htmlRoutes (${pages.join(', ')}); finalize keeps only the copy the client hydrates`);
  }
  const kept = new Set<ManifestRoute>(hydratedCopies(manifest.htmlRoutes ?? []));
  for (const route of manifest.htmlRoutes ?? []) if (!kept.has(route)) failures.push(`routes.json: ${route.page} is not the grouped copy the client hydrates`);
  if (typeof manifest.middleware?.file !== 'string') failures.push('routes.json: the legacy redirect middleware is missing');
  return failures;
}

export function titleFailures(dist: string): string[] {
  const failures: string[] = [];
  for (const file of [...htmlFiles(join(dist, 'server')), ...htmlFiles(join(dist, 'client'))] as string[]) {
    const titles = documentTitles(readFileSync(file, 'utf8'));
    if (titles.length !== 1 || titles[0] === '') failures.push(`${displayDirectory(file)}: has ${titles.length} <title> elements${titles.length === 1 ? ' and it is empty' : ''}; every exported page has exactly one`);
  }
  return failures;
}

export function robotsMetas(html: string): string[] {
  return tagAttributes(headOf(html), 'meta').filter((attributes) => attributes.name === 'robots').map((attributes) => attributes.content ?? '');
}

export function previewExportFailures(preview: string, dist: string): string[] {
  const failures: string[] = [];
  const label = displayDirectory(preview);
  const distLabel = displayDirectory(dist);
  const previewListing: string[] = exportFiles(preview);
  const distListing: string[] = exportFiles(dist);
  const only = (left: readonly string[], right: readonly string[]) => left.filter((file) => !right.includes(file));
  for (const file of only(previewListing, distListing)) failures.push(`${label}/${file} is not in ${distLabel}`);
  for (const file of only(distListing, previewListing)) failures.push(`${distLabel}/${file} is missing from ${label}`);
  const rewritten = new Set<string>(previewRewrites(distListing));
  for (const file of previewListing.filter((entry) => distListing.includes(entry))) {
    const actual = readFileSync(join(preview, file));
    const original = readFileSync(join(dist, file));
    if (!rewritten.has(file)) {
      if (!actual.equals(original)) failures.push(`${label}/${file} differs from ${distLabel}; only the HTML files and routes.json may change`);
      continue;
    }
    if (file === MANIFEST_FILE) {
      if (JSON.stringify(JSON.parse(actual.toString('utf8'))) !== JSON.stringify(previewManifest(JSON.parse(original.toString('utf8'))))) failures.push(`${label}/${file} is not ${distLabel}'s routes.json with the preview robots rules`);
      continue;
    }
    const html = actual.toString('utf8');
    if (html !== previewHtml(original.toString('utf8'))) failures.push(`${label}/${file} is not ${distLabel}'s page with the preview robots meta`);
    const metas = robotsMetas(html);
    if (metas.length !== 1 || metas[0] !== PREVIEW_ROBOTS) failures.push(`${label}/${file}: robots meta ${JSON.stringify(metas)}, expected exactly ["${PREVIEW_ROBOTS}"]`);
  }
  if (namedBuild(preview) === null) failures.push(`${label}/${BUILD_FILE} names no build, so the deploy could not tell when the preview alias serves this export`);
  const manifest: RoutesManifest & Record<string, unknown> = JSON.parse(readFileSync(join(preview, MANIFEST_FILE), 'utf8'));
  const original: RoutesManifest & Record<string, unknown> = JSON.parse(readFileSync(join(dist, MANIFEST_FILE), 'utf8'));
  if (JSON.stringify(manifest.headers) !== JSON.stringify(original.headers)) failures.push(`${label}: the global headers differ from ${distLabel}, so API responses would change`);
  if (Object.keys(manifest.headers ?? {}).some((name) => name.toLowerCase() === 'x-robots-tag')) failures.push(`${label}: the global headers carry X-Robots-Tag, which would reach API responses`);
  for (const key of Object.keys({...manifest, ...original})) {
    if (key !== 'pageHeaders' && JSON.stringify(manifest[key]) !== JSON.stringify(original[key])) failures.push(`${label}: routes.json ${key} differs from ${distLabel}`);
  }
  const paths = [...new Set([...(manifest.htmlRoutes ?? []).map((route) => samplePath(route.page)), '/no-such-page', '/_expo/loaders/title/movie/1'])];
  for (const path of paths) {
    const robots = resolvePageHeaders(manifest, path)['x-robots-tag'];
    if (robots !== PREVIEW_ROBOTS) failures.push(`${label}: ${path} would answer X-Robots-Tag ${robots ?? 'absent'}, expected ${PREVIEW_ROBOTS}`);
  }
  return failures;
}

export function samplePath(page: string): string {
  return routePattern(groupFreePage(page)).replace(/\[\.\.\.[^\]]+\]/g, 'a/b').replace(/\[[^\]]+\]/g, '1');
}

export function isAllowedLocation(location: unknown): boolean {
  if (typeof location !== 'string' || location === '') return false;
  if (location.startsWith('/')) return !location.startsWith('//') && !location.startsWith('/\\');
  return location.startsWith(`${SITE_ORIGIN}/`);
}

export function localTarget(location: string, origin: string): URL {
  const url = new URL(location, origin);
  return url.origin === SITE_ORIGIN ? new URL(`${url.pathname}${url.search}`, origin) : url;
}

export function hasGroupSegments(path: string | null | undefined): boolean {
  return /\/\([^/]+\)/.test((path ?? '').split(/[?#]/)[0]);
}

export function sameDestination(actual: string, expected: string): boolean {
  const left = new URL(actual, SITE_ORIGIN);
  const right = new URL(expected, SITE_ORIGIN);
  const query = (url: URL) => [...url.searchParams.entries()].map(([key, value]) => `${key}=${value}`).sort().join('&');
  return routePattern(left.pathname) === routePattern(right.pathname) && query(left) === query(right);
}

export interface PageResponse {
  status: number;
  contentType: string;
  html: string;
}

export function guideFailures(path: string, {status, contentType, html}: PageResponse): string[] {
  if (status !== 200 || !contentType.includes('text/html')) return [`${path}: expected the guide as a 200 HTML page within one redirect, received ${status} ${contentType || 'without a content type'}`];
  const failures: string[] = [];
  const title = documentTitle(html);
  if (title !== GUIDE_PAGE.title) failures.push(`${path}: reached "${title ?? '(no title)'}", expected the guide "${GUIDE_PAGE.title}"`);
  if (!linkHrefs(html, 'canonical').includes(GUIDE_PAGE.canonical)) failures.push(`${path}: the page has no canonical link to ${GUIDE_PAGE.canonical}`);
  return failures;
}

export function publicPageFailures(page: PublicPage, {status, contentType, html}: PageResponse): string[] {
  if (status !== 200 || !contentType.includes('text/html')) return [`${page.path}: expected a 200 HTML page, received ${status} ${contentType || 'without a content type'}`];
  const failures: string[] = [];
  const title = documentTitle(html);
  if (title !== page.title) failures.push(`${page.path}: reached "${title ?? '(no title)'}", expected "${page.title}"`);
  if (!linkHrefs(html, 'canonical').includes(page.canonical)) failures.push(`${page.path}: the page has no canonical link to ${page.canonical}`);
  return failures;
}

export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))];
}

export const FIXTURE_DIRECTORIES = ['src/server/fixtures/v2', 'src/server/sources/fixtures'];
export const TEST_ONLY_FIXTURES = ['src/server/sources/fixtures/loaderRecordings.json'];

export type Fingerprints = ReadonlyMap<string, string[]>;

export function fixtureFingerprints(directories: string | readonly string[] = FIXTURE_DIRECTORIES.map((directory) => join(ROOT, directory))): Map<string, string[]> {
  const fingerprints = new Map<string, string[]>();
  for (const file of [directories].flat().flatMap((directory) => filesUnder(directory)).filter((path) => path.endsWith('.json')).sort()) {
    const canonical = JSON.stringify(JSON.parse(readFileSync(file, 'utf8')));
    fingerprints.set(canonical, [...(fingerprints.get(canonical) ?? []), relative(ROOT, file).split(sep).join('/')]);
  }
  return fingerprints;
}

export function expectedFixtures(fingerprints: Fingerprints = fixtureFingerprints()): string[] {
  return [...fingerprints.values()].flat().filter((name) => !TEST_ONLY_FIXTURES.includes(name)).sort();
}

function literalEnd(source: string, start: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quote !== null) {
      if (character === '\\') index += 1;
      else if (character === quote) quote = null;
    } else if (character === '"' || character === "'" || character === '`') quote = character;
    else if (character === '{' || character === '[') depth += 1;
    else if (character === '}' || character === ']') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return source.length;
}

const JSON_MODULE = /__d\(function\((?:\w+,){4}(\w+)(?:,\w+)*\)\{\1\.exports=(?=[{[])/g;
const LITERAL_SANDBOX = createSandbox(Object.create(null));

function literalValue(literal: string): string | null {
  try {
    return JSON.stringify(runInContext(`(${literal})`, LITERAL_SANDBOX, {timeout: 1000}));
  } catch {
    return null;
  }
}

export interface FixtureModule {
  names: string[];
  bytes: number;
}

export function fixtureModules(source: string, fingerprints: ReadonlyMap<string | null, string[]>): FixtureModule[] {
  const found: FixtureModule[] = [];
  for (const match of source.matchAll(JSON_MODULE)) {
    const start = match.index + match[0].length;
    const literal = source.slice(start, literalEnd(source, start));
    const names = fingerprints.get(literalValue(literal));
    if (names !== undefined) found.push({names, bytes: Buffer.byteLength(literal)});
  }
  return found;
}

export function fixtureModuleBytes(source: string, fingerprints: Fingerprints): number {
  return fixtureModules(source, fingerprints).reduce((total, {bytes}) => total + bytes, 0);
}

export interface ServerBundleSize {
  bytes: number;
  maps: number;
  fixtureBytes: number;
  fixtureBundles: number;
  fixtures: string[];
}

export function serverBundleSize(dist: string, fingerprints: Fingerprints = fixtureFingerprints()): ServerBundleSize {
  let bytes = 0;
  let maps = 0;
  let fixtureBytes = 0;
  let fixtureBundles = 0;
  const fixtures = new Set<string>();
  for (const file of filesUnder(join(dist, 'server'))) {
    const size = statSync(file).size;
    if (file.endsWith('.map')) {
      maps += size;
      continue;
    }
    bytes += size;
    if (!file.endsWith('.js')) continue;
    const found = fixtureModules(readFileSync(file, 'utf8'), fingerprints);
    if (found.length === 0) continue;
    fixtureBundles += 1;
    for (const module of found) {
      fixtureBytes += module.bytes;
      for (const name of module.names) fixtures.add(name);
    }
  }
  return {bytes, maps, fixtureBytes, fixtureBundles, fixtures: [...fixtures].sort()};
}

export interface Contributor {
  name: string;
  bytes: number;
}

export function contributorSummary(contributors: readonly Contributor[], limit = SERVER_CONTRIBUTOR_LIMIT): string {
  return contributors.slice(0, limit).map(({name, bytes}) => `${name} ${bytes}`).join(', ') || 'none attributed';
}

export interface BudgetOptions {
  label?: string;
  budget?: number;
  limit?: number;
}

export function serverBudgetFailure(size: Pick<ServerBundleSize, 'bytes'>, contributors: readonly Contributor[], {label = 'dist/server', budget = SERVER_BUDGET_BYTES, limit = SERVER_CONTRIBUTOR_LIMIT}: BudgetOptions = {}): string | null {
  if (size.bytes <= budget) return null;
  return `${label}: ${size.bytes} bytes without source maps, ${size.bytes - budget} bytes over the ${budget} byte budget of C3.3 S1-4. Largest contributors, in bytes summed over every server bundle: ${contributorSummary(contributors, limit)}`;
}

export function productionFixtureFailure(size: Pick<ServerBundleSize, 'fixtures' | 'fixtureBytes' | 'fixtureBundles'>, label = 'dist/server'): string | null {
  if (size.fixtures.length === 0) return null;
  return `${label}: carries fixture data from ${size.fixtures.join(', ')} (${size.fixtureBytes} bytes in ${size.fixtureBundles} bundles); production exports resolve the fixture modules to ${FIXTURE_STUB} unless ${FIXTURE_FLAG}=1`;
}

export function fixtureExportFailure(size: Pick<ServerBundleSize, 'fixtures'>, expected: readonly string[], label = 'dist-fixtures/server'): string | null {
  const missing = expected.filter((name) => !size.fixtures.includes(name));
  if (missing.length === 0) return null;
  return `${label}: lacks ${missing.length} of the ${expected.length} fixtures the page checks and the click-through read: ${missing.join(', ')}`;
}

export function namedBuild(dist: string): string | null {
  const file = join(dist, BUILD_FILE);
  return existsSync(file) ? buildIdentifier(readFileSync(file, 'utf8')) : null;
}

export function buildFileFailure(dist: string, label = displayDirectory(dist)): string | null {
  const named = namedBuild(dist);
  const expected = exportIdentifier(dist);
  if (named === expected) return null;
  return `${label}/${BUILD_FILE} ${named === null ? 'names no build' : `names build ${named}`}, but the export's client and server files hash to ${expected}, so the deploy could not tell this export from the one it replaces. Run node scripts/finalize-web-export.mts ${label} after the last change to the export`;
}

export function clientDifferences(dist: string, fixtureDist: string): string[] {
  const listing = (root: string) => new Map(filesUnder(join(root, 'client')).map((file): [string, string] => [relative(join(root, 'client'), file).split(sep).join('/'), file]).filter(([path]) => `client/${path}` !== BUILD_FILE));
  const production = listing(dist);
  const fixtures = listing(fixtureDist);
  const differences: string[] = [];
  for (const [path, file] of production) {
    if (!fixtures.has(path)) differences.push(`${path} is only in the production export`);
    else if (!readFileSync(file).equals(readFileSync(fixtures.get(path)!))) differences.push(`${path} differs`);
  }
  for (const path of fixtures.keys()) {
    if (!production.has(path)) differences.push(`${path} is only in the fixture export`);
  }
  return differences;
}

const VLQ_DIGITS = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((character, index): [string, number] => [character, index]));

export type Segment = [column: number, source: number];

export function mappingLines(mappings: string): Segment[][] {
  const lines: Segment[][] = [[]];
  let column = 0;
  let source = 0;
  let fields: number[] = [];
  let value = 0;
  let scale = 1;
  const endSegment = () => {
    if (fields.length === 0) return;
    column += fields[0];
    if (fields.length > 1) source += fields[1];
    lines[lines.length - 1].push([column, fields.length > 1 ? source : -1]);
    fields = [];
  };
  for (const character of mappings) {
    if (character === ',' || character === ';') {
      endSegment();
      if (character === ';') {
        lines.push([]);
        column = 0;
      }
      continue;
    }
    const digit = VLQ_DIGITS.get(character);
    if (digit === undefined) throw new Error(`invalid source map mapping character ${JSON.stringify(character)}`);
    value += (digit % 32) * scale;
    if (digit >= 32) {
      scale *= 32;
      continue;
    }
    fields.push(value % 2 === 1 ? -Math.floor(value / 2) : Math.floor(value / 2));
    value = 0;
    scale = 1;
  }
  endSegment();
  return lines;
}

export function contributorName(source: string): string {
  const path = source.startsWith('\0shim:') ? `/node_modules/${source.slice('\0shim:'.length)}` : source;
  const packageAt = path.lastIndexOf('node_modules/');
  if (packageAt >= 0) {
    const [scope, name] = path.slice(packageAt + 'node_modules/'.length).split('/');
    return scope.startsWith('@') && name !== undefined ? `${scope}/${name}` : scope;
  }
  if (!path.startsWith('/')) return RUNTIME_CONTRIBUTOR;
  const segments = path.slice(1).split(/[/?]/);
  if (segments[0] !== 'src') return segments[0];
  return segments.slice(0, Math.max(2, Math.min(3, segments.length - 1))).join('/');
}

export interface SourceMap {
  sources?: string[];
  mappings?: string;
}

export function bundleContributions(code: string, map: SourceMap, fixtureBytes: (text: string) => number = () => 0): Map<string, number> {
  const totals = new Map<string, number>();
  const add = (name: string, bytes: number) => {
    if (bytes > 0) totals.set(name, (totals.get(name) ?? 0) + bytes);
  };
  const names = (map.sources ?? []).map(contributorName);
  const segmentsByLine = mappingLines(map.mappings ?? '');
  const lines = code.split('\n');
  lines.forEach((text, index) => {
    const newline = index < lines.length - 1 ? 1 : 0;
    const ascii = !/[^\x00-\x7f]/.test(text);
    const bytes = (start: number, end: number) => (ascii ? Math.max(0, end - start) : Buffer.byteLength(text.slice(start, end)));
    const mapped = (segmentsByLine[index] ?? []).filter(([column, source]) => source >= 0 && column < text.length);
    if (mapped.length === 0) {
      add(UNMAPPED_CONTRIBUTOR, bytes(0, text.length) + newline - fixtureBytes(text));
      return;
    }
    mapped.forEach(([column, source], position) => {
      const last = position === mapped.length - 1;
      add(names[source] ?? UNMAPPED_CONTRIBUTOR, bytes(position === 0 ? 0 : column, last ? text.length : mapped[position + 1][0]) + (last ? newline : 0));
    });
  });
  return totals;
}

export function groupContributors(totals: ReadonlyMap<string, number>): Contributor[] {
  const scopes = new Map<string, number>();
  for (const name of totals.keys()) {
    const scope = /^(@[^/]+)\/[^/]+$/.exec(name)?.[1];
    if (scope !== undefined) scopes.set(scope, (scopes.get(scope) ?? 0) + 1);
  }
  const grouped = new Map<string, number>();
  for (const [name, bytes] of totals) {
    const scope = /^(@[^/]+)\/[^/]+$/.exec(name)?.[1];
    const label = scope !== undefined && scopes.get(scope)! > 1 ? `${scope}/*` : name;
    grouped.set(label, (grouped.get(label) ?? 0) + bytes);
  }
  return [...grouped].map(([name, bytes]) => ({name, bytes})).sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

export function serverContributors(dist: string, fingerprints: Fingerprints = fixtureFingerprints()): Contributor[] {
  const totals = new Map<string, number>();
  const fixtureBytes = (source: string) => fixtureModuleBytes(source, fingerprints);
  for (const file of filesUnder(join(dist, 'server')).filter((path) => path.endsWith('.js'))) {
    const code = readFileSync(file, 'utf8');
    const mapFile = `${file}.map`;
    const contributions = existsSync(mapFile)
      ? bundleContributions(code, JSON.parse(readFileSync(mapFile, 'utf8')), fixtureBytes)
      : new Map([[UNMAPPED_CONTRIBUTOR, Buffer.byteLength(code) - fixtureBytes(code)]]);
    for (const [name, bytes] of contributions) totals.set(name, (totals.get(name) ?? 0) + bytes);
  }
  return groupContributors(totals);
}

export function hexToRgb(hex: string): string | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (match === null) return null;
  return `rgb(${match.slice(1).map((pair) => Number.parseInt(pair, 16)).join(', ')})`;
}

export interface ThemeFrame {
  t: number;
  root: boolean;
  theme: string | null;
  surface: string;
  background: string;
  screen: string | null;
  themeColor: string | null;
  hydrated: boolean;
}

export type ThemePhase = 'before hydration' | 'while hydrating' | 'after hydration';

export function themeFramePhase(frame: Pick<ThemeFrame, 'root' | 'hydrated'>): ThemePhase {
  if (frame.hydrated) return 'after hydration';
  return frame.root ? 'while hydrating' : 'before hydration';
}

export function themeFrameFailures(frames: ThemeFrame[], theme: string, surface: string, settleMs = THEME_SETTLE_MS): string[] {
  if (!Array.isArray(frames) || frames.length === 0) return ['no frame was recorded'];
  const hex = surface.toLowerCase();
  const rgb = hexToRgb(surface);
  const wrong = (frame: ThemeFrame) => frame.theme !== theme
    || (frame.surface ?? '').toLowerCase() !== hex
    || (frame.themeColor ?? '').toLowerCase() !== hex
    || frame.background !== rgb
    || (frame.screen !== null && frame.screen !== undefined && frame.screen !== rgb);
  const failures: string[] = [];
  const bad = frames.filter(wrong);
  if (bad.length > 0) {
    const first = bad[0];
    const index = frames.indexOf(first);
    failures.push(`${bad.length} of ${frames.length} frames were not ${theme} ${surface}; the first is frame ${index} (t = ${first.t} ms, ${themeFramePhase(first)}), which painted ${JSON.stringify({theme: first.theme, surface: first.surface, background: first.background, screen: first.screen, themeColor: first.themeColor})}`);
  }
  if (themeFramePhase(frames[0]) !== 'before hydration') failures.push(`no frame was sampled before hydration (${frames.length} frames)`);
  const hydratedAt = frames.find((frame) => frame.hydrated)?.t;
  if (hydratedAt === undefined) failures.push(`no frame was sampled after hydration (${frames.length} frames)`);
  else if (frames[frames.length - 1].t - hydratedAt < settleMs) failures.push(`sampling stopped ${frames[frames.length - 1].t - hydratedAt} ms after hydration, before ${settleMs} ms`);
  return failures;
}

export function titleDetailPath(path: string | null | undefined): string | null {
  const match = /^\/title\/(movie|tv)\/(\d{1,10})(?:-[a-z0-9-]*)?$/.exec(path ?? '');
  return match === null ? null : `/api/v2/title/${match[1]}/${match[2]}`;
}

export function tmdbPublicKey(source = readFileSync(join(ROOT, TMDB_KEY_FILE), 'utf8')): string {
  const match = /TMDB_PUBLIC_KEY = '([0-9a-f]{32})'/.exec(source);
  if (match === null) throw new Error(`${TMDB_KEY_FILE}: no TMDB_PUBLIC_KEY constant to scan the client files for`);
  return match[1];
}

export function releaseLeaks(html: string): string[] {
  const found = RELEASE_VALUES.filter((value) => html.includes(value));
  const word = RELEASE_WORDS.exec(html);
  return word === null ? found : [...found, word[0]];
}

export interface NavigationFrame {
  path: string;
  screens: number;
  mains: number;
  header: string;
}

export interface Verdict {
  first: number;
  failures: string[];
  notes: string[];
}

export function clientNavigationVerdict(frames: readonly Pick<NavigationFrame, 'screens' | 'header'>[], name: string, detailAvailable: boolean): Verdict {
  const failures: string[] = [];
  const notes: string[] = [];
  const initial = frames[0]?.screens ?? 1;
  const first = frames.findIndex((frame) => frame.screens > initial);
  if (first < 0) return {first, failures: ['client navigation: the title screen never mounted'], notes};
  if (!frames[first].header.includes(name)) {
    const notFoundFirst = !detailAvailable && frames[first].header !== '' && !frames.slice(first).some((frame) => frame.header.includes(name));
    if (notFoundFirst) notes.push(`client navigation: the export has no detail for "${name}", so its not-found page ("${frames[first].header}") painted on the first title frame`);
    else failures.push(`client navigation: the first title frame shows "${frames[first].header}" without "${name}"`);
    return {first, failures, notes};
  }
  const lost = frames.findIndex((frame, index) => index > first && !frame.header.includes(name));
  if (lost < 0) return {first, failures, notes};
  const replaced = frames.slice(lost);
  const blank = replaced.findIndex((frame) => frame.header === '');
  if (detailAvailable) failures.push(`client navigation: title frame ${lost} lost the header text`);
  else if (blank >= 0) failures.push(`client navigation: title frame ${lost + blank} has no header text`);
  else if (replaced.some((frame) => frame.header.includes(name))) failures.push(`client navigation: the header text came back after the not-found page replaced it at frame ${lost}`);
  else notes.push(`client navigation: the export has no detail for "${name}", so its not-found page ("${replaced[0].header}") replaced the header at frame ${lost}`);
  return {first, failures, notes};
}

export type FixtureReader = <Value>(name: string) => Value | null;

export type FindFixture = Partial<Record<string, FindResponse>>;

export function fixtureFile<Value>(name: string): Value | null {
  const path = join(ROOT, FIXTURE_DIRECTORY, name);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

export interface ClickThroughPlan {
  heroes: number[];
  rail: number | null;
  show: {id: number; imdbId: string} | null;
}

export function clickThroughPlan(read: FixtureReader = fixtureFile): ClickThroughPlan {
  const home: Partial<CatalogHomeResponse> = read<CatalogHomeResponse>('home.json') ?? {};
  const find: FindFixture = read<FindFixture>('find.json') ?? {};
  const items = (home.rails ?? []).flatMap<MovieSummary | ShowSummary>((rail) => rail.items ?? []);
  const heroes = (home.hero ?? []).filter((item) => item.type === 'movie').map((item) => item.id);
  const rail = items.find((item) => item.type === 'movie' && !heroes.includes(item.id))?.id ?? null;
  const show = items.find((item): item is ShowSummary => item.type === 'tv' && find[item.imdbId] !== undefined) ?? null;
  return {heroes, rail, show: show === null ? null : {id: show.id, imdbId: show.imdbId}};
}

function moviePattern(ids: readonly number[]): string {
  return `^/title/movie/(?:${ids.join('|')})(?:-[a-z0-9-]*)?$`;
}

export interface ClickThroughExpectation {
  label: string;
  pattern: string;
  heading: string | null;
  headingRequired: boolean;
  texts: string[];
  selectors: string[];
  artwork: string[];
  missing: string | null;
}

export function homeExpectation(plan: ClickThroughPlan): ClickThroughExpectation {
  return {label: 'Home', pattern: '^/$', heading: null, headingRequired: false, texts: [], selectors: [`a[href="/title/movie/${plan.rail}"], a[href^="/title/movie/${plan.rail}-"]`], artwork: [], missing: null};
}

export function movieExpectation(id: number, read: FixtureReader = fixtureFile): ClickThroughExpectation {
  const body = read<MovieTitleResponse>(`title.movie.${id}.json`);
  return {label: `movie ${id}`, pattern: moviePattern([id]), heading: body?.title.title ?? null, headingRequired: true, texts: [], selectors: [], artwork: [], missing: body === null ? `title.movie.${id}.json` : null};
}

export function showExpectation(id: number, imdbId: string, read: FixtureReader = fixtureFile): ClickThroughExpectation {
  const body = read<ShowResponse>(`title.tv.${id}.json`);
  const artwork = read<FindFixture>('find.json')?.[imdbId]?.artwork ?? null;
  return {
    label: `show ${id}`,
    pattern: `^/title/tv/${id}$`,
    heading: artwork?.title || body?.show.title || null,
    headingRequired: true,
    texts: artwork?.overview ? [artwork.overview.slice(0, 60)] : [],
    selectors: [],
    artwork: [artwork?.posterPath, artwork?.backdropPath].filter(Boolean) as string[],
    missing: body === null ? `title.tv.${id}.json` : null,
  };
}

export function seasonExpectation(showId: number, season: number, read: FixtureReader = fixtureFile): ClickThroughExpectation {
  const body = read<ShowSeasonResponse>(`season.tv.${showId}.${season}.json`);
  const first = body?.episodes?.[0];
  return {
    label: `season ${season} of show ${showId}`,
    pattern: `^/title/tv/${showId}/season/${season}$`,
    heading: null,
    headingRequired: true,
    texts: [],
    selectors: first === undefined ? [] : [`[role="button"][aria-label^="${episodeCode(first)}. "]`],
    artwork: [],
    missing: body === null ? `season.tv.${showId}.${season}.json` : null,
  };
}

export function showsExpectation(): ClickThroughExpectation {
  return {label: SHOWS_PATH, pattern: `^${SHOWS_PATH}$`, heading: 'Shows', headingRequired: true, texts: [FIXTURE_SHOWS[0].title], selectors: [], artwork: [], missing: null};
}

export interface ScreenState {
  path: string;
  headings: string[];
  text: string;
  found: string[];
}

export function clickThroughVerdict(expected: ClickThroughExpectation, state: ScreenState | null, requested: readonly string[] = []): string[] {
  if (expected.missing !== null) return [`${expected.label}: linked from the click-through but ${expected.missing} is not a fixture`];
  if (state === null) return [`${expected.label}: the page state could not be read`];
  const failures: string[] = [];
  if (!new RegExp(expected.pattern).test(state.path)) failures.push(`${expected.label}: the browser is at ${state.path}`);
  if (expected.headingRequired && state.headings.length === 0) failures.push(`${expected.label}: no visible level-1 heading`);
  if (expected.heading !== null && !state.headings.some((heading) => heading.includes(expected.heading!))) failures.push(`${expected.label}: the visible level-1 headings are ${JSON.stringify(state.headings)}, not "${expected.heading}"`);
  for (const text of expected.texts) if (!state.text.includes(text)) failures.push(`${expected.label}: "${text}" is not on the page`);
  for (const selector of expected.selectors) if (!state.found.includes(selector)) failures.push(`${expected.label}: nothing matches ${selector}`);
  if (expected.artwork.length > 0 && !requested.some((url) => expected.artwork.some((path) => url.endsWith(path)))) failures.push(`${expected.label}: none of its artwork (${expected.artwork.join(', ')}) was requested`);
  return failures;
}

export interface ErrorPageState {
  path: string;
  headings: string[];
  inAlert: boolean;
  occurrences: number;
}

export function errorPageVerdict(label: string, state: ErrorPageState | null): string[] {
  if (state === null) return [`${label}: the error page never rendered`];
  if (state.headings.length !== 1) return [`${label}: ${state.headings.length} visible level-1 headings ${JSON.stringify(state.headings)}, expected one`];
  const failures: string[] = [];
  if (!state.inAlert) failures.push(`${label}: the level-1 heading "${state.headings[0]}" is outside the alert`);
  if (state.occurrences !== 1) failures.push(`${label}: "${state.headings[0]}" shows ${state.occurrences} times on the page`);
  return failures;
}

export interface ResponseEntry {
  url: string;
  status: number;
}

export function titleApiErrors(responses: readonly ResponseEntry[]): string[] {
  return responses.filter((response) => new URL(response.url).pathname.startsWith('/api/v2/title/') && response.status >= 400).map((response) => `${new URL(response.url).pathname} answered ${response.status}`);
}

export interface TimelineEntry {
  url: string;
  start: number;
  end: number | null;
}

export function maxInFlight(entries: readonly Pick<TimelineEntry, 'start' | 'end'>[]): number {
  const edges = entries.flatMap((entry) => [[entry.start, 1], [entry.end ?? Number.POSITIVE_INFINITY, -1]]);
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0;
  let peak = 0;
  for (const [, change] of edges) {
    current += change;
    peak = Math.max(peak, current);
  }
  return peak;
}

export interface GenreStep {
  offset: number;
  actionTop: number | null;
  requests: string[];
}

export function genreRailVerdict(steps: readonly GenreStep[], viewport: number, inFlight = 1): Verdict {
  const failures: string[] = [];
  const notes: string[] = [];
  if (inFlight > 1) failures.push(`${inFlight} genre rail requests were in flight at once; Home reads one page at a time`);
  const idle = steps[0]?.requests ?? [];
  if (idle.length > 0) failures.push(`the cold Home requested ${idle.length} genre rail page${idle.length === 1 ? '' : 's'} before any scroll (${idle.join(', ')})`);
  const first = steps.findIndex((step) => step.requests.length > 0);
  if (first < 0) {
    failures.push('no genre rail was requested after scrolling to the end of Home');
    return {first, failures, notes};
  }
  const params = new URLSearchParams(steps[first].requests[0].split('?')[1] ?? '');
  if (params.get('genre') !== 'action' || params.get('page') !== '1') failures.push(`the first genre request was ${steps[first].requests[0]}, expected the first page of ${FIRST_GENRE_RAIL}`);
  const {actionTop, offset} = steps[first];
  if (actionTop === null) notes.push(`the ${FIRST_GENRE_RAIL} heading was not on the page when its rail was requested at scroll ${offset} px`);
  else if (actionTop > viewport * GENRE_RAIL_REACH_SCREENS) failures.push(`${FIRST_GENRE_RAIL} was requested at scroll ${offset} px while its heading was ${actionTop - viewport} px below the fold, more than one screen away`);
  else notes.push(`${FIRST_GENRE_RAIL} was requested at scroll ${offset} px, when its heading came within ${Math.max(0, actionTop - viewport)} px below the fold`);
  return {first, failures, notes};
}

type AppPlugin = string | [name: string, options?: unknown];

type AdsPlugin = [name: string, options?: {androidAppId?: string}];

function adsPublisherId(): string | null {
  const plugin = readJson<{expo: {plugins: AppPlugin[]}}>('app.json').expo.plugins.find((entry): entry is AdsPlugin => Array.isArray(entry) && entry[0] === 'react-native-google-mobile-ads');
  const match = /^ca-app-pub-(\d+)~/.exec(plugin?.[1]?.androidAppId ?? '');
  return match ? `pub-${match[1]}` : null;
}

export interface Row {
  check: string;
  path: string;
  status: string | number;
  detail: string | null;
}

interface Redirect {
  path: string;
  status: number;
  location: string | null;
}

interface Hop {
  status: number;
  location: string;
}

interface FollowResult {
  response: Response;
  hops: Hop[];
  url: URL;
  body: string;
}

interface CheckContext {
  origin: string;
  manifest: RoutesManifest;
  failures: string[];
  notes: string[];
  rows: Row[];
  redirects: Redirect[];
  fetchPage: (path: string, init?: RequestInit) => Promise<Response>;
  follow: (path: string, maxRedirects: number, init?: RequestInit) => Promise<FollowResult>;
}

function createContext(origin: string, manifest: RoutesManifest): CheckContext {
  const failures: string[] = [];
  const notes: string[] = [];
  const rows: Row[] = [];
  const redirects: Redirect[] = [];
  const fetchPage = async (path: string, init: RequestInit = {}) => {
    const response = await request(origin, path, init);
    if (REDIRECT_STATUSES.has(response.status)) redirects.push({path, status: response.status, location: response.headers.get('location')});
    return response;
  };
  const follow = async (path: string, maxRedirects: number, init: RequestInit = {}): Promise<FollowResult> => {
    let target = new URL(path, origin);
    const hops: Hop[] = [];
    for (;;) {
      const response = await fetchPage(`${target.pathname}${target.search}`, init);
      if (!REDIRECT_STATUSES.has(response.status) || hops.length >= maxRedirects) {
        return {response, hops, url: target, body: await response.text()};
      }
      await response.arrayBuffer();
      const location = response.headers.get('location') ?? '';
      hops.push({status: response.status, location});
      target = localTarget(location, origin);
      if (target.origin !== new URL(origin).origin) return {response, hops, url: target, body: ''};
    }
  };
  return {origin, manifest, failures, notes, rows, redirects, fetchPage, follow};
}

function checkHeaders(context: CheckContext, path: string, response: Response, {page = false}: {page?: boolean} = {}): void {
  context.failures.push(...securityHeaderFailures(path, (name) => response.headers.get(name)));
  if (page && !sameCacheControl(response.headers.get('cache-control'), HTML_CACHE)) context.failures.push(`${path}: Cache-Control is ${response.headers.get('cache-control') ?? 'absent'}, expected the directives of ${HTML_CACHE}`);
}

function checkManifest(context: CheckContext): void {
  const {html, api} = missingRoutes(context.manifest);
  for (const route of html) context.failures.push(`routes.json: htmlRoutes has no ${route}`);
  for (const route of api) context.failures.push(`routes.json: apiRoutes has no ${route}`);
  for (const route of removedRoutes(context.manifest)) context.failures.push(`routes.json: still serves the removed route ${route}`);
  context.rows.push({check: 'route manifest', path: 'routes.json', status: '-', detail: `${context.manifest.htmlRoutes?.length ?? 0} html, ${context.manifest.apiRoutes?.length ?? 0} api`});
  const pages = [...MANIFEST_HTML_ROUTES.map((route) => route.replace(/\[[^\]]+\]/g, '1')), '/no-such-page'];
  for (const path of pages) {
    const headers = resolvePageHeaders(context.manifest, path);
    context.failures.push(...securityHeaderFailures(`routes.json headers for ${path}`, (name) => headers[name]));
    if (!sameCacheControl(headers['cache-control'], HTML_CACHE)) context.failures.push(`routes.json headers for ${path}: Cache-Control is ${headers['cache-control'] ?? 'absent'}, expected ${HTML_CACHE}`);
  }
  for (const page of NOINDEX_PAGES) {
    const robots = resolvePageHeaders(context.manifest, page.path)['x-robots-tag'];
    if (robots !== NOINDEX) context.failures.push(`routes.json headers for ${page.path}: X-Robots-Tag is ${robots ?? 'absent'}, expected ${NOINDEX}`);
  }
  if (resolvePageHeaders(context.manifest, '/')['x-robots-tag'] !== undefined) context.failures.push('routes.json headers for /: Home carries X-Robots-Tag, so production Home would not be indexable');
  context.rows.push({check: 'page headers', path: 'routes.json', status: '-', detail: `${pages.length} page paths carry CSP, report-only CSP, nosniff, referrer-policy, permissions-policy and ${HTML_CACHE}`});
}

function checkStaticExport(context: CheckContext, dist: string, label: string): void {
  const manifest: StaticExportManifest = JSON.parse(readFileSync(join(dist, MANIFEST_FILE), 'utf8'));
  const failures = [...staticExportFailures(manifest, join(dist, 'server')).map((failure) => `${label}/${failure}`), ...titleFailures(dist)];
  context.failures.push(...failures);
  const pages = (manifest.htmlRoutes ?? []).length + (manifest.notFoundRoutes ?? []).length;
  context.rows.push({check: 'per-request render', path: `${label}/server`, status: failures.length === 0 ? 'none' : 'fail', detail: `${pages} prerendered pages, ${(manifest.htmlRoutes ?? []).filter((route) => route.loader).length} loaders, rendering ${manifest.rendering?.mode ?? 'absent'}, one route per URL, one <title> in each of ${htmlFiles(join(dist, 'server')).length + htmlFiles(join(dist, 'client')).length} HTML files`});
}

async function checkHtmlRoutes(context: CheckContext): Promise<void> {
  for (const path of HTML_ROUTES) {
    const response = await context.fetchPage(path);
    const html = await response.text();
    const type = response.headers.get('content-type') ?? '';
    const titles = documentTitles(html);
    context.rows.push({check: 'html route', path, status: response.status, detail: `${Buffer.byteLength(html)} bytes, ${titles[0] ?? '(no title)'}`});
    if (response.status !== 200) context.failures.push(`${path}: expected HTTP 200, received ${response.status}`);
    if (!type.includes('text/html')) context.failures.push(`${path}: expected text/html, received ${type || 'no content type'}`);
    if (!/<div[^>]*\bid="root"/.test(html)) context.failures.push(`${path}: the server HTML has no root element (<div id="root">)`);
    if (titles.length !== 1) context.failures.push(`${path}: expected exactly one <title>, found ${titles.length}`);
    if ((html.match(/\bid="main"/g) ?? []).length !== 1) context.failures.push(`${path}: expected exactly one id="main"`);
    if (visibleText(html).includes('18+')) context.failures.push(`${path}: the page text contains "18+"`);
    if (/aria-modal="true"/.test(html)) context.failures.push(`${path}: the server HTML renders a modal over the page`);
    if (safeJsonLdBlocks(html).length > 0) context.failures.push(`${path}: the page carries JSON-LD`);
    if (loaderDataKeys(html) !== null) context.failures.push(`${path}: the page embeds loader data`);
    checkHeaders(context, path, response, {page: true});
  }
  for (const page of STATIC_PAGES) {
    const response = await context.fetchPage(page.path);
    const html = await response.text();
    if (documentTitle(html) !== page.title) context.failures.push(`${page.path}: <title> is "${documentTitle(html)}", expected "${page.title}" from its export-time generateMetadata`);
    if (isNoindex(html, response.headers) === page.indexable) context.failures.push(`${page.path}: expected ${page.indexable ? 'an indexable page' : 'robots noindex'}`);
    if (page.nofollow && !/nofollow/.test(metaContent(html, 'robots') ?? '')) context.failures.push(`${page.path}: expected robots noindex, nofollow`);
    if (page.indexable) {
      if (JSON.stringify(linkHrefs(html, 'canonical')) !== JSON.stringify([HOME_CANONICAL])) context.failures.push(`${page.path}: canonical links ${JSON.stringify(linkHrefs(html, 'canonical'))}, expected ["${HOME_CANONICAL}"]`);
      if (metaContent(html, 'og:url') !== HOME_CANONICAL || metaContent(html, 'og:image') !== SHARE_CARD.image) context.failures.push(`${page.path}: og:url ${metaContent(html, 'og:url') ?? 'absent'} and og:image ${metaContent(html, 'og:image') ?? 'absent'}, expected ${HOME_CANONICAL} and ${SHARE_CARD.image}`);
    } else if (linkHrefs(html, 'canonical').length > 0) context.failures.push(`${page.path}: a noindex page carries a canonical link`);
  }
}

export interface TemplatePage {
  path: string;
  title: string;
  tab: boolean;
}

export function templateFailures(page: TemplatePage, html: string, headers: Headers | null): string[] {
  const failures: string[] = [];
  const fail = (message: string) => failures.push(`${page.path}: ${message}`);
  if (documentTitle(html) !== page.title) fail(`<title> is "${documentTitle(html)}", expected "${page.title}"`);
  if (robotsMetas(html).join() !== 'noindex, nofollow') fail(`robots meta is ${JSON.stringify(robotsMetas(html))}, expected ["noindex, nofollow"]`);
  if (linkHrefs(html, 'canonical').length > 0) fail(`carries canonical links ${JSON.stringify(linkHrefs(html, 'canonical'))}; a template has no canonical`);
  if (metaContent(html, 'og:url') !== null) fail(`carries og:url ${metaContent(html, 'og:url')}; a template has none`);
  const expected = {
    description: SHARE_CARD.description,
    'og:site_name': APP_NAME,
    'og:title': SHARE_CARD.title,
    'og:description': SHARE_CARD.description,
    'og:type': 'website',
    'og:image': SHARE_CARD.image,
    'og:image:width': SHARE_CARD.width,
    'og:image:height': SHARE_CARD.height,
    'og:image:alt': SHARE_CARD.alt,
    'twitter:card': 'summary_large_image',
    'twitter:title': SHARE_CARD.title,
    'twitter:description': SHARE_CARD.description,
    'twitter:image': SHARE_CARD.image,
  };
  for (const [key, value] of Object.entries(expected)) if (metaContent(html, key) !== value) fail(`${key} is ${JSON.stringify(metaContent(html, key))}, expected ${JSON.stringify(value)}`);
  if (safeJsonLdBlocks(html).length > 0) fail('carries JSON-LD');
  if (loaderDataKeys(html) !== null) fail('embeds loader data');
  const leaks = releaseLeaks(html);
  if (leaks.length > 0) fail(`carries release values: ${leaks.join(', ')}`);
  if (page.tab) {
    if (!visibleText(html).includes('Loading title')) fail('does not render the title template ("Loading title")');
    if (!/<a\b[^>]*href="\/"[^>]*aria-current="page"/.test(html)) fail('does not render inside the Home tab (no current Home tab link)');
  }
  if (headers !== null) {
    if (headers.get('x-robots-tag') !== NOINDEX && page.tab) fail(`X-Robots-Tag is ${headers.get('x-robots-tag') ?? 'absent'}, expected ${NOINDEX}`);
    if (!sameCacheControl(headers.get('cache-control'), HTML_CACHE)) fail(`Cache-Control is ${headers.get('cache-control') ?? 'absent'}, expected ${HTML_CACHE}`);
  }
  return failures;
}

async function checkTemplatePages(context: CheckContext): Promise<void> {
  for (const page of TEMPLATE_PAGES) {
    const response = await context.fetchPage(page.path);
    const html = await response.text();
    if (response.status !== 200) context.failures.push(`${page.path}: expected HTTP 200, received ${response.status}`);
    context.failures.push(...templateFailures(page, html, response.headers));
    const head = await context.fetchPage(page.path, {method: 'HEAD'});
    await head.arrayBuffer();
    for (const name of ['cache-control', 'x-robots-tag', 'content-security-policy']) {
      if (head.headers.get(name) !== response.headers.get(name)) context.failures.push(`${page.path}: HEAD ${name} is ${head.headers.get(name)}, GET answered ${response.headers.get(name)}`);
    }
    checkHeaders(context, page.path, response, {page: true});
    context.rows.push({check: 'template page', path: page.path, status: response.status, detail: `${documentTitle(html)}, robots ${robotsMetas(html).join() || 'none'}, X-Robots-Tag ${response.headers.get('x-robots-tag') ?? 'none'}, share card ${metaContent(html, 'og:image') ?? 'none'}, HEAD ${head.status}`});
  }
}

function safeJsonLdBlocks(html: string): unknown[] {
  try {
    return jsonLdBlocks(html);
  } catch {
    return [];
  }
}

export function headerDifferences(left: Headers, right: Headers): string[] {
  const names = new Set([...left.keys(), ...right.keys()].filter((name) => name !== 'date'));
  return [...names].filter((name) => left.get(name) !== right.get(name)).map((name) => `${name}: ${right.get(name) ?? 'absent'} instead of ${left.get(name) ?? 'absent'}`);
}

async function checkAcceptInvariance(context: CheckContext): Promise<void> {
  const paths = [...new Set([...HTML_ROUTES, ...TEMPLATE_PAGES.map((page) => page.path), ...CLIENT_NOT_FOUND_PATHS.map((row) => row.path), ...CANONICAL_REPLACEMENTS.map((row) => row.path), '/no-such-page'])];
  let compared = 0;
  for (const path of paths) {
    const plain = await context.fetchPage(path);
    const body = await plain.text();
    for (const accept of ACCEPT_VARIANTS) {
      const variant = await context.fetchPage(path, {headers: {accept}});
      const text = await variant.text();
      compared += 1;
      if (variant.status !== plain.status || text !== body) context.failures.push(`${path} with Accept: ${accept}: answered ${variant.status} with ${text === body ? 'the same' : 'a different'} body; a page is one file for every request`);
      const differences = headerDifferences(plain.headers, variant.headers);
      if (differences.length > 0) context.failures.push(`${path} with Accept: ${accept}: headers differ (${differences.join('; ')})`);
    }
  }
  context.rows.push({check: 'Accept invariance', path: `${paths.length} page paths`, status: '-', detail: `${compared} Accept variants (${ACCEPT_VARIANTS.join(' | ')}) answered the same status, headers and bytes as a plain request; no page varies by Accept`});
}

async function checkDocumentErrors(context: CheckContext): Promise<void> {
  for (const row of CLIENT_NOT_FOUND_PATHS) {
    const response = await context.fetchPage(row.path);
    const html = await response.text();
    if (response.status !== 200) context.failures.push(`${row.path}: expected the 200 template the client turns into the not-found page, received ${response.status}`);
    if (documentTitle(html) !== row.template) context.failures.push(`${row.path}: <title> is "${documentTitle(html)}", expected the template "${row.template}"`);
    if (!isNoindex(html, response.headers)) context.failures.push(`${row.path}: the template is not noindex`);
    checkHeaders(context, row.path, response, {page: true});
    context.rows.push({check: 'client not found', path: row.path, status: response.status, detail: `template ${documentTitle(html) ?? '(no title)'}; the browser check reads "${row.heading}"`});
  }
  for (const path of SERVER_NOT_FOUND_PATHS) {
    const response = await context.fetchPage(path);
    const html = await response.text();
    if (response.status !== 404) context.failures.push(`${path}: expected HTTP 404, received ${response.status}`);
    if (!(response.headers.get('content-type') ?? '').includes('text/html') || !/<html/i.test(html)) context.failures.push(`${path}: the 404 has no HTML body`);
    if (documentTitles(html).length !== 1) context.failures.push(`${path}: the 404 has ${documentTitles(html).length} <title> elements`);
    checkHeaders(context, path, response, {page: true});
    context.rows.push({check: 'not found', path, status: response.status, detail: documentTitle(html) ?? '(no title)'});
  }
  for (const {path} of CANONICAL_REPLACEMENTS) {
    const response = await context.fetchPage(path);
    const html = await response.text();
    if (response.status !== 200 || response.headers.get('location') !== null) context.failures.push(`${path}: expected the 200 movie template the client replaces in place, received ${response.status} ${response.headers.get('location') ?? ''}`);
    if (documentTitle(html) !== TEMPLATE_PAGES[0].title) context.failures.push(`${path}: <title> is "${documentTitle(html)}", expected "${TEMPLATE_PAGES[0].title}"`);
    context.rows.push({check: 'canonical template', path, status: response.status, detail: 'no server redirect; the browser check replaces the URL in place'});
  }
}

async function checkNoindexPages(context: CheckContext): Promise<void> {
  for (const page of NOINDEX_PAGES) {
    const response = await context.fetchPage(page.path);
    const html = await response.text();
    const fail = (message: string) => context.failures.push(`${page.path}: ${message}`);
    if (response.status !== 200) fail(`expected HTTP 200 without a redirect, received ${response.status} ${response.headers.get('location') ?? ''}`);
    if (response.headers.get('x-robots-tag') !== NOINDEX) fail(`X-Robots-Tag is ${response.headers.get('x-robots-tag') ?? 'absent'}, expected ${NOINDEX}`);
    if (robotsMetas(html).join() !== page.robots) fail(`robots meta is ${JSON.stringify(robotsMetas(html))}, expected ["${page.robots}"]`);
    if (linkHrefs(html, 'canonical').length > 0) fail(`canonical links ${JSON.stringify(linkHrefs(html, 'canonical'))}; noindex pages carry none`);
    if (safeJsonLdBlocks(html).length > 0) fail('the page carries JSON-LD');
    if (loaderDataKeys(html) !== null) fail('the page embeds loader data');
    checkHeaders(context, page.path, response, {page: true});
    context.rows.push({check: 'noindex page', path: page.path, status: response.status, detail: `X-Robots-Tag ${response.headers.get('x-robots-tag') ?? 'absent'}, robots ${robotsMetas(html).join() || 'none'}, ${documentTitle(html) ?? '(no title)'}`});
  }
}

async function checkFiles(context: CheckContext): Promise<void> {
  const robots = await context.fetchPage('/robots.txt');
  const robotsText = await robots.text();
  const robotsLines = robotsText.split(/\r?\n/).map((line) => line.trim());
  if (robots.status !== 200 || !robotsLines.includes('Disallow: /api/')) context.failures.push('/robots.txt: no "Disallow: /api/"');
  if (robotsLines.some((line) => /^Disallow:\s*\/_expo/i.test(line))) context.failures.push('/robots.txt: disallows /_expo/');
  if (!robotsLines.includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`)) context.failures.push('/robots.txt: no Sitemap line for the production sitemap index');
  const index = await context.fetchPage('/sitemap.xml');
  const indexXml = await index.text();
  const sitemaps = [...indexXml.matchAll(/<sitemap><loc>([^<]+)<\/loc><\/sitemap>/g)].map((match) => decodeEntities(match[1]));
  if (index.status !== 200 || !indexXml.includes(`<sitemapindex xmlns="${SITEMAP_NS}">`)) context.failures.push(`/sitemap.xml: not a sitemapindex (${index.status})`);
  if (JSON.stringify(sitemaps) !== JSON.stringify([`${SITE_ORIGIN}/sitemaps/static.xml`])) context.failures.push(`/sitemap.xml: lists ${JSON.stringify(sitemaps)}, expected only ${SITE_ORIGIN}/sitemaps/static.xml`);
  let urls = 0;
  for (const loc of sitemaps) {
    if (!loc.startsWith(`${SITE_ORIGIN}/sitemaps/`)) context.failures.push(`/sitemap.xml: ${loc} is not a production sitemap URL`);
    const target = localTarget(loc, context.origin);
    const response = await context.fetchPage(target.pathname);
    const xml = await response.text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => decodeEntities(match[1]));
    urls += locs.length;
    if (response.status !== 200 || !xml.includes(`<urlset xmlns="${SITEMAP_NS}">`) || locs.length === 0) context.failures.push(`${target.pathname}: not a non-empty urlset (${response.status})`);
    if (locs.some((url) => !url.startsWith(`${SITE_ORIGIN}/`))) context.failures.push(`${target.pathname}: lists a URL outside ${SITE_ORIGIN}`);
    if (locs.some((url) => new URL(url).pathname.startsWith('/title/'))) context.failures.push(`${target.pathname}: lists title pages, which are noindex`);
    if (target.pathname === '/sitemaps/static.xml' && JSON.stringify(locs) !== JSON.stringify(STATIC_SITEMAP_URLS)) context.failures.push(`${target.pathname}: lists ${JSON.stringify(locs)}, expected ${JSON.stringify(STATIC_SITEMAP_URLS)}`);
  }
  for (const path of RETIRED_SITEMAPS) {
    const response = await context.fetchPage(path);
    await response.arrayBuffer();
    if (response.status !== 404) context.failures.push(`${path}: expected 404 for a retired catalog sitemap, received ${response.status}`);
  }
  context.rows.push({check: 'sitemaps', path: '/sitemap.xml', status: index.status, detail: `${sitemaps.length} file, ${urls} static URLs, ${RETIRED_SITEMAPS.length} retired names answer 404`});
  const publisher = adsPublisherId();
  const appAds = await context.fetchPage('/app-ads.txt');
  const appAdsText = await appAds.text();
  if (publisher === null || appAds.status !== 200 || !appAdsText.includes(`google.com, ${publisher}, DIRECT`)) context.failures.push(`/app-ads.txt: does not serve ${publisher ?? 'the AdMob publisher id'}`);
  const ads = await context.fetchPage('/ads.txt');
  await ads.arrayBuffer();
  if (ads.status !== 404) context.failures.push(`/ads.txt: expected 404, received ${ads.status}`);
  const assetLinks = await context.fetchPage('/.well-known/assetlinks.json');
  const assetLinksText = await assetLinks.text();
  let statements: unknown = null;
  try {
    statements = JSON.parse(assetLinksText);
  } catch {
    statements = null;
  }
  if (assetLinks.status !== 200 || !Array.isArray(statements)) context.failures.push(`/.well-known/assetlinks.json: expected a 200 JSON array, received ${assetLinks.status}`);
  for (const page of PUBLIC_PAGES) {
    const response = await context.fetchPage(page.path);
    const html = await response.text();
    const failures = publicPageFailures(page, {status: response.status, contentType: response.headers.get('content-type') ?? '', html});
    context.failures.push(...failures);
    context.rows.push({check: 'public page', path: page.path, status: response.status, detail: failures.length === 0 ? documentTitle(html) : 'see failures'});
  }
  for (const path of LEGAL_REDIRECTS) {
    const result = await context.follow(path, 1);
    if (result.response.status !== 200) context.failures.push(`${path}: no 200 page within one redirect (${result.response.status} after ${result.hops.length})`);
    context.rows.push({check: 'legal page', path, status: result.response.status, detail: result.hops.map((hop) => `${hop.status} ${hop.location}`).join(' > ') || 'direct'});
  }
}

async function checkGuide(context: CheckContext): Promise<void> {
  for (const path of GUIDE_PAGE.paths) {
    const result = await context.follow(path, 1);
    const contentType = result.response.headers.get('content-type') ?? '';
    context.failures.push(...guideFailures(path, {status: result.response.status, contentType, html: result.body}));
    context.rows.push({check: 'guide page', path, status: result.response.status, detail: `${result.hops.map((hop) => `${hop.status} ${hop.location} > `).join('')}${documentTitle(result.body) ?? '(no title)'}`});
  }
  const sitemap = await context.fetchPage('/sitemaps/static.xml');
  const listed = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => decodeEntities(match[1]));
  if (!listed.includes(GUIDE_PAGE.canonical)) context.failures.push(`/sitemaps/static.xml: does not list ${GUIDE_PAGE.canonical}`);
  context.rows.push({check: 'guide sitemap', path: '/sitemaps/static.xml', status: sitemap.status, detail: `${listed.length} URLs${listed.includes(GUIDE_PAGE.canonical) ? `, ${GUIDE_PAGE.canonical} included` : ', guide missing'}`});
}

async function checkIndexing(context: CheckContext): Promise<void> {
  const home = await context.fetchPage('/');
  const homeHtml = await home.text();
  if (isNoindex(homeHtml, home.headers)) context.failures.push('/: production HTML is noindex');
  if (JSON.stringify(linkHrefs(homeHtml, 'canonical')) !== JSON.stringify([HOME_CANONICAL])) context.failures.push(`/: canonical links ${JSON.stringify(linkHrefs(homeHtml, 'canonical'))}, expected ["${HOME_CANONICAL}"]`);
  for (const path of ['/', MOVIE_PATH]) {
    const plain = await context.fetchPage(path);
    const body = await plain.text();
    for (const host of [PREVIEW_HOST, 'yify.expo.app', 'yify--abc123.expo.app']) {
      const named = await context.fetchPage(path, {headers: {'x-forwarded-host': host}});
      const text = await named.text();
      const differences = headerDifferences(plain.headers, named.headers);
      if (text !== body || differences.length > 0) context.failures.push(`${path}: X-Forwarded-Host ${host} changed the response (${text === body ? differences.join('; ') : 'the body differs'}); pages are one file for every host`);
    }
  }
  const movie = await context.fetchPage(MOVIE_PATH);
  if (!isNoindex(await movie.text(), movie.headers)) context.failures.push(`${MOVIE_PATH}: production HTML is indexable; movie pages are noindex in every build`);
  context.rows.push({check: 'indexing', path: '/', status: home.status, detail: `Home indexable with canonical ${HOME_CANONICAL}; ${MOVIE_PATH} noindex; every host gets the same bytes, so the preview is built as its own export`});
}

interface LegacyRedirect {
  source: string;
  destination: string;
  permanent: boolean;
}

async function checkLegacyRows(context: CheckContext): Promise<void> {
  for (const {source, destination} of readJson<LegacyRedirect[]>('config/legacy-redirects.json')) {
    if (!destination.startsWith('/')) continue;
    const query = QUERY_KEPT_REDIRECTS[source] ?? '';
    const result = await context.follow(`${source}${query}`, 2);
    const first = result.hops[0];
    const reached = `${result.url.pathname}${result.url.search}`;
    if (first === undefined || first.status !== 301) context.failures.push(`${source}: expected a 301, received ${result.response.status}`);
    if (result.response.status !== 200 || !sameDestination(reached, `${destination}${query}`)) {
      context.failures.push(`${source}${query}: reached ${result.response.status} ${reached}, expected ${destination}${query}`);
    }
    if (first !== undefined && hasGroupSegments(first.location)) {
      context.failures.push(`${source}: Location ${first.location} carries group segments; the middleware answers every legacy row with the ungrouped path (A7.3, D5)`);
    }
    context.rows.push({check: 'legacy redirect', path: `${source}${query}`, status: result.response.status, detail: reached});
  }
  for (const row of LEGACY_REDIRECT_ROWS) {
    const result = await context.follow(row.path, 1);
    const first = result.hops[0];
    if (first === undefined || first.status !== 301) context.failures.push(`${row.path}: expected a 301, received ${first?.status ?? result.response.status}`);
    else if (!sameDestination(first.location ?? '', row.location)) context.failures.push(`${row.path}: 301 to ${first.location}, expected ${row.location}`);
    if (first !== undefined && hasGroupSegments(first.location)) context.failures.push(`${row.path}: Location ${first.location} carries group segments`);
    if (result.response.status !== row.status) context.failures.push(`${row.path}: the redirect target answered ${result.response.status}, expected ${row.status}`);
    context.rows.push({check: 'legacy 301', path: row.path, status: first?.status ?? result.response.status, detail: `${first?.location ?? 'no redirect'} > ${result.response.status}`});
  }
  for (const row of CLIENT_LEGACY_ROWS) {
    const result = await context.follow(row.path, 1);
    if (result.hops.length > 0) context.failures.push(`${row.path}: expected the client resolver, received ${result.hops[0].status} to ${result.hops[0].location}`);
    if (result.response.status !== 200) context.failures.push(`${row.path}: expected 200, received ${result.response.status}`);
    context.rows.push({check: 'legacy page', path: row.path, status: result.response.status, detail: 'client resolver'});
  }
}

const TRANSPORT_HEADERS = new Set(['connection', 'content-length', 'date', 'keep-alive', 'transfer-encoding', 'vary']);
const SERVE_HEADERS = new Set(['access-control-allow-headers', 'access-control-allow-methods']);
const SERVE_METHODS = new Set<string | undefined>(['HEAD', 'OPTIONS']);

export interface GoldenCase {
  name: string;
  path: string;
  method?: string;
  headers?: Record<string, string>;
  auth?: unknown;
  env?: unknown;
  upstream?: unknown;
  before?: unknown;
  aborted?: unknown;
  revenueCat?: unknown;
  offsetMs?: unknown;
}

export interface GoldenResponse {
  status: number;
  headers: [name: string, value: string][];
  body: string;
}

export interface GoldenEntry {
  name: string;
  response?: GoldenResponse;
}

export interface GoldenReplay {
  testCase: GoldenCase;
  golden: GoldenEntry | undefined;
}

const CASE_DEPENDENCIES: readonly (keyof GoldenCase)[] = ['auth', 'env', 'upstream', 'before', 'aborted', 'revenueCat', 'offsetMs'];

export function exportGoldenCases(cases: readonly GoldenCase[] = CASES, goldens: readonly GoldenEntry[] = readJson<{cases: GoldenEntry[]}>('tests/contracts/v1-goldens/goldens.json').cases): GoldenReplay[] {
  return cases
    .filter((testCase) => !SERVE_METHODS.has(testCase.method) && CASE_DEPENDENCIES.every((key) => testCase[key] === undefined))
    .map((testCase) => ({testCase, golden: goldens.find((entry) => entry.name === testCase.name)}))
    .filter(({golden}) => golden?.response !== undefined);
}

export function goldenDifferences(golden: GoldenResponse, status: number, headers: Headers, body: string): string[] {
  const differences: string[] = [];
  if (status !== golden.status) differences.push(`status ${status}, expected ${golden.status}`);
  for (const [name, value] of golden.headers) {
    const actual = headers.get(name);
    if (name === 'vary' ? !(actual ?? '').split(/,\s*/).includes(value) : actual !== value) differences.push(`${name}: ${actual ?? 'absent'}, expected ${value}`);
  }
  if (body !== golden.body) differences.push('the body bytes differ');
  return differences;
}

async function checkV1Goldens(context: CheckContext): Promise<void> {
  const added = new Map<string, string>();
  const cases = exportGoldenCases();
  let matched = 0;
  for (const [index, {testCase, golden}] of cases.entries()) {
    const response = await context.fetchPage(testCase.path, {
      method: testCase.method ?? 'GET',
      headers: {Accept: 'application/json', ...testCase.headers, 'X-Real-IP': `198.18.${Math.floor(index / 250)}.${(index % 250) + 1}`},
    });
    const differences = goldenDifferences(golden!.response!, response.status, response.headers, await response.text());
    for (const [name, value] of response.headers) {
      if (!TRANSPORT_HEADERS.has(name) && !SERVE_HEADERS.has(name) && !golden!.response!.headers.some(([key]) => key === name)) added.set(name, value);
    }
    if (differences.length > 0) context.failures.push(`${testCase.path}: differs from the v1 golden "${testCase.name}": ${differences.join('; ')}`);
    else matched += 1;
  }
  if (cases.length === 0) context.failures.push('tests/contracts/v1-goldens/goldens.json: no golden can be replayed against the export');
  const extra = [...added].sort().map(([name, value]) => `${name}: ${value}`).join(' | ');
  context.rows.push({check: 'v1 goldens', path: '/api/{catalog,subscriber-catalog,native-subscriber-catalog,availability-alerts}', status: '-', detail: `${matched}/${cases.length} replayed byte for byte`});
  context.notes.push(`v1 goldens over the export: ${matched}/${cases.length} match; headers the export adds to v1 route responses: ${extra || 'none'}`);
}

async function checkTitledRoutes(context: CheckContext): Promise<void> {
  for (const {path, title} of TITLED_PATHS) {
    const response = await context.fetchPage(path);
    const titles = documentTitles(await response.text());
    if (titles.length !== 1 || titles[0] !== title) context.failures.push(`${path}: the server HTML (${response.status}) has the titles ${JSON.stringify(titles)}, expected ["${title}"]`);
    context.rows.push({check: 'title coverage', path, status: response.status, detail: `${titles.length} title${titles.length === 1 ? `: ${titles[0]}` : 's'}`});
  }
}

export interface ProductionResult {
  failures: string[];
  notes: string[];
  rows: Row[];
  size: ServerBundleSize;
}

export function checkProductionExport(dist: string, fixtureDist: string, fingerprints: Fingerprints = fixtureFingerprints()): ProductionResult {
  const failures: string[] = [];
  const notes: string[] = [];
  const rows: Row[] = [];
  const label = displayDirectory(dist);
  const fixtureLabel = displayDirectory(fixtureDist);
  const size = serverBundleSize(dist, fingerprints);
  const contributors = serverContributors(dist, fingerprints);
  const overBudget = serverBudgetFailure(size, contributors, {label: `${label}/server`});
  if (overBudget !== null) failures.push(overBudget);
  else notes.push(`${label}/server: ${size.bytes} bytes without source maps, ${SERVER_BUDGET_BYTES - size.bytes} under the ${SERVER_BUDGET_BYTES} byte budget of C3.3 S1-4. Largest contributors, in bytes summed over every server bundle: ${contributorSummary(contributors)}`);
  rows.push({check: 'server bundle', path: `${label}/server`, status: overBudget === null ? 'pass' : 'fail', detail: `${size.bytes} bytes without maps (${size.maps} in maps) against ${SERVER_BUDGET_BYTES}`});
  const leaked = productionFixtureFailure(size, `${label}/server`);
  if (leaked !== null) failures.push(leaked);
  rows.push({check: 'production fixtures', path: `${label}/server`, status: leaked === null ? 'none' : 'fail', detail: `${size.fixtures.length} fixture files, ${size.fixtureBytes} bytes`});
  const fixtureSize = serverBundleSize(fixtureDist, fingerprints);
  const incomplete = fixtureExportFailure(fixtureSize, expectedFixtures(fingerprints), `${fixtureLabel}/server`);
  if (incomplete !== null) failures.push(incomplete);
  rows.push({check: 'fixture export', path: `${fixtureLabel}/server`, status: incomplete === null ? 'complete' : 'fail', detail: `${fixtureSize.fixtures.length} fixture files, ${fixtureSize.fixtureBytes} bytes in ${fixtureSize.fixtureBundles} bundles`});
  const differences = clientDifferences(dist, fixtureDist);
  if (differences.length > 0) failures.push(`${fixtureLabel}/client differs from ${label}/client in ${differences.length} files (${differences.slice(0, 3).join('; ')}), so the page checks would not test the client that ships. Export both from one tree with yarn export:web`);
  rows.push({check: 'client identity', path: `${label}/client`, status: differences.length === 0 ? 'identical' : 'fail', detail: `against ${fixtureLabel}/client, apart from ${BUILD_FILE}, which names each export's own build`});
  const stale = buildFileFailure(dist, label);
  if (stale !== null) failures.push(stale);
  rows.push({check: 'build file', path: `${label}/${BUILD_FILE}`, status: stale === null ? 'current' : 'fail', detail: namedBuild(dist) ?? 'no build'});
  return {failures, notes, rows, size};
}

function displayDirectory(directory: string): string {
  return relative(ROOT, directory).split(sep).join('/') || directory;
}

export interface RenderTiming {
  path: string;
  p50: number;
  p90: number;
}

export interface RenderMetrics {
  timings: RenderTiming[];
}

async function measureRender(context: CheckContext): Promise<RenderMetrics> {
  const timings: RenderTiming[] = [];
  for (const path of [MOVIE_PATH, '/']) {
    for (let warm = 0; warm < 3; warm += 1) await (await request(context.origin, path)).arrayBuffer();
    const samples: number[] = [];
    for (let index = 0; index < RENDER_SAMPLES; index += 1) {
      const started = performance.now();
      await (await request(context.origin, path)).arrayBuffer();
      samples.push(performance.now() - started);
    }
    const p50 = percentile(samples, 0.5);
    timings.push({path, p50, p90: percentile(samples, 0.9)});
    if (p50 > RENDER_P50_BUDGET_MS) context.failures.push(`${path}: response p50 ${p50.toFixed(1)} ms is over ${RENDER_P50_BUDGET_MS} ms`);
    context.rows.push({check: 'page time', path, status: 200, detail: `p50 ${p50.toFixed(1)} ms, p90 ${percentile(samples, 0.9).toFixed(1)} ms over ${RENDER_SAMPLES} prerendered responses`});
  }
  return {timings};
}

async function checkHealth(context: CheckContext): Promise<void> {
  const response = await context.fetchPage('/api/v2/health');
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    context.failures.push('/api/v2/health: the body is not JSON');
  }
  if (response.status !== 200 || JSON.stringify(body) !== JSON.stringify({v: 2, ok: true, upstream: 'ok'})) {
    context.failures.push(`/api/v2/health: expected 200 {"v":2,"ok":true,"upstream":"ok"}, received ${response.status} ${text}`);
  }
  checkHeaders(context, '/api/v2/health', response);
  context.rows.push({check: 'health', path: '/api/v2/health', status: response.status, detail: text.slice(0, 80)});
}

function checkRedirectLocations(context: CheckContext): void {
  for (const redirect of context.redirects) {
    if (!isAllowedLocation(redirect.location)) context.failures.push(`${redirect.path}: ${redirect.status} Location ${redirect.location ?? '(none)'} does not start with / or ${SITE_ORIGIN}/`);
  }
  context.rows.push({check: 'redirect locations', path: '*', status: '-', detail: `${context.redirects.length} redirects checked`});
}

export function preludePolyfillFailures(dist: string): string[] {
  const directory = join(dist, 'client/_expo/static/js/web');
  const runtimes = existsSync(directory) ? readdirSync(directory).filter((name) => /^__expo-metro-runtime-[^.]+\.js$/.test(name)) : [];
  if (runtimes.length === 0) return [`${displayDirectory(dist)}/client: no __expo-metro-runtime chunk, so the polyfill prelude cannot be checked`];
  const failures: string[] = [];
  for (const name of runtimes) {
    const code = readFileSync(join(directory, name), 'utf8');
    const browser = (setup: string) => {
      const sandbox = createSandbox({});
      runInContext(`globalThis.window = globalThis; ${setup}`, sandbox);
      runInContext(code, sandbox, {filename: name, timeout: 5000});
      return sandbox;
    };
    try {
      const older = browser(PRELUDE_POLYFILLS.map((path) => `delete ${path};`).join(' '));
      const missing = PRELUDE_POLYFILLS.filter((path) => runInContext(`typeof ${path}`, older) !== 'function');
      if (missing.length > 0) failures.push(`${name}: in a browser without ${missing.join(', ')}, the prelude does not install them before the first module runs`);
      else if (runInContext(PRELUDE_PROBE, older) !== '[2,-1,3,[1,3],true]') failures.push(`${name}: the prelude's ${PRELUDE_POLYFILLS.join(', ')} return wrong results`);
      const current = browser(`globalThis.originals = [${PRELUDE_POLYFILLS.join(', ')}];`);
      const replaced = PRELUDE_POLYFILLS.filter((path, index) => runInContext(`${path} !== originals[${index}]`, current));
      if (replaced.length > 0) failures.push(`${name}: the prelude replaces the browser's own ${replaced.join(', ')}`);
    } catch (error) {
      failures.push(`${name}: the runtime chunk throws in a browser: ${describeError(error)}`);
    }
  }
  return failures;
}

function checkClientFiles(dist: string, failures: string[], notes: string[]): number {
  const client = join(dist, 'client');
  const key = tmdbPublicKey();
  let scanned = 0;
  const exempted = new Set<string>();
  for (const file of filesUnder(client).filter((path) => TEXT_FILE.test(path))) {
    const path = relative(client, file).split(sep).join('/');
    const text = readFileSync(file, 'utf8');
    scanned += 1;
    const matches = bannedMatches(text);
    if (matches.length > 0) {
      if (LEGAL_PAGES.has(path)) {
        exempted.add(path);
        notes.push(`${path}: ${matches.join(' ')} (the privacy policy names the catalog sources; not a client bundle)`);
      } else failures.push(`dist/client/${path}: matches ${matches.join(' ')}`);
    }
    if (/\.(?:js|mjs|cjs|map)$/.test(path)) {
      for (const marker of CLIENT_MARKERS) {
        if (text.includes(marker)) failures.push(`dist/client/${path}: contains the server-only marker ${marker}`);
      }
    }
    if (text.includes(key)) failures.push(`dist/client/${path}: contains the TMDB key from ${TMDB_KEY_FILE}`);
  }
  if (scanned === 0) failures.push('dist/client: no client files to scan');
  for (const path of LEGAL_PAGES) {
    if (!exempted.has(path)) failures.push(`dist/client/${path}: no longer needs the legal-page exemption; remove it from LEGAL_PAGES`);
  }
  return scanned;
}

type DevToolsParams = Record<string, unknown>;

interface ExceptionDetails {
  text: string;
  exception?: {description?: string};
}

type DevToolsEvent = {id?: undefined; sessionId?: string} & (
  | {method: 'Fetch.requestPaused'; params: {requestId: string; request: {url: string}; resourceType: string}}
  | {method: 'Network.requestWillBeSent'; params: {requestId: string; request: {url: string}; type?: string; timestamp: number}}
  | {method: 'Network.responseReceived'; params: {response: {url: string; status: number}}}
  | {method: 'Network.loadingFinished' | 'Network.loadingFailed'; params: {requestId: string; timestamp: number}}
  | {method: 'Runtime.consoleAPICalled'; params: {type: string; args: {value?: unknown; description?: string}[]}}
  | {method: 'Runtime.exceptionThrown'; params: {exceptionDetails: ExceptionDetails}}
  | {method: 'Page.loadEventFired'; params: {timestamp: number}}
);

interface DevToolsReply {
  id: number;
  result?: unknown;
  error?: {message: string};
}

type DevToolsListener = (message: DevToolsEvent) => void;

interface PendingCommand {
  done(result: unknown): void;
  fail(error: Error): void;
  method: string;
}

export interface TabLog {
  requests: string[];
  network: NetworkEntry[];
  responses: ResponseEntry[];
  blocked: string[];
  console: string[];
  exceptions: string[];
  timeline: Map<string, TimelineEntry>;
}

export interface DevTools {
  logs: TabLog[];
  send<Result>(method: string, params?: DevToolsParams, sessionId?: string): Promise<Result>;
  listen(listener: DevToolsListener): () => boolean;
  close(): void;
}

function connectDevTools(endpoint: string): Promise<DevTools> {
  return new Promise((resolveConnection, reject) => {
    const socket = new WebSocket(endpoint);
    const pending = new Map<number, PendingCommand>();
    const listeners = new Set<DevToolsListener>();
    let nextId = 1;
    socket.addEventListener('open', () => resolveConnection({
      logs: [],
      send<Result>(method: string, params: DevToolsParams = {}, sessionId: string | undefined = undefined): Promise<Result> {
        const id = nextId;
        nextId += 1;
        socket.send(JSON.stringify(sessionId === undefined ? {id, method, params} : {id, method, params, sessionId}));
        return new Promise((done, fail) => pending.set(id, {done, fail, method}));
      },
      listen(listener: DevToolsListener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      close() {
        socket.close();
      },
    }));
    socket.addEventListener('error', () => reject(new Error(`cannot open the DevTools socket ${endpoint}`)));
    socket.addEventListener('message', (event) => {
      const message: DevToolsEvent | DevToolsReply = JSON.parse(String(event.data));
      if (message.id === undefined) {
        for (const listener of listeners) listener(message);
        return;
      }
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (entry === undefined) return;
      if (message.error) entry.fail(new Error(`${entry.method}: ${message.error.message}`));
      else entry.done(message.result);
    });
    socket.addEventListener('close', () => {
      for (const entry of pending.values()) entry.fail(new Error(`${entry.method}: the DevTools socket closed`));
      pending.clear();
    });
  });
}

export interface Browser {
  devTools: DevTools;
  close(): Promise<void>;
}

export async function launchBrowser(binary: string, profile: string | null = null): Promise<Browser> {
  const ownsProfile = profile === null;
  const userDataDir = profile ?? mkdtempSync(join(tmpdir(), 'yify-web-check-'));
  mkdirSync(userDataDir, {recursive: true});
  const portFile = join(userDataDir, 'DevToolsActivePort');
  rmSync(portFile, {force: true});
  const child = spawn(binary, [
    '--headless=new',
    `--user-data-dir=${userDataDir}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-sync',
    '--mute-audio',
    '--hide-scrollbars',
    `--host-resolver-rules=${HOST_RESOLVER_RULES}`,
    'about:blank',
  ], {stdio: ['ignore', 'ignore', 'pipe']});
  const stderr: string[] = [];
  child.stderr.on('data', (chunk) => stderr.push(String(chunk)));
  let exited = null as ChildExit | null;
  child.on('error', (error: NodeJS.ErrnoException) => {
    stderr.push(error.message);
    exited = {code: error.code, signal: null};
  });
  child.on('exit', (code, signal) => {
    exited = {code, signal};
  });
  const shutdown = async () => {
    if (exited === null) {
      child.kill('SIGTERM');
      for (let waited = 0; exited === null && waited < 5000; waited += 100) await delay(100);
      if (exited === null) child.kill('SIGKILL');
    }
    if (ownsProfile) rmSync(userDataDir, {recursive: true, force: true});
  };
  let endpoint: string | null = null;
  for (const deadline = Date.now() + 30_000; endpoint === null && Date.now() < deadline;) {
    if (exited !== null) break;
    if (existsSync(portFile)) {
      const [port, path] = readFileSync(portFile, 'utf8').split('\n');
      if (port && path) endpoint = `ws://127.0.0.1:${port}${path}`;
    }
    if (endpoint === null) await delay(100);
  }
  if (endpoint === null) {
    await shutdown();
    throw new Error(`${binary} did not open a DevTools port: ${stderr.join('').slice(0, 500)}`);
  }
  const devTools = await connectDevTools(endpoint);
  return {
    devTools,
    async close() {
      devTools.close();
      await shutdown();
    },
  };
}

interface FulfilledResponse {
  status: number;
  body: string;
}

interface TabOptions {
  width?: number;
  height?: number;
  scripts?: boolean;
  scriptDelayMs?: number;
  fulfill?: ((url: string) => FulfilledResponse | null) | null;
}

interface Waiter {
  method: string;
  done: (params: unknown) => void;
}

interface EvaluateResult<Value> {
  result: {value: Value};
  exceptionDetails?: ExceptionDetails;
}

interface LayoutSize {
  width: number;
  height: number;
}

interface LayoutMetrics {
  contentSize: LayoutSize;
  cssContentSize?: LayoutSize;
}

interface Tab {
  log: TabLog;
  send<Result>(method: string, params?: DevToolsParams): Promise<Result>;
  evaluate<Value>(expression: string): Promise<Value>;
  navigate(path: string): Promise<void>;
  waitUntil<Value>(expression: string, timeoutMs: number, label: string): Promise<Value>;
  screenshot(file: string | null, options?: {fullPage?: boolean}): Promise<void>;
  close(): Promise<void>;
}

async function openTab(devTools: DevTools, origin: string, {width = 1280, height = 800, scripts = true, scriptDelayMs = 0, fulfill = null}: TabOptions = {}): Promise<Tab> {
  const {targetId} = await devTools.send<{targetId: string}>('Target.createTarget', {url: 'about:blank'});
  const {sessionId} = await devTools.send<{sessionId: string}>('Target.attachToTarget', {targetId, flatten: true});
  const send = <Result,>(method: string, params: DevToolsParams = {}) => devTools.send<Result>(method, params, sessionId);
  const log: TabLog = {requests: [], network: [], responses: [], blocked: [], console: [], exceptions: [], timeline: new Map()};
  devTools.logs?.push(log);
  const waiters = new Set<Waiter>();
  const local = new URL(origin).origin;
  const stop = devTools.listen((message) => {
    if (message.sessionId !== sessionId) return;
    const {method, params} = message;
    for (const waiter of waiters) {
      if (waiter.method === method) {
        waiters.delete(waiter);
        waiter.done(params);
      }
    }
    if (method === 'Fetch.requestPaused') {
      let allowed = false;
      try {
        allowed = new URL(params.request.url).origin === local;
      } catch {
        allowed = false;
      }
      const replacement = allowed && fulfill !== null ? fulfill(params.request.url) : null;
      if (replacement !== null) {
        const responseHeaders = [{name: 'Content-Type', value: 'application/json'}];
        send('Fetch.fulfillRequest', {requestId: params.requestId, responseCode: replacement.status, responseHeaders, body: Buffer.from(replacement.body).toString('base64')}).catch(() => undefined);
      } else if (allowed) {
        const proceed = () => send('Fetch.continueRequest', {requestId: params.requestId}).catch(() => undefined);
        if (scriptDelayMs > 0 && params.resourceType === 'Script') setTimeout(proceed, scriptDelayMs);
        else proceed();
      } else {
        log.blocked.push(params.request.url);
        send('Fetch.failRequest', {requestId: params.requestId, errorReason: 'BlockedByClient'}).catch(() => undefined);
      }
    } else if (method === 'Network.requestWillBeSent') {
      log.requests.push(params.request.url);
      log.network.push({url: params.request.url, type: params.type ?? 'Other'});
      log.timeline.set(params.requestId, {url: params.request.url, start: params.timestamp, end: null});
    } else if (method === 'Network.responseReceived') {
      log.responses.push({url: params.response.url, status: params.response.status});
    } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      const entry = log.timeline.get(params.requestId);
      if (entry) entry.end = params.timestamp;
    }
    else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(params.type)) {
      log.console.push(`${params.type}: ${params.args.map((argument) => argument.value ?? argument.description ?? '').join(' ')}`);
    } else if (method === 'Runtime.exceptionThrown') {
      const details = params.exceptionDetails;
      log.exceptions.push(details.exception?.description ?? details.text);
    }
  });
  const waitFor = (method: string, timeoutMs: number) => new Promise<unknown>((done, fail) => {
    const waiter = {method, done};
    waiters.add(waiter);
    setTimeout(() => {
      if (waiters.delete(waiter)) fail(new Error(`${method} did not arrive within ${timeoutMs} ms`));
    }, timeoutMs);
  });
  await send('Fetch.enable', {patterns: [{urlPattern: '*'}]});
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
  if (!scripts) await send('Emulation.setScriptExecutionDisabled', {value: true});
  const evaluate = async <Value,>(expression: string): Promise<Value> => {
    const result = await send<EvaluateResult<Value>>('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  return {
    log,
    send,
    evaluate,
    async navigate(path: string) {
      const loaded = waitFor('Page.loadEventFired', 30_000);
      const result = await send<{errorText?: string}>('Page.navigate', {url: new URL(path, origin).href});
      if (result.errorText) throw new Error(`${path}: ${result.errorText}`);
      await loaded;
    },
    async waitUntil<Value>(expression: string, timeoutMs: number, label: string): Promise<Value> {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const value = await evaluate<Value>(expression).catch(() => null);
        if (value) return value;
        if (Date.now() > deadline) throw new Error(`${label} did not happen within ${timeoutMs} ms`);
        await delay(100);
      }
    },
    async screenshot(file: string | null, {fullPage = false}: {fullPage?: boolean} = {}) {
      if (file === null) return;
      const params = {format: 'png'};
      if (fullPage) {
        const metrics = await send<LayoutMetrics>('Page.getLayoutMetrics');
        const size = metrics.cssContentSize ?? metrics.contentSize;
        Object.assign(params, {captureBeyondViewport: true, clip: {x: 0, y: 0, width: size.width, height: size.height, scale: 1}});
      }
      const {data} = await send<{data: string}>('Page.captureScreenshot', params);
      writeFileSync(file, Buffer.from(data, 'base64'));
    },
    async close() {
      stop();
      await devTools.send('Target.closeTarget', {targetId}).catch(() => undefined);
    },
  };
}

const HYDRATED = `(() => { const main = document.getElementById('main'); return !!main && Object.keys(main).some((key) => key.startsWith('__reactFiber$')); })()`;
const PAGE_STATE = `(() => ({path: location.pathname + location.search, title: document.title, mains: document.querySelectorAll('#main').length, jsonLd: document.querySelectorAll('script[type="application/ld+json"]').length, text: document.getElementById('main')?.innerText ?? ''}))()`;
const VISIBLE_NAV = `[...document.querySelectorAll('[data-nav]')].filter((node) => { const style = getComputedStyle(node); const box = node.getBoundingClientRect(); return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0; }).map((node) => node.getAttribute('data-nav'))`;
const FRAME_PROBE = `(() => {
  window.__webCheckFrames = [];
  const sample = () => {
    const screens = document.querySelectorAll('main[data-screen]');
    const top = screens[screens.length - 1];
    const header = top ? [...top.querySelectorAll('[data-page-title], [data-top-app-bar], h1, [role="heading"][aria-level="1"]')].map((node) => node.textContent.trim()).filter(Boolean).join(' | ') : '';
    window.__webCheckFrames.push({path: location.pathname, screens: screens.length, mains: document.querySelectorAll('#main').length, header});
    if (window.__webCheckFrames.length < 900) requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  return true;
})()`;

const THEME_FRAMES = `(() => {
  window.__webCheckThemeFrames = [];
  window.__webCheckThemeDone = false;
  let hydratedAt = null;
  const sample = () => {
    if (document.body) {
      const root = document.documentElement;
      const screens = document.querySelectorAll('main[data-screen]');
      const top = screens[screens.length - 1];
      const now = performance.now();
      const fiber = (node) => Object.keys(node ?? {}).some((key) => key.startsWith('__reactFiber$'));
      const hydrated = fiber(document.getElementById('main'));
      if (hydrated && hydratedAt === null) hydratedAt = now;
      window.__webCheckThemeFrames.push({
        t: Math.round(now),
        root: fiber(document.getElementById('root')?.firstElementChild),
        theme: root.getAttribute('data-theme'),
        surface: getComputedStyle(root).getPropertyValue('--c-surface').trim(),
        background: getComputedStyle(document.body).backgroundColor,
        screen: top ? getComputedStyle(top).backgroundColor : null,
        themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null,
        hydrated,
      });
      if ((hydratedAt !== null && now - hydratedAt > ${THEME_SETTLE_MS}) || window.__webCheckThemeFrames.length >= 3000) {
        window.__webCheckThemeDone = true;
        return;
      }
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
})();`;
const THEME_STATE = `({theme: document.documentElement.getAttribute('data-theme'), surface: getComputedStyle(document.documentElement).getPropertyValue('--c-surface').trim(), themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null})`;
const GUIDE_STATE = `(() => {
  const header = document.querySelector('.site-header');
  return {
    path: location.pathname,
    title: document.title,
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
    brand: getComputedStyle(document.documentElement).getPropertyValue('--c-surface').trim(),
    legal: header === null ? null : getComputedStyle(header).borderBottomStyle,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  };
})()`;
const SHOWS_VISIBILITY = `(() => {
  const cards = [...document.querySelectorAll('#main [data-item-key]')];
  const clipOf = (node) => {
    let top = 0;
    let left = 0;
    let bottom = innerHeight;
    let right = innerWidth;
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const clip = parent.getBoundingClientRect();
      top = Math.max(top, clip.top);
      left = Math.max(left, clip.left);
      bottom = Math.min(bottom, clip.bottom);
      right = Math.min(right, clip.right);
    }
    return {top, left, bottom, right};
  };
  const state = (node) => {
    const box = node.getBoundingClientRect();
    const clip = clipOf(node);
    if (box.width === 0 || box.height === 0) return 'hidden';
    if (box.bottom > clip.top + 1 && box.top < clip.bottom - 1 && box.right > clip.left + 1 && box.left < clip.right - 1) return 'visible';
    if (box.bottom >= clip.top - 1 && box.top <= clip.bottom + 1 && box.right >= clip.left - 1 && box.left <= clip.right + 1) return 'edge';
    return 'hidden';
  };
  return cards.map((node) => ({key: node.dataset.itemKey, state: state(node)}));
})()`;
const SCROLL_SHOWS_TO_END = `(() => {
  const list = document.querySelector('#main [data-item-key]')?.parentElement;
  for (let parent = list?.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) {
      parent.scrollTop = parent.scrollHeight;
      return true;
    }
  }
  return false;
})()`;
const LIGHT_PREFERENCES = JSON.stringify({v: 1, d: {values: {theme: 'light'}, stamps: {theme: 1}}});
const WELCOME_STATE = `(() => {
  const panel = document.querySelector('[data-testid="welcome"]');
  const main = document.getElementById('main');
  return {
    open: panel !== null,
    modal: panel !== null && panel.closest('[role="dialog"][aria-modal="true"]') !== null,
    text: panel?.innerText ?? '',
    main: main?.textContent ?? '',
    stored: localStorage.getItem(${JSON.stringify(WELCOME_KEY)}),
  };
})()`;

function welcomeControl(role: string, label: string): string {
  return `(() => {
    const panel = document.querySelector('[data-testid="welcome"]');
    const node = panel ? [...panel.querySelectorAll('[role="${role}"]')].find((candidate) => candidate.textContent.includes(${JSON.stringify(label)})) : undefined;
    if (!node) return null;
    node.scrollIntoView({block: 'center'});
    const box = node.getBoundingClientRect();
    return {x: box.left + box.width / 2, y: box.top + box.height / 2, checked: node.getAttribute('aria-checked'), disabled: node.getAttribute('aria-disabled') === 'true'};
  })()`;
}

function textsShown(values: readonly (string | null)[]): string {
  return `(() => { const text = document.getElementById('main')?.innerText ?? ''; return ${JSON.stringify(values)}.every((value) => text.includes(value)); })()`;
}

function centreOf(selector: string): string {
  return `(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return null;
    node.scrollIntoView({block: 'center'});
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0 ? {x: box.left + box.width / 2, y: box.top + box.height / 2} : null;
  })()`;
}

function noticeState(title: string): string {
  return `(() => {
    const dialog = [...document.querySelectorAll('[aria-modal="true"]')].find((node) => (node.innerText ?? '').includes(${JSON.stringify(title)}));
    if (!dialog) return null;
    const button = [...dialog.querySelectorAll('[role="button"]')].find((node) => node.innerText.trim() === 'Got it');
    const box = button?.getBoundingClientRect();
    return {text: dialog.innerText, dismiss: box && box.width > 0 ? {x: box.left + box.width / 2, y: box.top + box.height / 2} : null};
  })()`;
}

export function findRequestKeys(urls: readonly string[]): string[] {
  return [...new Set(urls.flatMap((url) => {
    const {pathname, searchParams} = new URL(url);
    const single = /^\/api\/v2\/find\/(tt\d{7,8})$/.exec(pathname);
    const ids = single !== null ? [single[1]] : pathname === '/api/v2/find' ? (searchParams.get('ids') ?? '').split(',') : [];
    return ids.filter((id) => /^tt\d{7,8}$/.test(id)).map((id) => `tv:${Number(id.slice(2))}`);
  }))];
}

export interface ShowCard {
  key: string;
  state: string;
}

export function decorationVerdict(cards: readonly ShowCard[], requested: readonly string[], label: string): string[] {
  const looked = new Set(requested);
  return cards.filter((card) => card.state === 'visible' && !looked.has(card.key)).map((card) => `${label}: ${card.key} was on screen but never looked up`);
}

export function offScreenLookups(snapshots: readonly (readonly ShowCard[])[], requested: readonly string[]): string[] {
  const shown = new Set(snapshots.flat().filter((card) => card.state !== 'hidden').map((card) => card.key));
  return requested.filter((key) => !shown.has(key));
}

export function showsPagesRequested(urls: readonly string[]): number[] {
  return [...new Set(urls.flatMap((url) => {
    const parsed = new URL(url);
    return parsed.pathname === '/api/v2/shows' ? [Number(parsed.searchParams.get('page') ?? '1')] : [];
  }))].sort((a, b) => a - b);
}

interface Point {
  x: number;
  y: number;
}

interface NoticeState {
  text: string;
  dismiss: Point | null;
}

async function settledNotice(tab: Tab): Promise<NoticeState | null> {
  let previous: NoticeState | null = null;
  for (const deadline = Date.now() + 5_000; Date.now() < deadline;) {
    const current = await tab.evaluate<NoticeState | null>(noticeState(NOTICE_TITLE)).catch(() => null);
    if (current?.dismiss && previous?.dismiss && current.dismiss.x === previous.dismiss.x && current.dismiss.y === previous.dismiss.y) return current;
    previous = current;
    await delay(150);
  }
  return previous;
}

function shotPath(shots: string | null, name: string): string | null {
  return shots === null ? null : join(shots, `${name}.png`);
}

function loaderRequests(tab: Tab): string[] {
  return tab.log.requests.filter((url) => new URL(url).pathname.startsWith('/_expo/loaders/'));
}

export interface ConsoleSummary {
  tabs: number;
  exceptions: number;
  hydration: number;
  other: number;
}

export function consoleSummary(logs: readonly Pick<TabLog, 'exceptions' | 'console'>[]): ConsoleSummary {
  const summary = {tabs: logs.length, exceptions: 0, hydration: 0, other: 0};
  for (const log of logs) {
    summary.exceptions += log.exceptions.length;
    for (const line of log.console) {
      if (HYDRATION_ERROR.test(line)) summary.hydration += 1;
      else summary.other += 1;
    }
  }
  return summary;
}

function reportConsole(context: CheckContext, label: string, tab: Tab): void {
  for (const exception of tab.log.exceptions) context.failures.push(`${label}: uncaught ${exception.split('\n')[0]}`);
  for (const line of tab.log.console) {
    if (HYDRATION_ERROR.test(line)) context.failures.push(`${label}: hydration error: ${line.slice(0, 200)}`);
    else context.notes.push(`${label}: console ${line.slice(0, 200)}`);
  }
}

async function click(tab: Tab, point: Point): Promise<void> {
  await tab.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: point.x, y: point.y});
  await tab.send('Input.dispatchMouseEvent', {type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1});
  await tab.send('Input.dispatchMouseEvent', {type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1});
}

interface WelcomeControl extends Point {
  checked: string | null;
  disabled: boolean;
}

async function confirmWelcomeIn(tab: Tab, label: string): Promise<{heldBack: boolean}> {
  const adult = await tab.waitUntil<WelcomeControl>(welcomeControl('switch', 'I am 18 or older'), 5000, `${label}: the age switch`);
  const held = await tab.evaluate<WelcomeControl | null>(welcomeControl('button', 'Continue'));
  await click(tab, adult);
  await tab.waitUntil(`(${welcomeControl('switch', 'I am 18 or older')})?.checked === 'true'`, 5000, `${label}: the age switch turning on`);
  const proceed = await tab.waitUntil<WelcomeControl>(`(() => { const control = ${welcomeControl('button', 'Continue')}; return control && !control.disabled ? control : null; })()`, 5000, `${label}: Continue enabling`);
  await click(tab, proceed);
  await tab.waitUntil(`document.querySelector('[data-testid="welcome"]') === null`, 10_000, `${label}: the welcome closing`);
  return {heldBack: held?.disabled === true};
}

async function seedWelcome(devTools: DevTools, origin: string): Promise<void> {
  const tab = await openTab(devTools, origin);
  try {
    await tab.navigate('/robots.txt');
    await tab.evaluate(`localStorage.setItem(${JSON.stringify(WELCOME_KEY)}, ${JSON.stringify(JSON.stringify({v: 1, d: {confirmedAt: new Date(0).toISOString()}}))}); true`);
  } finally {
    await tab.close();
  }
}

interface WelcomeState {
  open: boolean;
  modal: boolean;
  text: string;
  main: string;
  stored: string | null;
}

async function browserWelcome(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  const page = TEMPLATE_PAGES[0];
  const label = 'first visit';
  const first = await openTab(devTools, context.origin);
  try {
    await first.navigate('/robots.txt');
    await first.evaluate('localStorage.clear(); sessionStorage.clear(); true');
    await first.navigate(page.path);
    await first.waitUntil(HYDRATED, 20_000, `${label} hydration`);
    await first.waitUntil(`(${WELCOME_STATE}).open`, 10_000, `${label}: the welcome`);
    await delay(WELCOME_HOLD_MS);
    const state = await first.evaluate<WelcomeState>(WELCOME_STATE);
    const early = serviceRequests(first.log.network, context.origin);
    if (!state.modal) context.failures.push(`${label}: the welcome is not a modal dialog (role="dialog" with aria-modal)`);
    for (const line of WELCOME_LINES) if (!state.text.includes(line)) context.failures.push(`${label}: the welcome does not show "${line}"`);
    if (state.main.includes(FIXTURE_MOVIE.title)) context.failures.push(`${label}: the page under the welcome shows "${FIXTURE_MOVIE.title}" before anything was requested`);
    if (state.stored !== null) context.failures.push(`${label}: ${WELCOME_KEY} was already stored before the welcome was answered`);
    if (early.length > 0) context.failures.push(`${label}: requested ${early.join(', ')} before the welcome was confirmed`);
    reportConsole(context, label, first);
    await first.screenshot(shotPath(shots, 'welcome-first-visit'));
    const mark = first.log.network.length;
    const {heldBack} = await confirmWelcomeIn(first, label);
    if (!heldBack) context.failures.push(`${label}: Continue was enabled before the age switch was on`);
    const stored = await first.evaluate<string | null>(`localStorage.getItem(${JSON.stringify(WELCOME_KEY)})`);
    if (stored === null) context.failures.push(`${label}: confirming did not store ${WELCOME_KEY}`);
    let resumed: string[] = [];
    const deadline = Date.now() + WELCOME_RESUME_MS;
    while (resumed.length === 0 && Date.now() < deadline) {
      resumed = apiRequests(first.log.network.slice(mark), context.origin);
      if (resumed.length === 0) await delay(150);
    }
    if (resumed.length === 0) context.failures.push(`${label}: no API request started within ${WELCOME_RESUME_MS} ms of confirming the welcome`);
    const loaded = await first.waitUntil(textsShown([FIXTURE_MOVIE.title]), 15_000, `${label}: the title after confirming`).then(() => true, () => false);
    if (!loaded) context.failures.push(`${label}: "${FIXTURE_MOVIE.title}" did not load after the welcome was confirmed`);
    context.rows.push({check: 'browser welcome', path: page.path, status: state.open && early.length === 0 ? 'held' : 'leaked', detail: `${early.length} service requests before confirming, ${resumed.length} API requests after (${resumed.slice(0, 2).map((url) => new URL(url).pathname).join(' ') || 'none'}), title ${loaded ? 'loaded' : 'missing'} after confirming`});
  } catch (error) {
    context.failures.push(`${label}: ${(error as Error).message}`);
  } finally {
    await first.close();
  }
  const next = await openTab(devTools, context.origin);
  try {
    await next.navigate('/');
    await next.waitUntil(HYDRATED, 20_000, 'next visit hydration');
    await delay(1500);
    const state = await next.evaluate<WelcomeState>(WELCOME_STATE);
    if (state.open) context.failures.push('next visit: the welcome showed again after it was confirmed');
    if (state.stored === null) await seedWelcome(devTools, context.origin);
    reportConsole(context, 'next visit', next);
    await next.screenshot(shotPath(shots, 'welcome-next-visit'));
    context.rows.push({check: 'browser welcome', path: '/', status: state.open ? 'shown again' : 'dismissed', detail: `${WELCOME_KEY} ${state.stored === null ? 'missing' : 'stored'}`});
  } finally {
    await next.close();
  }
}

interface PageState {
  path: string;
  title: string;
  mains: number;
  jsonLd: number;
  text: string;
}

async function browserColdLoads(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  for (const width of BROWSER_WIDTHS) {
    for (const page of BROWSER_PAGES) {
      const label = `${page.path} at ${width} px`;
      const tab = await openTab(devTools, context.origin, {width, height: width < 600 ? 844 : 800});
      try {
        await tab.navigate(page.path);
        await tab.waitUntil(HYDRATED, 20_000, `${label} hydration`);
        await delay(1500);
        const expected = [page.name, ...(page.texts ?? [])].filter((value) => value !== undefined);
        if (expected.length > 0) await tab.waitUntil(textsShown(expected), 10_000, `${label} content`).catch(() => null);
        const state = await tab.evaluate<PageState>(PAGE_STATE);
        const loaders = loaderRequests(tab);
        if (loaders.length > 0) context.failures.push(`${label}: the cold load requested loader data (${loaders.join(', ')})`);
        if (state.mains !== 1) context.failures.push(`${label}: ${state.mains} elements carry id="main" after hydration`);
        if (state.title !== page.title) context.failures.push(`${label}: document.title is "${state.title}" after hydration, expected "${page.title}"`);
        if (state.jsonLd !== 0) context.failures.push(`${label}: ${state.jsonLd} JSON-LD scripts after hydration, expected none`);
        if (page.name && !state.text.includes(page.name)) context.failures.push(`${label}: the hydrated screen does not show "${page.name}"`);
        for (const value of page.texts ?? []) if (!state.text.includes(value)) context.failures.push(`${label}: the hydrated screen does not show "${value}"`);
        reportConsole(context, label, tab);
        await tab.screenshot(shotPath(shots, `cold-${width}${page.path === '/' ? '-home' : page.path.replaceAll('/', '-')}`));
        context.rows.push({check: 'browser cold load', path: `${page.path} @ ${width}px`, status: 'hydrated', detail: `${loaders.length} loader requests, ${tab.log.blocked.length} external requests blocked`});
      } finally {
        await tab.close();
      }
    }
  }
}

async function homeTitles(origin: string): Promise<string[]> {
  const response = await request(origin, '/api/v2/home');
  if (response.status !== 200) {
    await response.arrayBuffer();
    return [];
  }
  const body: Partial<CatalogHomeResponse> = await response.json();
  const titles: string[] = [];
  for (const item of (body.rails ?? []).flatMap<MovieSummary | ShowSummary>((rail) => rail.items ?? [])) {
    if (item.type !== 'movie' || titles.includes(item.title)) continue;
    const detail = await request(origin, `/api/v2/title/movie/${item.id}`);
    await detail.arrayBuffer();
    if (detail.status === 200) titles.push(item.title);
  }
  return titles;
}

interface NavigationTarget extends Point {
  name: string;
}

async function browserClientNavigation(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  const titles = await homeTitles(context.origin);
  if (titles.length === 0) {
    context.failures.push('client navigation: no Home rail movie has a title detail in the export');
    return;
  }
  const tab = await openTab(devTools, context.origin);
  try {
    await tab.navigate('/');
    await tab.waitUntil(HYDRATED, 20_000, '/ hydration');
    const findTarget = `(() => {
      const titles = ${JSON.stringify(titles)};
      const main = document.getElementById('main');
      const nodes = main ? [...main.querySelectorAll('a[href^="/title/"], [role="link"], [role="button"]')] : [];
      for (const node of nodes) {
        const name = titles.find((title) => node.textContent.trim().length > 0 && node.textContent.includes(title));
        if (!name) continue;
        node.scrollIntoView({block: 'center'});
        const box = node.getBoundingClientRect();
        return {name, x: box.left + box.width / 2, y: box.top + box.height / 2};
      }
      return null;
    })()`;
    const target = await tab.waitUntil<NavigationTarget>(findTarget, 20_000, 'a Home rail item');
    await delay(300);
    const point = await tab.evaluate<NavigationTarget>(findTarget);
    const before = tab.log.requests.length;
    await tab.evaluate(FRAME_PROBE);
    await tab.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: point.x, y: point.y});
    await tab.send('Input.dispatchMouseEvent', {type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1});
    await tab.send('Input.dispatchMouseEvent', {type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1});
    await tab.waitUntil(`location.pathname.startsWith('/title/')`, 10_000, 'navigation to the title');
    await delay(1500);
    const frames = await tab.evaluate<NavigationFrame[]>('window.__webCheckFrames');
    const pathFrame = frames.findIndex((frame) => frame.path.startsWith('/title/'));
    const state = await tab.evaluate<PageState>(PAGE_STATE);
    const loaders = tab.log.requests.slice(before).filter((url) => new URL(url).pathname.startsWith('/_expo/loaders/'));
    const chunks = tab.log.requests.slice(before).filter((url) => new URL(url).pathname.endsWith('.js')).map((url) => new URL(url).pathname.split('/').pop());
    const detailPath = titleDetailPath(new URL(state.path, context.origin).pathname);
    const detail = detailPath === null ? null : await request(context.origin, detailPath);
    await detail?.arrayBuffer();
    const detailAvailable = detail?.status === 200;
    const verdict = clientNavigationVerdict(frames, target.name, detailAvailable);
    const {first} = verdict;
    const later = first < 0 ? [] : frames.slice(first);
    context.failures.push(...verdict.failures);
    context.notes.push(...verdict.notes);
    if (loaders.length > 0) context.failures.push(`client navigation: requested loader data (${loaders.join(', ')})`);
    if (state.mains !== 1) context.failures.push(`client navigation: ${state.mains} elements carry id="main" after navigating`);
    const duplicateFrames = later.filter((frame) => frame.mains !== 1).length;
    if (duplicateFrames > 0) context.notes.push(`client navigation: ${duplicateFrames} transition frames had ${later.find((frame) => frame.mains !== 1)!.mains} id="main" elements`);
    reportConsole(context, 'client navigation', tab);
    await tab.screenshot(shotPath(shots, 'client-navigation'));
    const painted = first >= 0 && frames[first].header.includes(target.name);
    context.rows.push({check: 'client navigation', path: state.path, status: first < 0 ? 'missing' : `frame ${first}`, detail: `"${target.name}" ${painted ? 'in' : 'missing from'} the first title frame (URL changed at frame ${pathFrame}), ${loaders.length} loader requests, chunks loaded on tap: ${chunks.join(' ') || 'none'}`});
  } finally {
    await tab.close();
  }
}

const VISIBLE = `(node) => { const style = getComputedStyle(node); const box = node.getBoundingClientRect(); return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0; }`;

function screenState(selectors: readonly string[]): string {
  return `(() => {
    const visible = ${VISIBLE};
    const screens = document.querySelectorAll('main[data-screen]');
    const top = screens[screens.length - 1];
    if (!top) return {path: location.pathname, headings: [], text: '', found: []};
    const headings = [...top.querySelectorAll('h1, [role="heading"][aria-level="1"]')].filter(visible).map((node) => node.textContent.trim()).filter(Boolean);
    return {path: location.pathname, headings, text: top.innerText, found: ${JSON.stringify(selectors)}.filter((selector) => top.querySelector(selector) !== null)};
  })()`;
}

function linkPoint(pattern: string, reveal: string | null): string {
  return `(() => {
    const visible = ${VISIBLE};
    const pattern = new RegExp(${JSON.stringify(pattern)});
    const screens = document.querySelectorAll('main[data-screen]');
    const top = screens[screens.length - 1];
    if (!top) return null;
    for (const node of top.querySelectorAll('a[href]')) {
      const href = node.getAttribute('href');
      if (!pattern.test(href) || node.closest('[aria-hidden="true"]') !== null || !visible(node)) continue;
      node.scrollIntoView({block: 'center', inline: 'center'});
      const box = node.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (hit === null || !node.contains(hit)) continue;
      return {href, x, y};
    }
    const revealed = ${JSON.stringify(reveal)} === null ? [] : top.querySelectorAll(${JSON.stringify(reveal)});
    revealed[revealed.length - 1]?.scrollIntoView({block: 'center', inline: 'center'});
    return null;
  })()`;
}

interface LogMark {
  requests: number;
  blocked: number;
}

interface Reached {
  state: ScreenState | null;
  failures: string[];
}

interface ClickThroughStep extends Reached {
  expected: ClickThroughExpectation;
}

async function reach(tab: Tab, expected: ClickThroughExpectation, since: LogMark): Promise<Reached> {
  const deadline = Date.now() + CLICK_THROUGH_TIMEOUT_MS;
  for (;;) {
    const state = await tab.evaluate<ScreenState | null>(screenState(expected.selectors)).catch(() => null);
    const requested = [...tab.log.requests.slice(since.requests), ...tab.log.blocked.slice(since.blocked)];
    const failures = clickThroughVerdict(expected, state, requested);
    if (failures.length === 0 || expected.missing !== null || Date.now() > deadline) return {state, failures};
    await delay(150);
  }
}

function logMark(tab: Tab): LogMark {
  return {requests: tab.log.requests.length, blocked: tab.log.blocked.length};
}

interface LinkPoint extends Point {
  href: string;
}

async function follow(tab: Tab, label: string, pattern: string, expectationOf: (path: string) => ClickThroughExpectation, reveal: string | null = null): Promise<ClickThroughStep> {
  await tab.waitUntil(linkPoint(pattern, reveal), CLICK_THROUGH_TIMEOUT_MS, `${label}: a link matching ${pattern}`);
  await delay(300);
  const point = await tab.waitUntil<LinkPoint>(linkPoint(pattern, reveal), CLICK_THROUGH_TIMEOUT_MS, `${label}: a link matching ${pattern}`);
  const from = await tab.evaluate<string>('location.pathname');
  const since = logMark(tab);
  await click(tab, point);
  await tab.waitUntil(`location.pathname !== ${JSON.stringify(from)}`, CLICK_THROUGH_TIMEOUT_MS, `${label}: leaving ${from} for ${point.href}`);
  const expected = expectationOf(await tab.evaluate<string>('location.pathname'));
  return {expected, ...(await reach(tab, expected, since))};
}

async function goBack(tab: Tab, expected: ClickThroughExpectation): Promise<ClickThroughStep> {
  const since = logMark(tab);
  await tab.evaluate('(history.back(), true)');
  return {expected, ...(await reach(tab, expected, since))};
}

async function browserClickThrough(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  const plan = clickThroughPlan();
  if (plan.heroes.length === 0 || plan.rail === null || plan.show === null) {
    context.failures.push(`click-through: Home needs a hero movie, a rail movie outside the hero and a show with a find fixture (${JSON.stringify(plan)})`);
    return;
  }
  const home = homeExpectation(plan);
  for (const width of BROWSER_WIDTHS) {
    const label = `click-through at ${width} px`;
    const tab = await openTab(devTools, context.origin, {width, height: width < 600 ? 844 : 800});
    const visited: string[] = [];
    const failures: string[] = [];
    const record = (step: ClickThroughStep) => {
      visited.push(step.state?.path ?? step.expected.label);
      failures.push(...step.failures.map((failure) => `${label}: ${failure}`));
      return step.failures.length === 0;
    };
    try {
      await tab.navigate('/');
      await tab.waitUntil(HYDRATED, 20_000, `${label}: Home hydration`);
      const steps = [
        () => reach(tab, home, logMark(tab)).then((result) => ({expected: home, ...result})),
        () => follow(tab, 'the hero', moviePattern(plan.heroes), (path) => movieExpectation(Number(/^\/title\/movie\/(\d+)/.exec(path)?.[1] ?? 0))),
        () => goBack(tab, home),
        () => follow(tab, 'a rail movie', moviePattern([plan.rail!]), () => movieExpectation(plan.rail!)),
        () => goBack(tab, home),
        () => follow(tab, 'a show', `^/title/tv/${plan.show!.id}$`, () => showExpectation(plan.show!.id, plan.show!.imdbId), 'a[href^="/title/tv/"]'),
        () => follow(tab, 'a season', `^/title/tv/${plan.show!.id}/season/\\d+$`, (path) => seasonExpectation(plan.show!.id, Number(/\/season\/(\d+)$/.exec(path)?.[1] ?? -1))),
        () => goBack(tab, {...showExpectation(plan.show!.id, plan.show!.imdbId), artwork: []}),
        () => goBack(tab, home),
        () => follow(tab, 'See all shows', `^${SHOWS_PATH}$`, () => showsExpectation()),
        () => goBack(tab, home),
      ];
      const reached: ClickThroughStep[] = [];
      for (const [index, run] of steps.entries()) {
        const step = await run();
        const passed = record(step);
        await tab.screenshot(shotPath(shots, `click-through-${width}-${index}`));
        if (!passed) break;
        if (step.expected !== home && !reached.some((other) => other.state!.path === step.state!.path)) reached.push(step);
      }
      for (const {expected, state} of reached) {
        const cold = {...expected, label: `${expected.label} loaded cold`, artwork: []};
        await tab.navigate(state!.path);
        await tab.waitUntil(HYDRATED, 20_000, `${label}: ${state!.path} hydration`);
        record({...(await reach(tab, cold, logMark(tab))), expected: cold});
      }
      failures.push(...titleApiErrors(tab.log.responses).map((error) => `${label}: ${error}`));
    } catch (error) {
      failures.push(`${label}: ${(error as Error).message}`);
    } finally {
      reportConsole(context, label, tab);
      await tab.close();
    }
    context.failures.push(...failures);
    context.rows.push({check: 'browser click-through', path: `${width}px`, status: failures.length === 0 ? 'reached' : `${failures.length} failures`, detail: visited.join(' > ')});
  }
}

const ERROR_PAGE_STATE = `(() => {
  const visible = ${VISIBLE};
  const screens = document.querySelectorAll('main[data-screen]');
  const top = screens[screens.length - 1];
  const alert = top?.querySelector('[role="alert"]');
  if (!top || !alert || !location.pathname.startsWith('/title/')) return null;
  const headings = [...top.querySelectorAll('h1, [role="heading"][aria-level="1"]')].filter(visible);
  const name = headings.length === 1 ? headings[0].textContent.trim() : '';
  return {path: location.pathname, headings: headings.map((node) => node.textContent.trim()), inAlert: headings.length === 1 && alert.contains(headings[0]), occurrences: name === '' ? 0 : top.innerText.split(name).length - 1};
})()`;

async function browserTitleErrorPage(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  const {rail} = clickThroughPlan();
  if (rail === null) return;
  const failing = `/api/v2/title/movie/${rail}`;
  const fulfill = (url: string) => (new URL(url).pathname === failing ? {status: 502, body: JSON.stringify({error: {code: 'upstream_unavailable', message: 'The catalog is unavailable.'}})} : null);
  for (const width of BROWSER_WIDTHS) {
    const label = `title error page at ${width} px`;
    const tab = await openTab(devTools, context.origin, {width, height: width < 600 ? 844 : 800, fulfill});
    let state: ErrorPageState | null = null;
    try {
      await tab.navigate('/');
      await tab.waitUntil(HYDRATED, 20_000, `${label}: Home hydration`);
      await tab.waitUntil(linkPoint(moviePattern([rail]), null), CLICK_THROUGH_TIMEOUT_MS, `${label}: the rail movie`);
      await delay(300);
      await click(tab, await tab.waitUntil<LinkPoint>(linkPoint(moviePattern([rail]), null), CLICK_THROUGH_TIMEOUT_MS, `${label}: the rail movie`));
      state = await tab.waitUntil<ErrorPageState>(ERROR_PAGE_STATE, 20_000, `${label}: the error page`).catch(() => null);
      await delay(500);
      state = (await tab.evaluate<ErrorPageState | null>(ERROR_PAGE_STATE)) ?? state;
      context.failures.push(...errorPageVerdict(label, state));
      await tab.screenshot(shotPath(shots, `title-error-${width}`));
    } catch (error) {
      context.failures.push(`${label}: ${(error as Error).message}`);
    } finally {
      reportConsole(context, label, tab);
      await tab.close();
    }
    context.rows.push({check: 'browser title error', path: `${state?.path ?? failing} @ ${width}px`, status: state === null ? 'missing' : `${state.headings.length} H1`, detail: `${failing} answered 502; ${JSON.stringify(state?.headings ?? [])}`});
  }
}

async function browserNoScriptNavigation(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  for (const {width, nav} of NAV_WIDTHS) {
    for (const path of ['/', '/search', MOVIE_PATH]) {
      const tab = await openTab(devTools, context.origin, {width, scripts: false});
      try {
        await tab.navigate(path);
        const visible = await tab.evaluate<(string | null)[]>(VISIBLE_NAV);
        if (visible.length !== 1 || visible[0] !== nav) context.failures.push(`${path} at ${width} px without JavaScript: visible navigation ${JSON.stringify(visible)}, expected ["${nav}"]`);
        await tab.screenshot(shotPath(shots, `nojs-${width}${path === '/' ? '-home' : path.replaceAll('/', '-')}`));
        context.rows.push({check: 'no-JS navigation', path: `${path} @ ${width}px`, status: visible.join(',') || 'none', detail: `expected ${nav}`});
      } finally {
        await tab.close();
      }
    }
  }
}

interface ThemeState {
  theme: string | null;
  surface: string;
  themeColor: string | null;
}

async function browserLightTheme(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  const path = MOVIE_PATH;
  const colors = bootColors(await (await request(context.origin, path)).text());
  if (colors === null) {
    context.failures.push(`${path}: the server HTML has no theme boot script`);
    return;
  }
  const tab = await openTab(devTools, context.origin, {scriptDelayMs: THEME_SCRIPT_DELAY_MS});
  try {
    await tab.navigate('/robots.txt');
    await tab.evaluate(`localStorage.setItem('v2.prefs', ${JSON.stringify(LIGHT_PREFERENCES)}); true`);
    await tab.send('Page.addScriptToEvaluateOnNewDocument', {source: THEME_FRAMES});
    await tab.navigate(path);
    await tab.waitUntil(HYDRATED, 20_000, 'light theme hydration');
    await tab.waitUntil('window.__webCheckThemeDone === true', 20_000, 'light theme frame sampling');
    const frames = await tab.evaluate<ThemeFrame[]>('window.__webCheckThemeFrames ?? []');
    const settled = await tab.evaluate<ThemeState>(THEME_STATE);
    const first = frames[0] ?? null;
    for (const failure of themeFrameFailures(frames, 'light', colors.light)) context.failures.push(`light theme: ${failure}`);
    if (settled.theme !== 'light' || settled.surface.toLowerCase() !== colors.light.toLowerCase()) {
      context.failures.push(`light theme: after hydration the document is ${settled.theme} ${settled.surface}; the preferences store must start from ${LIGHT_PREFERENCES} in v2.prefs (B2.11)`);
    }
    reportConsole(context, 'light theme', tab);
    await tab.screenshot(shotPath(shots, 'light-theme-title'));
    const before = frames.filter((frame) => themeFramePhase(frame) === 'before hydration').length;
    context.rows.push({check: 'light theme boot', path, status: first?.theme ?? 'none', detail: `${frames.length} frames (${before} before hydration), first ${first?.surface ?? '?'} theme-color ${first?.themeColor ?? '?'}, after hydration ${settled.theme} ${settled.surface}`});
  } finally {
    await tab.close();
  }
}

interface LegacyBrowserRow {
  path: string;
  destination: string;
  text?: string;
}

async function browserLegacy(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  const rows: LegacyBrowserRow[] = [
    ...CLIENT_LEGACY_ROWS,
    ...LEGACY_REDIRECT_ROWS.map((row) => ({path: row.path, destination: row.location, text: row.text})),
    ...readJson<LegacyRedirect[]>('config/legacy-redirects.json')
      .filter((entry) => entry.destination.startsWith('/'))
      .map((entry) => ({path: `${entry.source}${QUERY_KEPT_REDIRECTS[entry.source] ?? ''}`, destination: `${entry.destination}${QUERY_KEPT_REDIRECTS[entry.source] ?? ''}`})),
  ];
  for (const row of rows) {
    const tab = await openTab(devTools, context.origin);
    try {
      await tab.navigate(row.path);
      let state: PageState | null = null;
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        state = await tab.evaluate<PageState | null>(PAGE_STATE).catch(() => null);
        if (state !== null && sameDestination(state.path, row.destination) && (!row.text || state.text.includes(row.text))) break;
        await delay(150);
      }
      const reached = state !== null && sameDestination(state.path, row.destination) && (!row.text || state.text.includes(row.text));
      if (reached) {
        await delay(1000);
        state = await tab.evaluate<PageState>(PAGE_STATE);
      }
      if (!reached) context.failures.push(`${row.path}: the browser ended at ${state?.path ?? 'nothing'}, expected ${row.destination}${row.text ? ` showing "${row.text}"` : ''}`);
      else if (hasGroupSegments(state!.path)) context.failures.push(`${row.path}: the address bar shows the grouped path ${state!.path}`);
      reportConsole(context, row.path, tab);
      if (row.text) await tab.screenshot(shotPath(shots, `legacy${row.path.split('?')[0].replaceAll('/', '-')}`));
      context.rows.push({check: 'browser legacy', path: row.path, status: reached ? 'reached' : 'missed', detail: state?.path ?? ''});
    } finally {
      await tab.close();
    }
  }
}

const CANONICAL_PROBE = `(() => {
  const probe = {pushes: 0, replaces: [], frames: [], startLength: history.length};
  window.__canonicalProbe = probe;
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  history.pushState = (...args) => {
    probe.pushes += 1;
    return push(...args);
  };
  history.replaceState = (...args) => {
    probe.replaces.push(String(args[2] ?? ''));
    return replace(...args);
  };
  const ids = new WeakMap();
  let next = 1;
  const sample = () => {
    const screens = document.querySelectorAll('main[data-screen]');
    const top = screens[screens.length - 1] ?? null;
    if (top !== null && !ids.has(top)) ids.set(top, next++);
    const heading = top ? [...top.querySelectorAll('h1, [role="heading"][aria-level="1"]')].map((node) => node.textContent.trim()).join(' | ') : '';
    probe.frames.push({path: location.pathname + location.search, screen: top === null ? 0 : ids.get(top), heading, length: history.length});
    if (probe.frames.length < 1200) requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
})();`;

export interface CanonicalRow {
  path: string;
  url: string;
}

export interface CanonicalFrame {
  path: string;
  screen: number;
  heading: string;
  length: number;
}

export interface CanonicalProbe {
  pushes: number;
  replaces: string[];
  frames: CanonicalFrame[];
  startLength: number;
}

export function canonicalVerdict(row: CanonicalRow, probe: CanonicalProbe | null, name: string): string[] {
  const failures: string[] = [];
  if (probe === null) return [`${row.path}: the canonical probe did not run`];
  const titled = probe.frames.findIndex((frame) => frame.heading.includes(name));
  const replaced = probe.frames.findIndex((frame) => frame.path === row.url);
  const last = probe.frames[probe.frames.length - 1];
  if (titled < 0) failures.push(`${row.path}: "${name}" never painted`);
  if (replaced < 0 || last?.path !== row.url) failures.push(`${row.path}: the address bar ended at ${last?.path ?? 'nothing'}, expected ${row.url}`);
  if (probe.pushes > 0) failures.push(`${row.path}: ${probe.pushes} history entries were pushed; the canonical URL replaces the entry`);
  if (!probe.replaces.some((url) => url === row.url || url.endsWith(row.url))) failures.push(`${row.path}: history.replaceState never wrote ${row.url}`);
  if (last !== undefined && last.length !== probe.startLength) failures.push(`${row.path}: history.length went from ${probe.startLength} to ${last.length}`);
  if (titled >= 0 && replaced >= 0) {
    const before = probe.frames[Math.min(titled, replaced)].screen;
    const remounted = probe.frames.slice(Math.min(titled, replaced)).some((frame) => frame.screen !== before);
    if (remounted) failures.push(`${row.path}: the title screen remounted when the URL changed (screen ${before} was replaced)`);
  }
  return failures;
}

async function browserCanonicalReplacement(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  for (const row of CANONICAL_REPLACEMENTS) {
    const tab = await openTab(devTools, context.origin);
    let probe: CanonicalProbe | null = null;
    try {
      await tab.send('Page.addScriptToEvaluateOnNewDocument', {source: CANONICAL_PROBE});
      await tab.navigate(row.path);
      await tab.waitUntil(HYDRATED, 20_000, `${row.path} hydration`);
      await tab.waitUntil(`location.pathname + location.search === ${JSON.stringify(row.url)}`, 15_000, `${row.path}: the canonical URL`).catch(() => null);
      await delay(1000);
      probe = await tab.evaluate<CanonicalProbe | null>('window.__canonicalProbe ?? null');
      context.failures.push(...canonicalVerdict(row, probe, FIXTURE_MOVIE.title));
      reportConsole(context, row.path, tab);
      await tab.screenshot(shotPath(shots, `canonical${row.path.split('?')[0].replaceAll('/', '-')}`));
    } catch (error) {
      context.failures.push(`${row.path}: ${(error as Error).message}`);
    } finally {
      await tab.close();
    }
    const last = probe?.frames?.at(-1);
    context.rows.push({check: 'browser canonical URL', path: row.path, status: last?.path === row.url ? 'replaced' : 'kept', detail: `${last?.path ?? '?'}; ${probe?.pushes ?? '?'} pushes, ${probe?.replaces?.length ?? '?'} replaceState calls, history.length ${probe?.startLength ?? '?'} > ${last?.length ?? '?'}, screens ${[...new Set((probe?.frames ?? []).map((frame) => frame.screen))].join(',')}`});
  }
}

async function browserClientNotFound(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  for (const row of CLIENT_NOT_FOUND_PATHS) {
    const tab = await openTab(devTools, context.origin);
    let state: (ScreenState & {title: string}) | null = null;
    try {
      await tab.navigate(row.path);
      await tab.waitUntil(HYDRATED, 20_000, `${row.path} hydration`);
      state = await tab.waitUntil<ScreenState & {title: string}>(`(() => { const state = ${screenState([])}; return state.headings.includes(${JSON.stringify(row.heading)}) && state.text.includes(${JSON.stringify(row.text)}) ? {...state, title: document.title} : null; })()`, 15_000, `${row.path}: the not-found page`).catch(() => null);
      await delay(500);
      const title = await tab.evaluate<string>('document.title');
      if (state === null) context.failures.push(`${row.path}: the not-found page ("${row.heading}", "${row.text}") never rendered`);
      if (title !== row.title) context.failures.push(`${row.path}: document.title is "${title}", expected "${row.title}"`);
      reportConsole(context, row.path, tab);
      await tab.screenshot(shotPath(shots, `not-found${row.path.replaceAll('/', '-')}`));
      context.rows.push({check: 'browser not found', path: row.path, status: state === null ? 'missing' : 'shown', detail: `${title}; ${state?.headings?.join(' | ') ?? 'no heading'}`});
    } catch (error) {
      context.failures.push(`${row.path}: ${(error as Error).message}`);
    } finally {
      await tab.close();
    }
  }
}

async function browserNotices(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  for (const width of BROWSER_WIDTHS) {
    for (const target of NOTICE_TARGETS) {
      const label = `${target.path}${target.name === undefined ? '' : ` ${target.name}`} notice at ${width} px`;
      const tab = await openTab(devTools, context.origin, {width, height: width < 600 ? 844 : 800});
      try {
        await tab.navigate(target.path);
        await tab.waitUntil(HYDRATED, 20_000, `${label} hydration`);
        const found = await tab.waitUntil<Point>(centreOf(target.selector), 15_000, `${label} release`).catch(() => null);
        let notice: NoticeState | null = null;
        let closed = false;
        if (found === null) context.failures.push(`${label}: no release matches ${target.selector}`);
        else {
          await delay(300);
          await click(tab, await tab.evaluate<Point>(centreOf(target.selector)));
          notice = await tab.waitUntil<NoticeState>(noticeState(NOTICE_TITLE), 10_000, `${label} sheet`).catch(() => null);
        }
        if (found !== null && notice === null) context.failures.push(`${label}: tapping the release did not open "${NOTICE_TITLE}"`);
        if (notice !== null) {
          for (const value of [...NOTICE_COPY, ...target.texts]) if (!notice.text.includes(value)) context.failures.push(`${label}: the notice does not show "${value}"`);
          if (/torrent|magnet/i.test(notice.text)) context.failures.push(`${label}: the notice names a torrent or magnet`);
          const settled = await settledNotice(tab);
          await tab.screenshot(shotPath(shots, `notice-${width}${target.path.replaceAll('/', '-')}${target.name === undefined ? '' : `-${target.name}`}`));
          if (!settled?.dismiss) context.failures.push(`${label}: the notice has no "Got it" button`);
          else {
            await click(tab, settled.dismiss);
            closed = await tab.waitUntil(`${noticeState(NOTICE_TITLE)} === null`, 5_000, `${label} dismissal`).then(() => true, () => false);
            if (!closed) context.failures.push(`${label}: "Got it" did not close the notice`);
          }
        }
        reportConsole(context, label, tab);
        context.rows.push({check: 'browser notice', path: `${target.path} @ ${width}px`, status: notice === null ? 'missing' : closed ? 'opened and closed' : 'opened', detail: `${target.selector}, ${tab.log.blocked.length} external requests blocked`});
      } finally {
        await tab.close();
      }
    }
  }
}

async function browserShowsDecoration(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  for (const width of BROWSER_WIDTHS) {
    const label = `${SHOWS_PATH} at ${width}x560`;
    const tab = await openTab(devTools, context.origin, {width, height: 560});
    try {
      await tab.navigate(SHOWS_PATH);
      await tab.waitUntil(HYDRATED, 20_000, `${label} hydration`);
      await tab.waitUntil(textsShown([FIXTURE_SHOWS[0].title]), 10_000, `${label} grid`).catch(() => null);
      await delay(1500);
      const first = await tab.evaluate<ShowCard[]>(SHOWS_VISIBILITY);
      if (first.length === 0) context.failures.push(`${label}: the grid shows no cards`);
      context.failures.push(...decorationVerdict(first, findRequestKeys(tab.log.requests), label));
      await tab.screenshot(shotPath(shots, `shows-${width}`));
      const scrolled = await tab.evaluate<boolean>(SCROLL_SHOWS_TO_END);
      await delay(1500);
      const second = await tab.evaluate<ShowCard[]>(SHOWS_VISIBILITY);
      const looked = findRequestKeys(tab.log.requests);
      if (scrolled) context.failures.push(...decorationVerdict(second, looked, `${label} after scrolling`));
      const listed = new Set(second.map((card) => card.key));
      const missing = FIXTURE_SHOW_KEYS.filter((key) => !listed.has(key));
      if (missing.length > 0 || listed.size !== FIXTURE_SHOW_KEYS.length) {
        context.failures.push(`${label}: after paging the grid lists ${listed.size} shows, expected ${FIXTURE_SHOW_KEYS.length}${missing.length > 0 ? ` (missing ${missing.join(', ')})` : ''}`);
      }
      const pages = showsPagesRequested(tab.log.requests);
      if (pages.join() !== FIXTURE_SHOW_PAGE_NUMBERS.join()) context.failures.push(`${label}: requested show pages ${pages.join(', ') || 'none'}, expected ${FIXTURE_SHOW_PAGE_NUMBERS.join(', ')}`);
      const unattributed = offScreenLookups([first, second], looked);
      if (unattributed.length > 0) context.failures.push(`${label}: ${unattributed.join(', ')} looked up without appearing on screen; the grid looks up only the cards it has shown`);
      reportConsole(context, label, tab);
      context.rows.push({
        check: 'browser shows',
        path: `${SHOWS_PATH} @ ${width}x560`,
        status: `${listed.size} cards`,
        detail: `pages ${pages.join(', ')}; ${looked.length} looked up, ${unattributed.length} never on screen; ${scrolled ? 'scrolled to the end' : 'nothing to scroll'}`,
      });
    } finally {
      await tab.close();
    }
  }
}

interface GuideState {
  path: string;
  title: string;
  canonical: string | null;
  brand: string;
  legal: string | null;
  overflow: number;
}

async function browserPublicPages(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  const pages: PublicPage[] = [{path: GUIDE_PAGE.paths[0], title: GUIDE_PAGE.title, canonical: GUIDE_PAGE.canonical}, ...PUBLIC_PAGES];
  for (const page of pages) {
    const name = page.path.replace(/^\//, '').replace(/\.html$/, '');
    for (const width of GUIDE_PAGE.widths) {
      const tab = await openTab(devTools, context.origin, {width});
      try {
        await tab.navigate(page.path);
        const state = await tab.evaluate<GuideState>(GUIDE_STATE);
        const label = `${page.path} at ${width} px`;
        const reached = state.title === page.title && state.canonical === page.canonical;
        if (!reached) context.failures.push(`${label}: the browser shows "${state.title}" at ${state.path}, not "${page.title}"`);
        if (state.brand === '') context.failures.push(`${label}: brand.css did not load (no --c-surface)`);
        if (state.legal !== 'solid') context.failures.push(`${label}: legal.css did not style the page header`);
        if (state.overflow > 0) context.failures.push(`${label}: the page scrolls sideways by ${state.overflow} px`);
        reportConsole(context, label, tab);
        await tab.screenshot(shotPath(shots, `${name}-${width}`), {fullPage: page.tall !== true});
        context.rows.push({check: 'browser public page', path: `${state.path} @ ${width}px`, status: reached ? name : 'other', detail: `${tab.log.blocked.length} external requests blocked`});
      } finally {
        await tab.close();
      }
    }
  }
}

const HOME_SCROLL = `((distance) => {
  const main = document.getElementById('main');
  const nodes = main ? [...main.querySelectorAll('*')] : [];
  const scroller = nodes.find((node) => /(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 10);
  if (!scroller) return null;
  scroller.scrollTop = Math.min(scroller.scrollTop + distance, scroller.scrollHeight - scroller.clientHeight);
  const heading = [...main.querySelectorAll('[role="heading"], h1, h2, h3')].find((node) => node.textContent.trim() === ${JSON.stringify(FIRST_GENRE_RAIL)});
  return {
    offset: Math.round(scroller.scrollTop),
    end: scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2,
    actionTop: heading ? Math.round(heading.getBoundingClientRect().top) : null,
  };
})`;
const HOME_HERO_READY = `(() => { const hero = document.querySelector('[role="region"][aria-label="Featured titles"]'); return !!hero && !hero.querySelector('[aria-busy="true"]'); })()`;

function isGenreRequest(url: string): boolean {
  return new URL(url).pathname === '/api/v2/discover';
}

function genreRequests(tab: Tab): string[] {
  return tab.log.requests.filter(isGenreRequest).map((url) => new URL(url).search);
}

interface ScrollPosition {
  offset: number;
  end: boolean;
  actionTop: number | null;
}

async function browserHomeGenreRails(context: CheckContext, devTools: DevTools, shots: string | null): Promise<void> {
  for (const width of BROWSER_WIDTHS) {
    const height = width < 600 ? 844 : 800;
    const label = `/ genre rails at ${width} px`;
    const tab = await openTab(devTools, context.origin, {width, height});
    try {
      await tab.navigate('/');
      await tab.waitUntil(HYDRATED, 20_000, `${label} hydration`);
      await tab.waitUntil(HOME_HERO_READY, 20_000, `${label} hero`);
      await delay(2000);
      const steps: GenreStep[] = [{offset: 0, actionTop: null, requests: genreRequests(tab)}];
      await tab.screenshot(shotPath(shots, `home-${width}`));
      for (let step = 0; step < 80; step += 1) {
        const position = await tab.evaluate<ScrollPosition | null>(`${HOME_SCROLL}(${Math.round(height / 2)})`);
        if (position === null) {
          context.failures.push(`${label}: Home has no scrolling container`);
          break;
        }
        await delay(400);
        steps.push({offset: position.offset, actionTop: position.actionTop, requests: genreRequests(tab)});
        if (position.end) break;
      }
      await delay(1500);
      const frames = await tab.evaluate<number>(`document.querySelectorAll('iframe').length`);
      const players = tab.log.requests.filter((url) => /(^|\.)(youtube|youtube-nocookie|ytimg)\.com$/.test(new URL(url).hostname));
      if (frames > 0 || players.length > 0) context.failures.push(`${label}: Home opened ${frames} iframe${frames === 1 ? '' : 's'} and requested ${players.length} player URL${players.length === 1 ? '' : 's'} without a tap`);
      const requests = genreRequests(tab);
      const timeline = [...tab.log.timeline.values()].filter((entry) => isGenreRequest(entry.url));
      const inFlight = maxInFlight(timeline);
      const verdict = genreRailVerdict(steps, height, inFlight);
      context.failures.push(...verdict.failures.map((failure) => `${label}: ${failure}`));
      context.notes.push(...verdict.notes.map((note) => `${label}: ${note}`));
      const opened = timeline[0]?.start ?? 0;
      const log = timeline.map((entry) => {
        const params = new URL(entry.url).searchParams;
        const at = steps.find((step) => step.requests.includes(new URL(entry.url).search));
        const took = entry.end === null ? 'open' : `${Math.round((entry.end - entry.start) * 1000)}ms`;
        return `${params.get('genre')}:${params.get('page')}@${at?.offset ?? 'end'}px+${Math.round((entry.start - opened) * 1000)}ms(${took})`;
      });
      context.notes.push(`${label}: network log (genre:page@scroll+start(duration)), at most ${inFlight} in flight: ${log.join(' ') || 'none'}`);
      reportConsole(context, label, tab);
      await tab.screenshot(shotPath(shots, `home-${width}-end`));
      context.rows.push({check: 'home genre rails', path: `/ @ ${width}px`, status: `${steps[0].requests.length} before scroll`, detail: `${requests.length} discover requests after scrolling ${steps.at(-1)!.offset} px, first at scroll ${verdict.first < 0 ? 'never' : steps[verdict.first].offset} px, at most ${inFlight} in flight, ${frames} iframes and ${players.length} player requests`});
    } finally {
      await tab.close();
    }
  }
}

interface BrowserOptions {
  browser: string;
  profile: string | null;
  shots: string | null;
}

async function browserChecks(context: CheckContext, {browser, profile, shots}: BrowserOptions): Promise<void> {
  if (shots !== null) mkdirSync(shots, {recursive: true});
  const chrome = await launchBrowser(browser, profile);
  try {
    await browserWelcome(context, chrome.devTools, shots);
    await browserColdLoads(context, chrome.devTools, shots);
    await browserHomeGenreRails(context, chrome.devTools, shots);
    await browserNotices(context, chrome.devTools, shots);
    await browserShowsDecoration(context, chrome.devTools, shots);
    await browserClientNavigation(context, chrome.devTools, shots);
    await browserClickThrough(context, chrome.devTools, shots);
    await browserTitleErrorPage(context, chrome.devTools, shots);
    await browserCanonicalReplacement(context, chrome.devTools, shots);
    await browserClientNotFound(context, chrome.devTools, shots);
    await browserNoScriptNavigation(context, chrome.devTools, shots);
    await browserLightTheme(context, chrome.devTools, shots);
    await browserLegacy(context, chrome.devTools, shots);
    await browserPublicPages(context, chrome.devTools, shots);
  } finally {
    await chrome.close();
  }
  const summary = consoleSummary(chrome.devTools.logs);
  if (summary.hydration + summary.exceptions > 0) context.failures.push(`browser: ${summary.hydration} hydration errors and ${summary.exceptions} page exceptions across ${summary.tabs} tabs`);
  context.rows.push({check: 'browser console', path: '*', status: summary.hydration + summary.exceptions === 0 ? 'clean' : 'errors', detail: `${summary.tabs} tabs: ${summary.hydration} hydration errors, ${summary.exceptions} page exceptions, ${summary.other} other console warnings or errors`});
}

async function checkPreviewServe(context: CheckContext): Promise<void> {
  for (const path of ['/', MOVIE_PATH, SEASON_PATH, SHOWS_PATH, '/no-such-page']) {
    const response = await context.fetchPage(path);
    const html = await response.text();
    if (response.headers.get('x-robots-tag') !== PREVIEW_ROBOTS) context.failures.push(`${path}: the preview answers X-Robots-Tag ${response.headers.get('x-robots-tag') ?? 'absent'}, expected ${PREVIEW_ROBOTS}`);
    if (robotsMetas(html).join() !== PREVIEW_ROBOTS) context.failures.push(`${path}: the preview robots meta is ${JSON.stringify(robotsMetas(html))}, expected ["${PREVIEW_ROBOTS}"]`);
    checkHeaders(context, path, response, {page: true});
    context.rows.push({check: 'preview page', path, status: response.status, detail: `X-Robots-Tag ${response.headers.get('x-robots-tag') ?? 'absent'}, robots ${robotsMetas(html).join() || 'none'}`});
  }
  for (const page of [GUIDE_PAGE.paths[2], ...PUBLIC_PAGES.map((entry) => entry.path)]) {
    const response = await context.fetchPage(page);
    const html = await response.text();
    if (robotsMetas(html).join() !== PREVIEW_ROBOTS) context.failures.push(`${page}: the preview's static page has robots meta ${JSON.stringify(robotsMetas(html))}, expected ["${PREVIEW_ROBOTS}"]; the platform serves these files without the route headers`);
    context.rows.push({check: 'preview static page', path: page, status: response.status, detail: `robots ${robotsMetas(html).join() || 'none'}`});
  }
  const api = await context.fetchPage('/api/v2/health');
  await api.arrayBuffer();
  if (api.headers.get('x-robots-tag') !== null) context.failures.push(`/api/v2/health: the preview adds X-Robots-Tag ${api.headers.get('x-robots-tag')} to API responses`);
  context.rows.push({check: 'preview API', path: '/api/v2/health', status: api.status, detail: `X-Robots-Tag ${api.headers.get('x-robots-tag') ?? 'absent'}`});
}

export interface CheckResult {
  failures: string[];
  notes: string[];
  rows: Row[];
  scanned: number;
  metrics: RenderMetrics | null;
}

export async function checkPreviewExport(previewDirectory: string, distDirectory: string): Promise<CheckResult> {
  const preview = resolve(ROOT, previewDirectory);
  const dist = resolve(ROOT, distDirectory);
  for (const directory of [preview, dist]) {
    if (!existsSync(join(directory, MANIFEST_FILE))) throw new Error(`${displayDirectory(directory)} is not a web export (no ${MANIFEST_FILE}). Run yarn export:web and yarn export:web:preview first.`);
  }
  const failures = previewExportFailures(preview, dist);
  const rows = [{check: 'preview files', path: displayDirectory(preview), status: failures.length === 0 ? 'derived' : 'fail', detail: `every file equals ${displayDirectory(dist)} except routes.json and ${previewRewrites(exportFiles(preview)).length - 1} HTML files, which carry ${PREVIEW_ROBOTS}`}];
  const server = await serveExport(previewDirectory);
  const context = createContext(server.origin, JSON.parse(readFileSync(join(preview, MANIFEST_FILE), 'utf8')));
  try {
    await checkPreviewServe(context);
  } finally {
    await server.stop();
  }
  return {failures: [...failures, ...context.failures], notes: context.notes, rows: [...rows, ...context.rows], scanned: 0, metrics: null};
}

export interface CheckOptions {
  fixtures?: string | null;
  browser?: string | null;
  profile?: string | null;
  shots?: string | null;
}

export async function checkWebExport(distDirectory: string, {fixtures = null, browser = null, profile = null, shots = null}: CheckOptions = {}): Promise<CheckResult> {
  const dist = resolve(ROOT, distDirectory);
  if (!existsSync(join(dist, 'server')) || !existsSync(join(dist, 'client'))) {
    throw new Error(`${displayDirectory(dist)} is not a web export with API routes (expected client/ and server/). Run yarn export:web first.`);
  }
  const fixtureDirectory = fixtureExportDirectory(distDirectory, fixtures);
  const server = await serveExport(fixtureDirectory);
  const manifest: RoutesManifest = JSON.parse(readFileSync(join(server.dist, 'server/_expo/routes.json'), 'utf8'));
  const context = createContext(server.origin, manifest);
  let metrics: RenderMetrics | null = null;
  try {
    const production = checkProductionExport(dist, server.dist);
    context.failures.push(...production.failures);
    context.notes.push(...production.notes);
    context.rows.push(...production.rows);
    checkStaticExport(context, dist, displayDirectory(dist));
    checkStaticExport(context, server.dist, displayDirectory(server.dist));
    checkManifest(context);
    await checkHealth(context);
    await checkV1Goldens(context);
    await checkHtmlRoutes(context);
    await checkTemplatePages(context);
    await checkAcceptInvariance(context);
    await checkDocumentErrors(context);
    await checkNoindexPages(context);
    await checkFiles(context);
    await checkGuide(context);
    await checkIndexing(context);
    await checkLegacyRows(context);
    await checkTitledRoutes(context);
    metrics = await measureRender(context);
    if (browser !== null) await browserChecks(context, {browser, profile, shots});
    checkRedirectLocations(context);
  } finally {
    await server.stop();
  }
  const scanned = checkClientFiles(dist, context.failures, context.notes);
  const prelude = preludePolyfillFailures(dist);
  context.failures.push(...prelude);
  context.rows.push({check: 'polyfill prelude', path: `${displayDirectory(dist)}/client`, status: prelude.length === 0 ? 'installs' : 'fail', detail: `${PRELUDE_POLYFILLS.join(', ')} where missing, before any module runs`});
  return {failures: context.failures, notes: context.notes, rows: context.rows, scanned, metrics};
}

type OptionName = 'fixtures' | 'browser' | 'profile' | 'shots' | 'previewOf';

export interface ParsedArguments {
  distDirectory: string;
  fixtures: string | null;
  browser: string | null;
  profile: string | null;
  shots: string | null;
  previewOf: string | null;
}

export function parseArguments(argv: readonly string[]): ParsedArguments | null {
  const options: Record<OptionName, string | null> = {fixtures: null, browser: null, profile: null, shots: null, previewOf: null};
  const positional: string[] = [];
  const names: Partial<Record<string, OptionName>> = {'--fixtures': 'fixtures', '--browser': 'browser', '--profile': 'profile', '--shots': 'shots', '--preview-of': 'previewOf'};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (names[flag] !== undefined) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) return null;
      options[names[flag]!] = value;
      index += 1;
    } else if (flag.startsWith('--')) return null;
    else positional.push(flag);
  }
  if (positional.length !== 1) return null;
  if (options.previewOf !== null && (options.fixtures !== null || options.browser !== null || options.profile !== null || options.shots !== null)) return null;
  return {distDirectory: positional[0], ...options};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseArguments(process.argv.slice(2));
  if (parsed === null) {
    console.error('usage: node scripts/check-web-export.mts <export-dir> [--fixtures <fixture-export-dir>] [--browser <chrome-binary>] [--profile <dir>] [--shots <dir>]\n       node scripts/check-web-export.mts <preview-export-dir> --preview-of <export-dir>');
    process.exit(2);
  }
  try {
    if (parsed.previewOf !== null) {
      const {failures, rows} = await checkPreviewExport(parsed.distDirectory, parsed.previewOf);
      console.table(rows);
      if (failures.length > 0) {
        for (const failure of failures) console.error(`FAIL ${failure}`);
        process.exitCode = 1;
      } else {
        console.log(`Preview export check passed: ${parsed.distDirectory} is ${parsed.previewOf} with every page ${PREVIEW_ROBOTS}.`);
      }
    } else {
      const {failures, notes, rows, scanned} = await checkWebExport(parsed.distDirectory, parsed);
      console.table(rows);
      console.log(`Scanned ${scanned} text files in ${parsed.distDirectory}/client for banned strings and server-only markers.`);
      console.log(`Pages were served from ${fixtureExportDirectory(parsed.distDirectory, parsed.fixtures)}, the fixture export of the same tree.`);
      if (parsed.browser !== null) console.log(`Browser checks blocked every request outside the export origin, including ${TELEMETRY_HOSTS.join(', ')}, and every host but 127.0.0.1 at the resolver.`);
      for (const note of notes) console.log(`note: ${note}`);
      if (failures.length > 0) {
        for (const failure of failures) console.error(`FAIL ${failure}`);
        process.exitCode = 1;
      } else {
        console.log(`Web export check passed (C3.8${parsed.browser === null ? '' : ' with browser checks'}).`);
      }
    }
  } catch (error) {
    console.error(`FAIL ${describeError(error)}`);
    process.exitCode = 1;
  }
}
