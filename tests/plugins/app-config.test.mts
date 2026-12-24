import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {test} from 'node:test';
import type {ExpoConfig} from 'expo/config';
import pkg from '../../package.json' with {type: 'json'};
import appJson from '../../app.json' with {type: 'json'};
import brand from '../../config/brand.json' with {type: 'json'};
import legacyRedirects from '../../config/legacy-redirects.json' with {type: 'json'};
import sentry from '../../sentry.options.json' with {type: 'json'};
import {ENFORCED_CSP, HTML_CACHE, NOINDEX, pageHeaders} from '../../config/webHeaders.cjs';
import {loadTs} from '../helpers/loadTs.mts';
import type {Environment} from '../setup/clockShift.mts';

type PluginEntry = string | unknown[];

interface PluginOptions {
    'expo-font': {fonts: string[]};
    'expo-notifications': {icon: string; color?: string};
    'expo-router': {headers: Record<string, string>; redirects: unknown; pageHeaders: unknown; headOrigin: string; apiRoutes: boolean; sitemap: boolean};
    'expo-splash-screen': {image: string; backgroundColor: string; dark: {image: string; backgroundColor: string}};
}

const require = createRequire(import.meta.url);

const root = path.resolve(import.meta.dirname, '../..');
const raster = import('../../scripts/brand/raster.mts');

const ENV_KEYS = ['EXPO_UPDATE_CHANNEL'];
const REMOVED_PLUGINS = [
    '@react-native-firebase/crashlytics', './plugins/withCrashlyticsNdk', 'expo-location',
];

function loadConfig(env: Environment = {}): ExpoConfig {
    const saved = Object.fromEntries(ENV_KEYS.map((key): [string, string | undefined] => [key, process.env[key]]));
    const apply = (values: Environment) => {
        for (const key of ENV_KEYS) {
            if (values[key] === undefined) delete process.env[key];
            else process.env[key] = values[key];
        }
    };
    const file = require.resolve('../../app.config.js');
    apply(env);
    delete require.cache[file];
    try {
        return require(file).expo;
    } finally {
        delete require.cache[file];
        apply(saved);
    }
}

function pluginName(plugin: PluginEntry): unknown {
    return Array.isArray(plugin) ? plugin[0] : plugin;
}

function pluginOptions<Name extends keyof PluginOptions>(config: {plugins?: PluginEntry[]}, name: Name): PluginOptions[Name] {
    const matches = config.plugins!.filter((plugin) => pluginName(plugin) === name);
    assert.equal(matches.length, 1, `${name} is registered once`);
    return (Array.isArray(matches[0]) ? matches[0][1] ?? {} : {}) as PluginOptions[Name];
}

function directive(policy: string, name: string): string {
    return policy.split('; ').find((part) => part.startsWith(`${name} `)) ?? '';
}

test('an unset update channel defaults to Production and an explicit one is used', () => {
    assert.equal(loadConfig().updates!.requestHeaders!['expo-channel-name'], 'Production');
    assert.equal(loadConfig({EXPO_UPDATE_CHANNEL: 'Staging'}).updates!.requestHeaders!['expo-channel-name'], 'Staging');
});

test('the runtime is the package version and Android uses the package version code', () => {
    const config = loadConfig();
    assert.equal(config.version, pkg.version);
    assert.equal(config.runtimeVersion, pkg.version);
    assert.equal(config.android!.versionCode, pkg.versionCode);
    assert.equal(config.ios!.buildNumber, String(pkg.versionCode));
    assert.equal(pkg.version, '2.0.2');
    assert.equal(pkg.versionCode, 120);
    assert.equal(loadTs<typeof import('@/core/config/app')>('src/core/config/app.ts').APP_VERSION, pkg.version);
});

test('brand values come from config/brand.json', () => {
    const config = loadConfig();
    assert.equal(config.name, brand.appName);
    assert.equal(config.primaryColor, brand.colors.dark.surface);
    const splash = pluginOptions(config, 'expo-splash-screen');
    assert.equal(splash.backgroundColor, brand.colors.light.surface);
    assert.equal(splash.dark.backgroundColor, brand.colors.dark.surface);
    assert.notEqual(splash.dark.image, splash.image);
    assert.equal(config.android!.adaptiveIcon!.backgroundColor, brand.androidIconBackground);
    assert.equal(Object.hasOwn(config.android!.adaptiveIcon!, 'backgroundImage'), false);
    const fonts = pluginOptions(config, 'expo-font').fonts;
    assert.deepEqual(fonts.slice(0, 3), [brand.fonts.display.file, brand.fonts.body.file, brand.fonts.bodyStrong.file]);
    assert.equal(pluginOptions(config, 'expo-notifications').color, brand.androidIconBackground);
    assert.equal(Object.hasOwn(pluginOptions(appJson.expo, 'expo-notifications'), 'color'), false);
});

test('every asset path in the resolved config exists on disk', () => {
    const config = loadConfig();
    const splash = pluginOptions(config, 'expo-splash-screen');
    const paths = [
        config.icon,
        config.ios!.googleServicesFile,
        config.android!.googleServicesFile,
        config.android!.adaptiveIcon!.foregroundImage,
        config.android!.adaptiveIcon!.monochromeImage,
        config.web!.favicon,
        splash.image,
        splash.dark.image,
        pluginOptions(config, 'expo-notifications').icon,
        ...pluginOptions(config, 'expo-font').fonts,
    ];
    for (const file of paths) {
        assert.equal(typeof file, 'string');
        assert.ok(fs.statSync(path.resolve(root, file!)).isFile(), `${file} exists`);
    }
});

test('the notification icon is a white silhouette inside a transparent 2 dp margin', async () => {
    const {decodePng} = await raster;
    const {width, height, pixels} = decodePng(fs.readFileSync(path.resolve(root, pluginOptions(loadConfig(), 'expo-notifications').icon)));
    assert.deepEqual([width, height], [96, 96]);
    let covered = 0;
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const index = (y * width + x) * 4;
            if (pixels[index + 3] === 0) continue;
            covered += 1;
            assert.deepEqual([...pixels.subarray(index, index + 3)], [255, 255, 255], `pixel ${x},${y} is white`);
            assert.ok(x >= 8 && x < 88 && y >= 8 && y < 88, `pixel ${x},${y} stays inside the margin`);
        }
    }
    assert.ok(covered > width * height * 0.2, `${covered} covered pixels`);
});

test('web headers carry the enforced CSP and a report-only policy that allows the web checkout', () => {
    const reportUri = 'https://o4512058491338752.ingest.us.sentry.io/api/4512058497695744/security/?sentry_key=ab0c10fbe49dc5a4e4f0c9ab3c7a0386';
    assert.match(sentry.dsn, /^https:\/\/ab0c10fbe49dc5a4e4f0c9ab3c7a0386@o4512058491338752\.ingest\.us\.sentry\.io\/4512058497695744$/);
    const headers = pluginOptions(loadConfig(), 'expo-router').headers;
    const policy = headers['Content-Security-Policy-Report-Only'];
    assert.equal(headers['Content-Security-Policy'], ENFORCED_CSP);
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.equal(headers['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()');
    assert.ok(directive(policy, 'frame-src').split(' ').includes("'self'"));
    assert.ok(directive(policy, 'script-src').split(' ').includes('https://js.stripe.com'));
    assert.ok(directive(policy, 'connect-src').split(' ').includes('https://api.stripe.com'));
    assert.ok(directive(policy, 'connect-src').split(' ').includes('https://api.revenuecat.com'));
    assert.ok(directive(policy, 'frame-src').split(' ').includes('https://js.stripe.com'));
    assert.ok(directive(policy, 'frame-src').split(' ').includes('https://yify-2da67.firebaseapp.com'));
    assert.equal(directive(policy, 'report-uri'), `report-uri ${reportUri}`);
});

test('the router serves the legacy redirects and the page headers from config/', () => {
    const router = pluginOptions(loadConfig(), 'expo-router');
    assert.deepEqual(router.redirects, legacyRedirects);
    assert.deepEqual(router.pageHeaders, pageHeaders);
    assert.equal(router.headOrigin, 'https://yify.expo.app');
});

test('the web export prerenders every page, and only the API routes and the middleware run per request', () => {
    const config = loadConfig();
    const router = pluginOptions(config, 'expo-router');
    assert.equal(config.web!.output, 'static');
    assert.equal(router.apiRoutes, true);
    assert.equal(router.sitemap, false);
});

test('every prerendered page gets one deliberate Cache-Control first, and the robots rules after it only add X-Robots-Tag', () => {
    const [everyPage, ...robots] = pageHeaders;
    assert.deepEqual(everyPage, {source: '/[...path]', headers: {'Cache-Control': HTML_CACHE}});
    assert.equal(HTML_CACHE, 'public, max-age=0, s-maxage=600, stale-while-revalidate=600');
    assert.deepEqual(robots.map((rule) => rule.source), ['/title/movie/[id]', '/title/tv/[id]', '/title/tv/[id]/season/[season]', '/shows', '/anime']);
    for (const rule of robots) assert.deepEqual(rule.headers, {'X-Robots-Tag': NOINDEX}, rule.source);
    assert.equal(NOINDEX, 'noindex');
});

test('no plugin entry names a removed package', () => {
    const names = loadConfig().plugins!.map(pluginName);
    for (const removed of REMOVED_PLUGINS) assert.equal(names.includes(removed), false, removed);
});
