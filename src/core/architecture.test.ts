import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {dirname, join, posix, relative, sep} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as policy from '../../tests/policy/bannedStrings.mts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHARED = 'app/(tabs)/(home,search,library,you)';

const API_FILES = [
  'home', 'discover', 'search', 'title/[type]/[id]', 'title/[type]/[id]/releases', 'title/[type]/[id]/season/[season]', 'shows', 'regions',
  'providers', 'availability', 'find', 'find/[imdbId]', 'facts', 'geo', 'health', 'img/[size]/[file]', 'anime', 'anime/access',
].map((route) => `app/api/v2/${route}+api.ts`);

const STATIC_METADATA: Readonly<Record<string, string>> = {
  'app/(tabs)/(home)/index.tsx': 'home',
  'app/(tabs)/(search)/search.tsx': 'search',
  [`${SHARED}/shows.tsx`]: 'shows',
  'app/(tabs)/(library)/library/index.tsx': 'watchlist',
  'app/(tabs)/(library)/library/watched.tsx': 'watched',
  'app/(tabs)/(library)/library/lists.tsx': 'lists',
  'app/(tabs)/(library)/library/recent.tsx': 'recent',
  'app/(tabs)/(library)/list/[id].tsx': 'list',
  'app/(tabs)/(you)/you.tsx': 'you',
  'app/(tabs)/(you)/plus.tsx': 'plus',
  'app/(tabs)/(you)/settings/index.tsx': 'settings',
  'app/(tabs)/(you)/settings/appearance.tsx': 'appearance',
  'app/(tabs)/(you)/settings/browse.tsx': 'browse',
  'app/(tabs)/(you)/settings/notifications.tsx': 'notifications',
  'app/(tabs)/(you)/settings/streaming.tsx': 'streaming',
  'app/(tabs)/(you)/settings/privacy.tsx': 'privacy',
  'app/(tabs)/(you)/settings/account.tsx': 'account',
  'app/(tabs)/(you)/settings/about.tsx': 'about',
  'app/(tabs)/(home,search,library,you)/anime.tsx': 'anime',
};

const TEMPLATE_METADATA: Readonly<Record<string, string>> = {
  [`${SHARED}/title/movie/[id].tsx`]: 'movie',
  [`${SHARED}/title/tv/[id]/index.tsx`]: 'tv',
  [`${SHARED}/title/tv/[id]/season/[season].tsx`]: 'season',
  'app/movie/[id].tsx': 'legacy',
  'app/movies.tsx': 'legacy',
  'app/show/[imdbId].tsx': 'legacy',
};

const APP_FILES = [
  'app/_layout.tsx',
  'app/+html.tsx',
  'app/+not-found.tsx',
  'app/+middleware.ts',
  'app/(tabs)/_layout.tsx',
  'app/(tabs)/(library)/library/_layout.tsx',
  ...Object.keys(STATIC_METADATA),
  `${SHARED}/_layout.tsx`,
  `${SHARED}/title/movie/[id].tsx`,
  `${SHARED}/title/tv/[id]/index.tsx`,
  `${SHARED}/title/tv/[id]/season/[season].tsx`,
  'app/movies.tsx',
  'app/movie/[id].tsx',
  'app/show/[imdbId].tsx',
  'app/sitemap.xml+api.ts',
  'app/sitemaps/[name]+api.ts',
  ...API_FILES,
  'app/api/catalog/[operation]+api.ts',
  'app/api/subscriber-catalog/[operation]+api.ts',
  'app/api/native-subscriber-catalog/[operation]+api.ts',
  'app/api/availability-alerts/status+api.ts',
  'app/__/auth/[...path]+api.ts',
  'app/__/firebase/[...path]+api.ts',
];

const ALLOWED_TWIN_PREFIXES = ['src/core/platform/', 'src/core/ui/'];
const ALLOWED_TWIN_FILES = ['src/core/api/baseUrl.web.ts', 'src/core/query/lifecycle.web.ts', 'src/core/storage/kv.web.ts'];
const FEATURE_PLATFORM = /^src\/features\/[^/]+\/platform\//;
const SOURCE_FILE = /\.(?:ts|tsx|cts|mts|js|cjs|mjs)$/;
const TEXT_FILE = /\.(?:ts|tsx|cts|mts|js|cjs|mjs|json|css|html|md|txt|svg|xml)$/;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$|\/testing\//;
const BANNED_STRING_EXEMPT = ['src/server/sources/', 'src/server/catalog/', 'src/server/v2catalog/', 'src/server/fixtures/'];
const V1_ENV_NAMES = ['YIFY_CATALOG_EZTV_BASE_URL'];
const MAX_ROUTE_LINES = 30;
const SERVER_ENTRY = /^app\/(?:.*\+api\.ts|\+middleware\.ts)$/;
const SERVER_ENTRY_TARGETS = ['src/server/', 'src/core/domain/', 'src/core/config/'];
const CLOCK_CAPTURE = /\bDate\.now\b(?!\s*\()/;
const MODULE_CLOCK_READ = /^(?:export\s+)?(?:const|let|var)\s(?!.*=>).*(?:\bDate\.now\s*\(|(?<![.\w])Date\s*\(\s*\))/;

const SDK_RULES: readonly {packages: RegExp; allowed: readonly string[]}[] = [
  {packages: /^react-native-google-mobile-ads$/, allowed: ['src/features/monetization/platform/']},
  {packages: /^@revenuecat\/purchases-js$/, allowed: ['src/features/monetization/platform/']},
  {packages: /^(?:react-native-youtube-iframe|react-native-webview)$/, allowed: ['src/features/player/platform/']},
  {packages: /^@sentry\/(?:react-native|browser)$/, allowed: ['src/core/platform/telemetry/']},
  {packages: /^(?:@react-native-firebase\/.+|firebase)$/, allowed: ['src/core/platform/auth/', 'src/core/platform/firebase/', 'src/core/platform/telemetry/']},
  {packages: /^@react-native-google-signin\/google-signin$/, allowed: ['src/core/platform/auth/']},
  {packages: /^expo-sqlite$/, allowed: ['src/core/storage/']},
  {packages: /^expo-updates$/, allowed: ['src/core/platform/updates/', 'src/core/platform/telemetry/']},
  {packages: /^(?:expo-network|expo-localization|expo-web-browser|expo-linking|expo-haptics)$/, allowed: ['src/core/platform/']},
  {packages: /^@tanstack\/react-query$/, allowed: ['src/core/query/', 'src/core/api/', 'src/features/']},
  {packages: /^jose$/, allowed: ['src/server/catalog/subscribers/']},
  {packages: /^@xmldom\/xmldom$/, allowed: ['src/server/sources/nyaa/']},
  {packages: /^(?:expo-notifications|expo-task-manager|expo-background-task)$/, allowed: ['src/features/alerts/platform/']},
  {packages: /^electron$/, allowed: ['desktop/']},
];

const PACKAGE_FIXTURES: readonly {path: string; source: string; allowed: boolean}[] = [
  {path: 'src/server/catalog/subscribers/firebase.ts', source: "import {createLocalJWKSet, jwtVerify} from 'jose'", allowed: true},
  {path: 'src/server/catalog/subscribers/firebase.ts', source: "import type {JSONWebKeySet} from 'jose'", allowed: true},
  {path: 'src/server/catalog/subscribers/keys/header.ts', source: "export {decodeProtectedHeader} from 'jose'", allowed: true},
  {path: 'src/server/sources/nyaa/nyaa.ts', source: "import {DOMParser} from '@xmldom/xmldom'", allowed: true},
  {path: 'src/server/sources/nyaa/nyaa.ts', source: "import type {Document, Element, Node} from '@xmldom/xmldom'", allowed: true},
  {path: 'src/server/http/respond.ts', source: "import type {RequestHandler} from 'expo-router/server'", allowed: true},
  {path: 'src/server/tmdb/client.ts', source: "import {jwtVerify} from 'jose'", allowed: false},
  {path: 'src/server/tmdb/client.ts', source: "import type {JSONWebKeySet} from 'jose'", allowed: false},
  {path: 'src/server/tmdb/client.ts', source: "import {DOMParser} from '@xmldom/xmldom'", allowed: false},
  {path: 'src/server/catalog/handler.ts', source: "import {jwtVerify} from 'jose'", allowed: false},
  {path: 'src/server/catalog/subscribers.ts', source: "import {jwtVerify} from 'jose'", allowed: false},
  {path: 'src/server/sources/nyaa/nyaa.ts', source: "import {jwtVerify} from 'jose'", allowed: false},
  {path: 'src/server/catalog/subscribers/firebase.ts', source: "import {DOMParser} from '@xmldom/xmldom'", allowed: false},
  {path: 'src/server/sources/http/jsonRequest.ts', source: "import {DOMParser} from '@xmldom/xmldom'", allowed: false},
  {path: 'src/server/catalog/subscribers/firebase.ts', source: "import {initializeApp} from 'firebase/app'", allowed: false},
  {path: 'src/server/sources/nyaa/nyaa.ts', source: "import {StatusError} from 'expo-router/server'", allowed: false},
  {path: 'src/core/platform/auth/session.web.ts', source: "import {decodeJwt} from 'jose'", allowed: false},
  {path: 'src/features/account/platform/token.ts', source: "const {decodeJwt} = await import('jose')", allowed: false},
  {path: 'app/(tabs)/(you)/you.tsx', source: "import type {JWTPayload} from 'jose'", allowed: false},
  {path: 'src/core/api/client.ts', source: "import {DOMParser} from '@xmldom/xmldom'", allowed: false},
  {path: 'src/features/search/screens/SearchScreen.tsx', source: "const {DOMParser} = await import('@xmldom/xmldom')", allowed: false},
  {path: 'src/core/domain/title.ts', source: "import {DOMParser} from '@xmldom/xmldom'", allowed: false},
  {path: 'src/features/alerts/platform/notifications.ts', source: "import * as Notifications from 'expo-notifications'", allowed: true},
  {path: 'src/features/alerts/platform/notifications.ts', source: "import type {NotificationTriggerInput} from 'expo-notifications'", allowed: true},
  {path: 'src/features/alerts/platform/backgroundTask.ts', source: "import * as TaskManager from 'expo-task-manager'", allowed: true},
  {path: 'src/features/alerts/platform/backgroundTask.ts', source: "const BackgroundTask = await import('expo-background-task')", allowed: true},
  {path: 'desktop/main.js', source: "const {app, BrowserWindow, ipcMain} = require('electron')", allowed: true},
  {path: 'desktop/preload.js', source: "const {contextBridge, ipcRenderer} = require('electron')", allowed: true},
  {path: 'desktop/notifier.js', source: "const {Notification} = require('electron/main')", allowed: true},
  {path: 'src/features/alerts/screens/AlertsScreen.tsx', source: "import * as Notifications from 'expo-notifications'", allowed: false},
  {path: 'src/features/alerts/hooks/useAlertPermission.ts', source: "import type {NotificationPermissionsStatus} from 'expo-notifications'", allowed: false},
  {path: 'src/features/alerts/stores/alerts.ts', source: "import * as TaskManager from 'expo-task-manager'", allowed: false},
  {path: 'src/features/alerts/platform.ts', source: "import * as Notifications from 'expo-notifications'", allowed: false},
  {path: 'src/features/settings/platform/alerts.ts', source: "const Notifications = await import('expo-notifications')", allowed: false},
  {path: 'src/core/platform/notifications.ts', source: "import * as Notifications from 'expo-notifications'", allowed: false},
  {path: 'src/features/shell/start.ts', source: "import * as BackgroundTask from 'expo-background-task'", allowed: false},
  {path: 'app/_layout.tsx', source: "import 'expo-task-manager'", allowed: false},
  {path: 'src/server/alerts/worker.ts', source: "import * as Notifications from 'expo-notifications'", allowed: false},
  {path: 'desktop/main.js', source: "const Notifications = require('expo-notifications')", allowed: false},
  {path: 'src/core/platform/desktop.ts', source: "import {ipcRenderer} from 'electron'", allowed: false},
  {path: 'src/features/alerts/platform/desktop.web.ts', source: "import {ipcRenderer} from 'electron'", allowed: false},
  {path: 'app/_layout.tsx', source: "const {app} = await import('electron')", allowed: false},
  {path: 'src/server/http/respond.ts', source: "import type {App} from 'electron'", allowed: false},
  {path: 'src/desktop/main.js', source: "const {app} = require('electron')", allowed: false},
];

interface ImportRef {
  specifier: string;
  kind: 'static' | 'type' | 'dynamic' | 'require';
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}

function walk(directory: string): string[] {
  const absolute = join(ROOT, directory);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute, {withFileTypes: true}).flatMap((entry) => {
    if (entry.name.startsWith('.')) return [];
    const path = posix.join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

function importsOf(text: string): ImportRef[] {
  const refs: ImportRef[] = [];
  for (const match of text.matchAll(/\b(import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g)) {
    if (match[1] === 'export' && !/\sfrom\s/.test(match[0])) continue;
    refs.push({specifier: match[3], kind: match[2] ? 'type' : 'static'});
  }
  for (const match of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) refs.push({specifier: match[1], kind: 'dynamic'});
  for (const match of text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) refs.push({specifier: match[1], kind: 'require'});
  return refs;
}

function isLocal(specifier: string): boolean {
  return specifier.startsWith('.') || specifier.startsWith('@/') || specifier.startsWith('@assets/');
}

function packageName(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function resolveLocal(file: string, specifier: string): string | null {
  if (specifier.startsWith('@/')) return `src/${specifier.slice(2)}`;
  if (specifier.startsWith('.')) return toPosix(relative(ROOT, join(ROOT, dirname(file), specifier)));
  return null;
}

function packageViolations(path: string, text: string): string[] {
  const violations: string[] = [];
  for (const ref of importsOf(text)) {
    if (isLocal(ref.specifier)) continue;
    if (path.startsWith('src/core/domain/') || path.startsWith('src/core/config/')) {
      violations.push(`${path}: imports the package ${ref.specifier}`);
      continue;
    }
    const rule = SDK_RULES.find((candidate) => candidate.packages.test(packageName(ref.specifier)));
    if (path.startsWith('src/server/')) {
      const serverFolders = rule?.allowed.filter((prefix) => prefix.startsWith('src/server/')) ?? [];
      if (serverFolders.some((prefix) => path.startsWith(prefix))) continue;
      if (ref.kind === 'type' && ref.specifier === 'expo-router/server') continue;
      const allowance = serverFolders.length > 0 ? `${ref.specifier} only in ${serverFolders.join(', ')}` : 'no other package';
      violations.push(`${path}: server code may import only types from expo-router/server and ${allowance}, not ${ref.kind} ${ref.specifier}`);
      continue;
    }
    if (rule !== undefined && !rule.allowed.some((prefix) => path.startsWith(prefix))) {
      violations.push(`${path}: ${ref.specifier} is allowed only in ${rule.allowed.join(', ')}`);
    }
  }
  return violations;
}

function closingIndex(text: string, open: number, opener: string, closer: string): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === opener) depth += 1;
    else if (text[index] === closer) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function exportedFunction(text: string, name: string): {async: boolean; body: string} | 'declaration' | null {
  const declared = new RegExp(`export\\s+(async\\s+)?function\\s+${name}\\s*\\(`).exec(text);
  if (declared === null) {
    const other = new RegExp(`export\\s+(?:const|let|var)\\s+${name}\\b|export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`).test(text);
    return other ? 'declaration' : null;
  }
  const paramsOpen = declared.index + declared[0].length - 1;
  const paramsClose = closingIndex(text, paramsOpen, '(', ')');
  const bodyOpen = text.indexOf('{', paramsClose);
  const bodyClose = closingIndex(text, bodyOpen, '{', '}');
  return {async: declared[1] !== undefined, body: text.slice(bodyOpen + 1, bodyClose).replace(/\s+/g, ' ').trim()};
}

const sourceFiles = [...walk('src'), ...walk('app')].filter((path) => SOURCE_FILE.test(path));
const runtimeFiles = sourceFiles.filter((path) => !TEST_FILE.test(path));
const desktopFiles = walk('desktop').filter((path) => SOURCE_FILE.test(path) && !TEST_FILE.test(path));
const appFiles = walk('app');

test('1. src/app does not exist, so the router root stays app/', () => {
  assert.equal(existsSync(join(ROOT, 'src/app')), false, 'src/app/ must never exist');
});

test('2. app/ holds exactly the A7.1 route files', () => {
  const expected = new Set(APP_FILES);
  const actual = new Set(appFiles);
  const violations = [
    ...APP_FILES.filter((path) => !actual.has(path)).map((path) => `missing: ${path}`),
    ...appFiles.filter((path) => !expected.has(path)).map((path) => `unlisted: ${path}`),
  ];
  assert.deepEqual(violations, []);
  assert.equal(APP_FILES.length, expected.size, 'the A7.1 list has duplicates');
});

test('3. route files are adapters of at most 30 lines and the document renders WebDocument', () => {
  const violations: string[] = [];
  for (const path of appFiles) {
    const lines = read(path).replace(/\n$/, '').split('\n').length;
    if (lines > MAX_ROUTE_LINES) violations.push(`${path}: ${lines} lines`);
  }
  const html = read('app/+html.tsx');
  if (!/from\s+'@\/core\/ui\/document\/WebDocument'/.test(html) || !/<WebDocument[\s>]/.test(html)) {
    violations.push('app/+html.tsx: must render WebDocument from src/core/ui/document/WebDocument.tsx');
  }
  assert.deepEqual(violations, []);
});

test('4. no barrel index files under src/', () => {
  assert.deepEqual(walk('src').filter((path) => /\/index\.tsx?$/.test(path)), []);
});

test('5. platform twins live only in the allowed folders and the named adapters, and app/ has none', () => {
  const twins = [...walk('src'), ...appFiles].filter((path) => /\.web\.tsx?$/.test(path));
  const violations = twins.filter((path) => !ALLOWED_TWIN_FILES.includes(path)
    && !ALLOWED_TWIN_PREFIXES.some((prefix) => path.startsWith(prefix))
    && !FEATURE_PLATFORM.test(path));
  assert.deepEqual(violations, []);
});

test('6. no route renders per request: no loader, no dynamic import, and generateMetadata only as the export-time static or template call', () => {
  const violations: string[] = [];
  const exporting = new Set<string>();
  const metadataRoutes: Readonly<Record<string, {call: string; page: string}>> = {
    ...Object.fromEntries(Object.entries(STATIC_METADATA).map(([path, page]) => [path, {call: 'staticMetadata', page}])),
    ...Object.fromEntries(Object.entries(TEMPLATE_METADATA).map(([path, page]) => [path, {call: 'templateMetadata', page}])),
  };
  for (const path of appFiles.filter((file) => /\.tsx?$/.test(file))) {
    const text = read(path);
    if (path.endsWith('.tsx') && /from\s+['"]@\/server\//.test(text)) violations.push(`${path}: static import of @/server`);
    for (const match of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) violations.push(`${path}: dynamic import ${match[1]}`);
    if (!path.endsWith('.tsx')) continue;
    for (const name of ['loader', 'generateMetadata', 'generateStaticParams']) {
      const found = exportedFunction(text, name);
      if (found === null) continue;
      if (name !== 'generateMetadata') {
        violations.push(`${path}: exports ${name}; pages are prerendered once at export time`);
        continue;
      }
      if (found === 'declaration') {
        violations.push(`${path}: generateMetadata must be an exported function declaration, not a re-export or variable`);
        continue;
      }
      exporting.add(path);
      const expected = metadataRoutes[path];
      if (expected === undefined) {
        violations.push(`${path}: generateMetadata is exported only by the C3.2 static routes and the title, season and legacy templates`);
        continue;
      }
      if (found.async) violations.push(`${path}: generateMetadata must be synchronous`);
      if (!/^export\s+function\s+generateMetadata\s*\(\s*\)/m.test(text)) violations.push(`${path}: generateMetadata must take no request; the export renders it once without one`);
      if (found.body !== `return ${expected.call}('${expected.page}');`) violations.push(`${path}: generateMetadata must return ${expected.call}('${expected.page}') only`);
      if (!new RegExp(`import\\s*\\{[^}]*\\b${expected.call}\\b[^}]*\\}\\s*from\\s*'@\\/core\\/config\\/seo'`).test(text)) {
        violations.push(`${path}: ${expected.call} must come from @/core/config/seo`);
      }
    }
  }
  for (const path of Object.keys(metadataRoutes)) {
    if (!exporting.has(path)) violations.push(`${path}: must export generateMetadata`);
  }
  assert.deepEqual(violations, []);
});

test('7. third-party SDKs stay in their adapter folders', async (t) => {
  await t.test('the source tree', () => {
    assert.deepEqual([...runtimeFiles, ...desktopFiles].flatMap((path) => packageViolations(path, read(path))), []);
  });
  for (const {path, source, allowed} of PACKAGE_FIXTURES) {
    await t.test(`${allowed ? 'allows' : 'rejects'} ${source} in ${path}`, () => {
      const violations = packageViolations(path, source);
      if (allowed) {
        assert.deepEqual(violations, []);
        return;
      }
      assert.equal(violations.length, 1);
      assert.ok(violations[0].startsWith(`${path}: `), violations[0]);
    });
  }
});

test('8. no banned strings in src/, app/ or desktop/, and the TMDB API host only in server code', () => {
  const violations: string[] = [];
  const files = [...walk('src'), ...appFiles, ...walk('desktop')].filter((path) => TEXT_FILE.test(path) && !TEST_FILE.test(path));
  for (const path of files) {
    const text = read(path);
    if (!BANNED_STRING_EXEMPT.some((prefix) => path.startsWith(prefix))) {
      const scanned = path === 'src/server/env.ts' ? V1_ENV_NAMES.reduce((rest, name) => rest.replaceAll(name, ''), text) : text;
      for (const pattern of policy.bannedMatches(scanned)) violations.push(`${path}: matches ${pattern}`);
    }
    if (!path.startsWith('src/server/') && text.includes('api.themoviedb.org')) violations.push(`${path}: names the TMDB API host`);
  }
  assert.deepEqual(violations, []);
});

test('9. feature public files export something and import only public files of other features', () => {
  const violations: string[] = [];
  for (const path of runtimeFiles.filter((file) => /^src\/features\/[^/]+\/public\/[^/]+$/.test(file))) {
    const own = path.split('/')[2];
    const text = read(path);
    if (!/^\s*export\s/m.test(text)) violations.push(`${path}: exports nothing`);
    for (const ref of importsOf(text)) {
      const target = resolveLocal(path, ref.specifier);
      const feature = target === null ? null : /^src\/features\/([^/]+)\/(.*)$/.exec(target);
      if (feature !== null && feature[1] !== own && !feature[2].startsWith('public/')) {
        violations.push(`${path}: imports ${ref.specifier}, a non-public file of features/${feature[1]}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('10. API routes and the middleware import only server, domain and config code', () => {
  const violations: string[] = [];
  for (const path of appFiles.filter((file) => SERVER_ENTRY.test(file))) {
    for (const ref of importsOf(read(path))) {
      const target = resolveLocal(path, ref.specifier);
      if (target !== null && SERVER_ENTRY_TARGETS.some((prefix) => target.startsWith(prefix))) continue;
      if (ref.kind === 'type' && ref.specifier === 'expo-router/server') continue;
      violations.push(`${path}: ${ref.kind} import of ${ref.specifier}; API routes and the middleware may import only src/server, src/core/domain, src/core/config and types from expo-router/server`);
    }
  }
  assert.deepEqual(violations, []);
});

test('11. src/ and app/ read the wall clock when they use it, never through a Date.now captured earlier or at module load', () => {
  const violations: string[] = [];
  for (const path of runtimeFiles) {
    read(path).split('\n').forEach((line, index) => {
      if (CLOCK_CAPTURE.test(line)) violations.push(`${path}:${index + 1}: passes Date.now uncalled, so a clock a test installs later never reaches it; pass () => Date.now() or the module's clock`);
      if (MODULE_CLOCK_READ.test(line)) violations.push(`${path}:${index + 1}: reads the clock when the module loads`);
    });
  }
  assert.deepEqual(violations, []);
});
