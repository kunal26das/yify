const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('robots.txt is the C3.4 file: crawl everything except the API, including the hydration assets', () => {
  assert.equal(read('public/robots.txt'), [
    'User-agent: *',
    'Allow: /',
    'Allow: /_expo/',
    'Disallow: /api/',
    'Sitemap: https://yify.expo.app/sitemap.xml',
    '',
  ].join('\n'));
});

test('the manifest is rooted at / with Search and Library shortcuts and existing icons', () => {
  const manifest = JSON.parse(read('public/manifest.json'));
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.deepEqual(manifest.shortcuts.map((shortcut) => [shortcut.name, shortcut.url]), [['Search', '/search'], ['Library', '/library']]);
  const sources = [...manifest.icons, ...manifest.shortcuts.flatMap((shortcut) => shortcut.icons)].map((icon) => icon.src);
  for (const source of sources) {
    assert.match(source, /^\/icons\/[a-z0-9-]+\.png$/);
    assert.ok(fs.existsSync(path.join(root, 'public', source)), source);
  }
  assert.deepEqual(manifest.icons.map((icon) => icon.purpose), ['any', 'any', 'maskable']);
  assert.equal(JSON.stringify(manifest).includes('history'), false);
});

test('the guide is a v2 static page: identical folder twin, brand and legal styles, stamped app name, guide canonical', () => {
  const {appName} = JSON.parse(read('config/brand.json'));
  const page = read('public/guide.html');
  assert.equal(read('public/guide/index.html'), page);
  assert.match(page, /<link rel="canonical" href="https:\/\/yify\.expo\.app\/guide\.html">/);
  assert.match(page, /<link rel="stylesheet" href="\/brand\.css">\s*<link rel="stylesheet" href="\/legal\.css">/);
  assert.equal(page.match(/<title>([^<]*)<\/title>/)[1], `How ${appName} works · ${appName}`);
  const unstamped = page.replace(/<title>[^<]*<\/title>/, '').replaceAll(`<span class="app-name">${appName}</span>`, '');
  assert.equal(new RegExp(`\\b${appName}\\b`).test(unstamped), false);
  assert.match(page, /\bid="journal"/);
  for (const [, href] of page.matchAll(/\bhref="([^"]*)"/g)) {
    assert.match(href, /^(?:\/|#|https:\/\/|mailto:)/, href);
    const file = href.split(/[?#]/)[0];
    if (/^\/[^/].*\.[a-z]+$/.test(file)) assert.ok(fs.existsSync(path.join(root, 'public', file)), href);
  }
});
