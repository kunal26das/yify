const assert = require('node:assert/strict');
const {mkdtempSync, mkdirSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {test} = require('node:test');

const checker = import('../../scripts/check-web-export.mjs');

const TITLE_HTML = [
  '<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/>',
  '<title>The Matrix (1999) — trailer, cast &amp; where to watch | Yify</title>',
  '<meta name="description" content="Set in the 22nd century &#x27;quoted&#x27;"/>',
  '<meta property="og:image" content="https://image.tmdb.org/t/p/w1280/a.jpg"/>',
  '<meta name="robots" content="noindex, nofollow"/>',
  '<link rel="canonical" href="https://yify.expo.app/title/movie/603-the-matrix"/>',
  '<link rel="preload stylesheet" href="/a.css"/>',
  '</head><body><div id="root"><main id="main">The Matrix</main></div>',
  '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Movie","name":"The \\u003cMatrix"}</script>',
  '<meta name="robots" content="index"/>',
  '<script id="_R_">globalThis.__EXPO_ROUTER_LOADER_DATA__ = JSON.parse("{\\"/title/tv/1399-game-of-thrones/index\\":{\\"title\\":null}}");</script>',
  '</body></html>',
].join('');

test('route patterns drop group segments, index routes and queries', async () => {
  const {routePattern} = await checker;
  assert.equal(routePattern('/(tabs)/(home)/index'), '/');
  assert.equal(routePattern('/(tabs)/(home)/title/tv/[id]/index'), '/title/tv/[id]');
  assert.equal(routePattern('/(tabs)/(search)/search'), '/search');
  assert.equal(routePattern('/(tabs)/(library)/library/watched?tab=insights'), '/library/watched');
  assert.equal(routePattern('/api/v2/title/[type]/[id]/season/[season]'), '/api/v2/title/[type]/[id]/season/[season]');
  assert.equal(routePattern('/sitemap.xml'), '/sitemap.xml');
});

test('the route manifest check names every missing HTML and API route', async () => {
  const {MANIFEST_API_ROUTES, MANIFEST_HTML_ROUTES, missingRoutes} = await checker;
  const complete = {
    htmlRoutes: [
      {page: '/(tabs)/(home)/index'},
      {page: '/(tabs)/(search)/search'},
      {page: '/(tabs)/(you)/plus'},
      {page: '/(tabs)/(home)/title/movie/[id]'},
      {page: '/(tabs)/(library)/title/tv/[id]/index'},
      {page: '/(tabs)/(you)/person/[id]'},
    ],
    apiRoutes: MANIFEST_API_ROUTES.map((page) => ({page})),
  };
  assert.deepEqual(missingRoutes(complete), {html: [], api: []});
  assert.equal(MANIFEST_HTML_ROUTES.length, 6);
  assert.equal(MANIFEST_API_ROUTES.filter((route) => route.startsWith('/api/v2/')).length, 16);
  const partial = {htmlRoutes: complete.htmlRoutes.slice(1), apiRoutes: complete.apiRoutes.filter((route) => route.page !== '/sitemap.xml')};
  assert.deepEqual(missingRoutes(partial), {html: ['/'], api: ['/sitemap.xml']});
  assert.deepEqual(missingRoutes({}).html, MANIFEST_HTML_ROUTES);
});

test('page cache headers come from the manifest entry that matches the request path', async () => {
  const {pageCacheControl} = await checker;
  const manifest = {
    pageHeaders: [
      {namedRegex: '^/_expo/loaders/.+$', headers: {'Cache-Control': 'no-store'}},
      {namedRegex: '^/title/movie/(?<id>[^/]+?)(?:/)?$', headers: {'Cache-Control': 'public, s-maxage=600'}},
    ],
  };
  assert.equal(pageCacheControl(manifest, '/title/movie/603-the-matrix'), 'public, s-maxage=600');
  assert.equal(pageCacheControl(manifest, '/_expo/loaders/title/movie/603'), 'no-store');
  assert.equal(pageCacheControl(manifest, '/person/6384'), null);
  assert.equal(pageCacheControl({}, '/'), null);
});

test('redirect locations must stay relative or on the production origin', async () => {
  const {isAllowedLocation, localTarget} = await checker;
  for (const location of ['/', '/title/movie/603-the-matrix', '/(tabs)/(home)', 'https://yify.expo.app/privacy.html']) {
    assert.equal(isAllowedLocation(location), true, location);
  }
  for (const location of ['//evil.example/', '/\\evil.example', 'https://yify.expo.app.evil.example/', 'http://yify.expo.app/', 'https://yify--v2.expo.app/', 'title', '', null]) {
    assert.equal(isAllowedLocation(location), false, String(location));
  }
  assert.equal(localTarget('https://yify.expo.app/privacy.html?x=1', 'http://127.0.0.1:9').href, 'http://127.0.0.1:9/privacy.html?x=1');
  assert.equal(localTarget('/privacy/', 'http://127.0.0.1:9').href, 'http://127.0.0.1:9/privacy/');
  assert.equal(localTarget('https://example.com/a', 'http://127.0.0.1:9').href, 'https://example.com/a');
});

test('destinations compare the group-free path and the query as a set', async () => {
  const {sameDestination} = await checker;
  assert.equal(sameDestination('/(tabs)/(library)/library/watched?tab=insights', '/library/watched?tab=insights'), true);
  assert.equal(sameDestination('/search?type=movie&q=the%20matrix', '/search?q=the+matrix&type=movie'), true);
  assert.equal(sameDestination('/(tabs)/(home)', '/'), true);
  assert.equal(sameDestination('/search?type=tv', '/search'), false);
  assert.equal(sameDestination('/library', '/library/recent'), false);
});

test('head parsing decodes entities and reads only the document head', async () => {
  const {decodeEntities, documentTitle, documentTitles, isNoindex, jsonLdBlocks, linkHrefs, loaderDataKeys, metaContent, visibleText} = await checker;
  assert.equal(decodeEntities('&amp;&lt;&gt;&quot;&#39;&#x27;&nbsp;&unknown;'), `&<>"'' &unknown;`);
  assert.deepEqual(documentTitles(TITLE_HTML), ['The Matrix (1999) — trailer, cast & where to watch | Yify']);
  assert.equal(documentTitle('<html></html>'), null);
  assert.equal(metaContent(TITLE_HTML, 'description'), "Set in the 22nd century 'quoted'");
  assert.equal(metaContent(TITLE_HTML, 'og:image'), 'https://image.tmdb.org/t/p/w1280/a.jpg');
  assert.equal(metaContent(TITLE_HTML, 'robots'), 'noindex, nofollow');
  assert.equal(metaContent(TITLE_HTML, 'twitter:card'), null);
  assert.deepEqual(linkHrefs(TITLE_HTML, 'canonical'), ['https://yify.expo.app/title/movie/603-the-matrix']);
  assert.deepEqual(linkHrefs(TITLE_HTML, 'stylesheet'), ['/a.css']);
  assert.deepEqual(jsonLdBlocks(TITLE_HTML), [{'@context': 'https://schema.org', '@type': 'Movie', name: 'The <Matrix'}]);
  assert.throws(() => jsonLdBlocks('<script type="application/ld+json">{</script>'), SyntaxError);
  assert.deepEqual(loaderDataKeys(TITLE_HTML), ['/title/tv/1399-game-of-thrones/index']);
  assert.equal(loaderDataKeys('<html></html>'), null);
  assert.equal(isNoindex(TITLE_HTML, new Headers()), true);
  assert.equal(isNoindex('<head></head>', new Headers({'x-robots-tag': 'noindex'})), true);
  assert.equal(isNoindex('<head><meta name="robots" content="index, follow"/></head>', new Headers()), false);
  assert.equal(visibleText(TITLE_HTML), 'The Matrix (1999) — trailer, cast & where to watch | Yify The Matrix');
});

test('the theme boot colours are read from the server HTML', async () => {
  const {bootColors} = await checker;
  const html = '<head><script>(function(c){try{}catch(e){}})({"prefsKey":"v2.prefs","themes":["system","light","dark"],"light":"#F5F6F9","dark":"#0B0D13"});</script></head>';
  assert.deepEqual(bootColors(html), {light: '#F5F6F9', dark: '#0B0D13'});
  assert.equal(bootColors('<head></head>'), null);
  assert.equal(bootColors('<script>(function(c){})({"prefsKey":"v2.prefs","light":1});</script>'), null);
});

test('percentiles take the nearest rank', async () => {
  const {percentile} = await checker;
  assert.equal(percentile([5, 1, 3, 2, 4], 0.5), 3);
  assert.equal(percentile([5, 1, 3, 2, 4], 0.9), 5);
  assert.equal(percentile([1, 2, 3, 4], 0.5), 2);
  assert.equal(percentile([7], 0.5), 7);
  assert.ok(Number.isNaN(percentile([], 0.5)));
});

test('fixture data is measured from JSON modules that carry a fixture string', async () => {
  const {fixtureFingerprints, fixtureModuleBytes, serverBundleSize} = await checker;
  const directory = mkdtempSync(join(tmpdir(), 'yify-web-export-'));
  try {
    mkdirSync(join(directory, 'fixtures'));
    writeFileSync(join(directory, 'fixtures/title.json'), JSON.stringify({v: 2, title: {overview: 'A computer hacker learns the truth about reality', name: 'short'}}));
    const fingerprints = fixtureFingerprints(join(directory, 'fixtures'));
    assert.deepEqual(fingerprints, ['A computer hacker learns the truth about reality']);
    const fixture = '{v:2,title:{overview:"A computer hacker learns the truth about reality",name:"short",list:[1,"}"]}}';
    const bundle = [
      '__d(function(g,r,i,a,m,e,d){m.exports={appName:"Yify"}},1,[]);',
      `__d(function(g,r,i,a,m,e,d){m.exports=${fixture}},2,[]);`,
      '__d(function(g,r,i,a,m,e,d){"use strict";e.answer=42},3,[]);',
    ].join('\n');
    assert.equal(fixtureModuleBytes(bundle, fingerprints), Buffer.byteLength(fixture));
    assert.equal(fixtureModuleBytes(bundle, []), 0);
    mkdirSync(join(directory, 'dist/server/_expo/loaders'), {recursive: true});
    writeFileSync(join(directory, 'dist/server/_expo/loaders/a.js'), bundle);
    writeFileSync(join(directory, 'dist/server/_expo/loaders/a.js.map'), '{"mappings":""}');
    writeFileSync(join(directory, 'dist/server/_expo/routes.json'), '{}');
    assert.deepEqual(serverBundleSize(join(directory, 'dist'), fingerprints), {
      bytes: Buffer.byteLength(bundle) + 2,
      maps: 15,
      fixtureBytes: Buffer.byteLength(fixture),
      fixtureBundles: 1,
    });
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

test('the repository fixtures yield fingerprints for the large fixture files', async () => {
  const {fixtureFingerprints} = await checker;
  const fingerprints = fixtureFingerprints();
  assert.ok(fingerprints.length >= 30);
  assert.ok(fingerprints.every((value) => /^[A-Za-z0-9 ,.:;!?()-]{24,}$/.test(value)));
});

test('the command line takes one export directory, --strict and optional browser settings', async () => {
  const {parseArguments} = await checker;
  assert.deepEqual(parseArguments(['dist']), {distDirectory: 'dist', browser: null, profile: null, shots: null, strict: false});
  assert.deepEqual(parseArguments(['dist', '--browser', '/bin/chrome', '--shots', '/tmp/shots', '--profile', '/tmp/p']), {
    distDirectory: 'dist',
    browser: '/bin/chrome',
    profile: '/tmp/p',
    shots: '/tmp/shots',
    strict: false,
  });
  assert.equal(parseArguments(['--strict', 'dist']).strict, true);
  assert.equal(parseArguments(['dist', '--strict']).distDirectory, 'dist');
  assert.equal(parseArguments([]), null);
  assert.equal(parseArguments(['dist', 'extra']), null);
  assert.equal(parseArguments(['dist', '--browser']), null);
  assert.equal(parseArguments(['dist', '--browser', '--shots']), null);
  assert.equal(parseArguments(['dist', '--verbose']), null);
});

test('the S1-4 server budget counts every non-map byte and allows bundled fixtures only off main', async () => {
  const {BUNDLED_FIXTURE_ALLOWANCE, SERVER_BUDGET_BYTES, serverBudgetVerdict, strictServerBudget} = await checker;
  assert.equal(SERVER_BUDGET_BYTES, 5_000_000);
  const measured = {bytes: 9_635_103, maps: 1, fixtureBytes: 4_658_532, fixtureBundles: 24};
  assert.equal(serverBudgetVerdict({...measured, bytes: 5_000_000}).verdict, 'pass');
  const allowed = serverBudgetVerdict(measured);
  assert.equal(allowed.verdict, 'allowed');
  assert.match(allowed.message, /9635103 bytes .* 4635103 bytes over; 4658532 of them .* 24 bundles \(4976571 bytes without it\)/);
  assert.match(allowed.message, new RegExp(`Allowance ${BUNDLED_FIXTURE_ALLOWANCE} .* never applies to main or with --strict`));
  const strict = serverBudgetVerdict(measured, {strict: true});
  assert.equal(strict.verdict, 'fail');
  assert.match(strict.message, /does not apply to main or with --strict/);
  assert.equal(serverBudgetVerdict({...measured, fixtureBytes: 4_000_000}).verdict, 'fail');
  assert.equal(serverBudgetVerdict({...measured, fixtureBytes: 0, fixtureBundles: 0}).verdict, 'fail');
  assert.equal(strictServerBudget(false, {}), false);
  assert.equal(strictServerBudget(true, {}), true);
  assert.equal(strictServerBudget(false, {GITHUB_BASE_REF: 'redesign/v2', GITHUB_REF: 'refs/pull/1133/merge'}), false);
  assert.equal(strictServerBudget(false, {GITHUB_BASE_REF: 'main', GITHUB_REF: 'refs/pull/1200/merge'}), true);
  assert.equal(strictServerBudget(false, {GITHUB_BASE_REF: '', GITHUB_REF: 'refs/heads/main'}), true);
});

test('the light theme passes only when every sampled frame paints the light surface until it settles', async () => {
  const {hexToRgb, themeFrameFailures, themeFramePhase} = await checker;
  assert.equal(hexToRgb('#F5F6F9'), 'rgb(245, 246, 249)');
  assert.equal(hexToRgb('F5F6F9'), null);
  assert.equal(themeFramePhase({root: false, hydrated: false}), 'before hydration');
  assert.equal(themeFramePhase({root: true, hydrated: false}), 'while hydrating');
  assert.equal(themeFramePhase({root: true, hydrated: true}), 'after hydration');
  const light = (t, hydrated) => ({t, root: hydrated, theme: 'light', surface: '#F5F6F9', background: 'rgb(245, 246, 249)', screen: 'rgb(245, 246, 249)', themeColor: '#f5f6f9', hydrated});
  const frames = [light(10, false), {...light(20, false), screen: null}, light(30, true), light(1100, true)];
  assert.deepEqual(themeFrameFailures(frames, 'light', '#F5F6F9'), []);
  const flash = [...frames.slice(0, 3), {...light(40, true), theme: 'dark', surface: '#0B0D13', background: 'rgb(11, 13, 19)'}, light(1100, true)];
  const [failure] = themeFrameFailures(flash, 'light', '#F5F6F9');
  assert.match(failure, /^1 of 5 frames were not light #F5F6F9; the first is frame 3 \(t = 40 ms, after hydration\), which painted/);
  assert.match(themeFrameFailures([{...light(5, false), screen: 'rgb(11, 13, 19)'}, ...frames], 'light', '#F5F6F9')[0], /frame 0 \(t = 5 ms, before hydration\)/);
  assert.match(themeFrameFailures([{...light(5, false), themeColor: '#0B0D13'}, ...frames], 'light', '#F5F6F9')[0], /^1 of 5 frames/);
  assert.deepEqual(themeFrameFailures([], 'light', '#F5F6F9'), ['no frame was recorded']);
  assert.deepEqual(themeFrameFailures(frames.slice(0, 2), 'light', '#F5F6F9'), ['no frame was sampled after hydration (2 frames)']);
  assert.deepEqual(themeFrameFailures(frames.slice(0, 3), 'light', '#F5F6F9'), ['sampling stopped 0 ms after hydration, before 1000 ms']);
  assert.deepEqual(themeFrameFailures(frames.slice(2), 'light', '#F5F6F9'), ['no frame was sampled before hydration (2 frames)']);
  const hydrating = [{...light(10, false), root: true, theme: 'dark', surface: '#0B0D13', background: 'rgb(11, 13, 19)'}, light(30, true), light(1100, true)];
  assert.deepEqual(themeFrameFailures(hydrating, 'light', '#F5F6F9').map((message) => message.replace(/, which painted .*$/, '')), [
    '1 of 3 frames were not light #F5F6F9; the first is frame 0 (t = 10 ms, while hydrating)',
    'no frame was sampled before hydration (3 frames)',
  ]);
});

test('client navigation needs the title in the first frame of the new screen and keeps it while the detail exists', async () => {
  const {clientNavigationVerdict, titleDetailPath} = await checker;
  const NAME = 'Blade Runner 2099';
  const home = {screens: 1, header: 'Home'};
  const title = {screens: 2, header: NAME};
  const missing = {screens: 2, header: 'Title not found | Title not found'};
  assert.equal(titleDetailPath('/title/tv/171802-blade-runner-2099'), '/api/v2/title/tv/171802?region=US');
  assert.equal(titleDetailPath('/title/movie/603', 'IN'), '/api/v2/title/movie/603?region=IN');
  assert.equal(titleDetailPath('/title/tv/1399-game-of-thrones/season/1'), null);
  assert.equal(titleDetailPath('/person/6384-keanu-reeves'), null);
  assert.deepEqual(clientNavigationVerdict([home, home, title, title], NAME, true), {first: 2, failures: [], notes: []});
  assert.deepEqual(clientNavigationVerdict([home, {screens: 2, header: ''}, title], NAME, true).failures, [`client navigation: the first title frame shows "" without "${NAME}"`]);
  assert.deepEqual(clientNavigationVerdict([home, home], NAME, true), {first: -1, failures: ['client navigation: the title screen never mounted'], notes: []});
  assert.deepEqual(clientNavigationVerdict([home, title, missing], NAME, true).failures, ['client navigation: title frame 2 lost the header text']);
  assert.deepEqual(clientNavigationVerdict([home, title, missing, missing], NAME, false), {
    first: 1,
    failures: [],
    notes: [`client navigation: the export has no detail for "${NAME}", so its not-found page ("Title not found | Title not found") replaced the header at frame 2`],
  });
  assert.deepEqual(clientNavigationVerdict([home, title, {screens: 2, header: ''}, missing], NAME, false).failures, ['client navigation: title frame 2 has no header text']);
  assert.deepEqual(clientNavigationVerdict([home, title, missing, title], NAME, false).failures, ['client navigation: the header text came back after the not-found page replaced it at frame 2']);
});

test('the client scan bans the ads SDK and the server-only markers', async () => {
  const {CLIENT_MARKERS, LEGAL_PAGES, NAV_WIDTHS} = await checker;
  assert.deepEqual(CLIENT_MARKERS, ['api.themoviedb.org', 'TMDB_API_KEY', 'YIFY_API_FIXTURES', 'RNGoogleMobileAds']);
  assert.deepEqual([...LEGAL_PAGES], ['privacy.html', 'privacy/index.html']);
  assert.deepEqual(NAV_WIDTHS.map(({width, nav}) => `${width}:${nav}`), ['360:bar', '700:rail', '1280:header']);
});
