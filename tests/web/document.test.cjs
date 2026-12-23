const assert = require('node:assert/strict');
const vm = require('node:vm');
const {test} = require('node:test');
const {React, createKit, hosts, render, spy} = require('../../src/core/ui/testing/kit.cjs');
const {loadTs} = require('../helpers/loadTs.cjs');

process.env.YIFY_API_FIXTURES = '1';

const SHARED = 'app/(tabs)/(home,search,library,you)';
const {tokens} = loadTs('src/core/ui/theme/tokens.ts');
const {themeBootScript} = loadTs('src/core/ui/document/bootScript.ts');
const movie38698 = require('../../src/server/fixtures/v2/title.movie.38698.json').title;

function documentContext() {
  return {
    htmlAttributes: {'data-route': 'title'},
    headNodes: [React.createElement('title', {key: 'title'}, 'The Matrix Resurrections (2021)'), React.createElement('link', {key: 'canonical', rel: 'canonical', href: 'https://yify.expo.app/title/movie/38698-the-matrix-resurrections'})],
    bodyAttributes: {'data-body': ''},
    bodyNodes: [React.createElement('script', {key: 'boot', id: 'loader-data'})],
  };
}

function renderDocument() {
  const kit = createKit({web: true});
  const {WebDocument, DOCUMENT_LINKS, skipTargetCss} = kit.load('src/core/ui/document/WebDocument.tsx', {
    'expo-router/html': {
      useServerDocumentContext: documentContext,
      ScrollViewStyleReset: () => React.createElement('style', {id: 'expo-reset'}),
    },
  });
  const view = render(React.createElement(WebDocument, null, React.createElement('div', {id: 'root'})));
  return {view, DOCUMENT_LINKS, skipTargetCss};
}

test('WebDocument spreads the server document context so generateMetadata reaches the head', () => {
  const {view} = renderDocument();
  const [html] = hosts(view.root, 'html');
  assert.equal(html.props.lang, 'en');
  assert.equal(html.props['data-theme'], 'dark');
  assert.equal(html.props['data-accent'], 'default');
  assert.equal(html.props['data-route'], 'title');
  const [head] = hosts(view.root, 'head');
  assert.equal(hosts(head, 'title').length, 1);
  assert.equal(hosts(head, 'link').some((node) => node.props.rel === 'canonical'), true);
  const [body] = hosts(view.root, 'body');
  assert.equal(body.props['data-body'], '');
  assert.deepEqual(body.props.children.flat().map((child) => child.props.id), ['root', 'loader-data']);
});

test('WebDocument links the favicon, the apple-touch icon and the manifest, and preloads the two latin faces', () => {
  const {view, DOCUMENT_LINKS} = renderDocument();
  const links = hosts(view.root, 'link');
  const rel = (name) => links.filter((node) => node.props.rel === name).map((node) => node.props.href);
  assert.deepEqual(rel('icon'), ['/favicon.ico']);
  assert.deepEqual(rel('apple-touch-icon'), ['/icons/apple-touch-icon.png']);
  assert.deepEqual(rel('manifest'), ['/manifest.json']);
  assert.equal(DOCUMENT_LINKS.length, 3);
  const preloads = links.filter((node) => node.props.rel === 'preload');
  assert.deepEqual(preloads.map((node) => [node.props.as, node.props.type, node.props.crossOrigin]), preloads.map(() => ['font', 'font/woff2', 'anonymous']));
  assert.equal(preloads.length, 2);
  assert.ok(preloads.every((node) => /^\/fonts\/Archivo-\d00\.latin\.woff2$/.test(node.props.href)));
  const [meta] = hosts(view.root, 'meta').filter((node) => node.props.name === 'theme-color');
  assert.equal(meta.props.content, tokens.colors.dark.surface);
});

test('WebDocument carries the font faces, theme variables, navigation CSS, skip target style and boot script', () => {
  const {view, skipTargetCss} = renderDocument();
  const css = hosts(view.root, 'style').map((node) => node.props.dangerouslySetInnerHTML?.__html ?? '').join('\n');
  for (const part of ['@font-face', 'font-display:swap', '[data-theme="light"]', '[data-accent="accent1"]', '[data-nav="bar"]', '[data-nav="rail"]', '[data-nav="header"]', '[data-skip-link]', skipTargetCss()]) {
    assert.ok(css.includes(part), part);
  }
  assert.equal(skipTargetCss(), '#main:focus,#main:focus-visible{outline:none}');
  const scripts = hosts(view.root, 'script').filter((node) => node.props.dangerouslySetInnerHTML);
  assert.equal(scripts.length, 1);
  assert.ok(scripts[0].props.dangerouslySetInnerHTML.__html.includes('"prefsKey":"v2.prefs"'));
  assert.ok(scripts[0].props.dangerouslySetInnerHTML.__html.includes('"entitlementKey":"plus.entitlement.v1"'));
  const order = hosts(view.root, 'head')[0].props.children.flat(2).map((child) => child?.type ?? null).filter(Boolean);
  assert.ok(order.indexOf('script') < order.indexOf('style'));
});

function bootDocument({storage = {}, light = false, throwOnStorage = false, now = Date.parse('2026-12-15T00:00:00Z'), desktop} = {}) {
  const attributes = {'data-theme': 'dark', 'data-accent': 'default'};
  const meta = {content: tokens.colors.dark.surface, setAttribute: (name, value) => {
    meta[name] = value;
  }};
  const context = {
    document: {
      documentElement: {
        getAttribute: (name) => attributes[name] ?? null,
        setAttribute: (name, value) => {
          attributes[name] = value;
        },
      },
      querySelector: (selector) => (selector === 'meta[name="theme-color"]' ? meta : null),
    },
    localStorage: {
      getItem: (key) => {
        if (throwOnStorage) throw new Error('SecurityError');
        return Object.hasOwn(storage, key) ? storage[key] : null;
      },
    },
    window: {
      matchMedia: (query) => ({matches: light && query === '(prefers-color-scheme: light)'}),
      ...(desktop === undefined ? {} : {yifyDesktop: desktop}),
    },
    Date: {now: () => now, parse: Date.parse},
    JSON,
  };
  vm.runInNewContext(themeBootScript(), context);
  return {attributes, meta};
}

function runBoot(options) {
  const {attributes, meta} = bootDocument(options);
  return {theme: attributes['data-theme'], accent: attributes['data-accent'], themeColor: meta.content};
}

function prefs(values) {
  return JSON.stringify({v: 1, d: {values: {theme: 'dark', accent: 'default', ...values}, stamps: {}}});
}

function entitlement(fields) {
  return JSON.stringify({active: true, productId: 'plus_monthly', store: 'rc_billing', expiresAt: null, willRenew: true, billingIssue: false, managementUrl: null, status: 'plus', source: 'cache', appUserId: 'uid', checkedAt: 1, ...fields});
}

test('the boot script keeps the dark defaults with nothing stored, broken JSON or blocked storage', () => {
  const dark = {theme: 'dark', accent: 'default', themeColor: tokens.colors.dark.surface};
  assert.deepEqual(runBoot(), dark);
  assert.deepEqual(runBoot({storage: {'v2.prefs': '{not json'}}), dark);
  assert.deepEqual(runBoot({storage: {'v2.prefs': JSON.stringify({v: 1, d: {values: {theme: 'sepia'}}})}}), dark);
  assert.deepEqual(runBoot({throwOnStorage: true}), dark);
});

test('the boot script applies the stored theme before first paint and switches theme-color for light', () => {
  assert.deepEqual(runBoot({storage: {'v2.prefs': prefs({theme: 'light'})}}), {theme: 'light', accent: 'default', themeColor: tokens.colors.light.surface});
  assert.deepEqual(runBoot({storage: {'v2.prefs': prefs({theme: 'system'})}, light: true}), {theme: 'system', accent: 'default', themeColor: tokens.colors.light.surface});
  assert.deepEqual(runBoot({storage: {'v2.prefs': prefs({theme: 'system'})}, light: false}), {theme: 'system', accent: 'default', themeColor: tokens.colors.dark.surface});
});

test('the boot script marks the desktop app with its platform before first paint and leaves the web unmarked', () => {
  const desktop = (bridge, options = {}) => bootDocument({...options, desktop: bridge}).attributes['data-desktop'];
  assert.equal(desktop({isDesktop: true, platform: 'darwin', apiOrigin: 'https://yify.expo.app'}), 'darwin');
  assert.equal(desktop({isDesktop: true, platform: 'win32'}), 'win32');
  assert.equal(desktop({isDesktop: true, platform: 'darwin'}, {throwOnStorage: true}), 'darwin');
  assert.equal(desktop(undefined), undefined);
  assert.equal(desktop({isDesktop: 'yes', platform: 'darwin'}), undefined);
  assert.equal(desktop({isDesktop: true, platform: 7}), undefined);
  const marked = bootDocument({desktop: {isDesktop: true, platform: 'darwin'}, storage: {'v2.prefs': prefs({theme: 'light'})}});
  assert.equal(marked.attributes['data-theme'], 'light');
});

test('the boot script sets a Plus accent only for an active, unexpired entitlement', () => {
  const chosen = prefs({accent: 'accent2'});
  assert.equal(runBoot({storage: {'v2.prefs': chosen, 'plus.entitlement.v1': entitlement({})}}).accent, 'accent2');
  assert.equal(runBoot({storage: {'v2.prefs': chosen, 'plus.entitlement.v1': entitlement({expiresAt: '2027-01-15T00:00:00.000Z'})}}).accent, 'accent2');
  assert.equal(runBoot({storage: {'v2.prefs': chosen, 'plus.entitlement.v1': entitlement({expiresAt: '2026-12-01T00:00:00.000Z'})}}).accent, 'default');
  assert.equal(runBoot({storage: {'v2.prefs': chosen, 'plus.entitlement.v1': entitlement({active: false})}}).accent, 'default');
  assert.equal(runBoot({storage: {'v2.prefs': chosen, 'plus.entitlement.v1': entitlement({expiresAt: 'soon'})}}).accent, 'default');
  assert.equal(runBoot({storage: {'v2.prefs': chosen}}).accent, 'default');
  assert.equal(runBoot({storage: {'v2.prefs': prefs({accent: 'iris'}), 'plus.entitlement.v1': entitlement({})}}).accent, 'default');
});

function loadTwin(file, {hydrated, loaderData}) {
  const kit = createKit({web: true});
  const useLoaderData = spy(() => loaderData);
  const routeProps = [];
  const route = (name) => function RouteStub(props) {
    routeProps.push({name, props});
    return React.createElement(name, props);
  };
  const twin = kit.load(`${SHARED}/${file}`, {
    'expo-router': {...kit.mocks['expo-router'], useLoaderData},
    '../layout/useWindowClass': {useHydrated: () => hydrated},
    '@/core/ui/document/JsonLdScript': kit.load('src/core/ui/document/JsonLdScript.web.tsx'),
    '@/features/title/screens/MovieRoute': {MovieRoute: route('MovieRoute')},
    '@/features/title/screens/ShowRoute': {ShowRoute: route('ShowRoute')},
  });
  const view = render(React.createElement(twin.default));
  return {twin, view, useLoaderData, routeProps};
}

test('a movie document render hydrates the movie query from the loader and writes JSON-LD into the body', () => {
  const jsonLd = '{"@type":"Movie","name":"\\u003c/script>"}';
  const {view, useLoaderData, routeProps} = loadTwin('title/movie/[id].web.tsx', {hydrated: false, loaderData: {title: movie38698, jsonLd}});
  assert.equal(useLoaderData.calls.length > 0, true);
  assert.deepEqual(routeProps.at(-1), {name: 'MovieRoute', props: {initialData: movie38698}});
  const [script] = hosts(view.root, 'script');
  assert.equal(script.props.type, 'application/ld+json');
  assert.equal(script.props.dangerouslySetInnerHTML.__html, jsonLd);
});

test('loader data of null never reaches the movie screen as initialData', () => {
  const {view, routeProps} = loadTwin('title/movie/[id].web.tsx', {hydrated: false, loaderData: null});
  assert.deepEqual(routeProps.at(-1), {name: 'MovieRoute', props: {initialData: null}});
  assert.equal(hosts(view.root, 'script').length, 0);
});

test('the show twin renders the show screen with metadata only: no loader, no loader data and no JSON-LD', () => {
  for (const hydrated of [false, true]) {
    const {twin, view, useLoaderData, routeProps} = loadTwin('title/tv/[id]/index.web.tsx', {hydrated, loaderData: {title: movie38698, jsonLd: '{}'}});
    assert.equal(twin.loader, undefined);
    assert.equal(typeof twin.generateMetadata, 'function');
    assert.equal(useLoaderData.calls.length, 0);
    assert.deepEqual(routeProps.at(-1), {name: 'ShowRoute', props: {}});
    assert.equal(hosts(view.root, 'script').length, 0);
  }
});

test('in-app navigation renders the movie screen at once and never reads loader data', () => {
  const {view, useLoaderData, routeProps} = loadTwin('title/movie/[id].web.tsx', {hydrated: true, loaderData: {title: movie38698, jsonLd: '{}'}});
  assert.equal(useLoaderData.calls.length, 0);
  assert.equal(routeProps.at(-1).props.initialData, undefined);
  assert.equal(hosts(view.root, 'script').length, 0);
});

test('the twin loader and metadata delegate to src/server/seo through a dynamic import, and both pages are noindex', async () => {
  const {twin} = loadTwin('title/movie/[id].web.tsx', {hydrated: true, loaderData: null});
  const data = await twin.loader(new Request('https://yify.expo.app/_expo/loaders/title/movie/38698', {headers: {accept: 'application/json'}}), {id: '38698'});
  assert.ok(data instanceof Response);
  assert.equal(await data.json(), null);
  const document = await twin.loader(new Request('https://yify.expo.app/title/movie/38698-the-matrix-resurrections'), {id: '38698-the-matrix-resurrections'});
  assert.equal(document.title.key, 'movie:38698');
  const metadata = await twin.generateMetadata(new Request('https://yify.expo.app/title/movie/38698-the-matrix-resurrections'), {id: '38698-the-matrix-resurrections'});
  assert.equal(metadata.alternates.canonical, 'https://yify.expo.app/title/movie/38698-the-matrix-resurrections');
  assert.deepEqual(metadata.robots, {index: false, follow: false});
  const show = loadTwin('title/tv/[id]/index.web.tsx', {hydrated: true, loaderData: null}).twin;
  const showHead = await show.generateMetadata(new Request('https://yify.expo.app/title/tv/910001'), {id: '910001'});
  assert.equal(showHead.alternates.canonical, 'https://yify.expo.app/title/tv/910001');
  assert.deepEqual(showHead.robots, {index: false, follow: false});
});
