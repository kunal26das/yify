import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';

interface ManifestIcon {
  src: string;
  purpose?: string;
}

interface WebManifest {
  id: string;
  start_url: string;
  scope: string;
  icons: ManifestIcon[];
  shortcuts: {name: string; url: string; icons: ManifestIcon[]}[];
}

const root = path.resolve(import.meta.dirname, '../..');
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8');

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
  const manifest: WebManifest = JSON.parse(read('public/manifest.json'));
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
  const {appName}: {appName: string} = JSON.parse(read('config/brand.json'));
  const page = read('public/guide.html');
  assert.equal(read('public/guide/index.html'), page);
  assert.match(page, /<link rel="canonical" href="https:\/\/yify\.expo\.app\/guide\.html">/);
  assert.match(page, /<link rel="stylesheet" href="\/brand\.css">\s*<link rel="stylesheet" href="\/legal\.css">/);
  assert.equal(page.match(/<title>([^<]*)<\/title>/)![1], `How ${appName} works · ${appName}`);
  const unstamped = page.replace(/<title>[^<]*<\/title>/, '').replaceAll(`<span class="app-name">${appName}</span>`, '');
  assert.equal(new RegExp(`\\b${appName}\\b`).test(unstamped), false);
  assert.match(page, /\bid="journal"/);
  for (const [, href] of page.matchAll(/\bhref="([^"]*)"/g)) {
    assert.match(href, /^(?:\/|#|https:\/\/|mailto:)/, href);
    const file = href.split(/[?#]/)[0];
    if (/^\/[^/].*\.[a-z]+$/.test(file)) assert.ok(fs.existsSync(path.join(root, 'public', file)), href);
  }
});

test('Digital Asset Links verify the Android package with the two signing fingerprints v1 published', () => {
  const app: {expo: {android: {package: string}}} = JSON.parse(read('app.json'));
  assert.deepEqual(JSON.parse(read('public/.well-known/assetlinks.json')), [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: app.expo.android.package,
      sha256_cert_fingerprints: [
        'EC:97:73:0B:A7:90:E8:25:A7:F7:77:50:7A:A2:E7:18:8F:7E:F2:10:4C:F6:4F:9F:CC:A8:BB:FF:89:02:E7:9F',
        'FD:E1:90:5C:25:FA:BE:94:F3:9C:20:B6:AF:90:E2:E6:E0:27:7A:B9:57:C2:63:E8:8B:63:56:EA:ED:82:FE:BE',
      ],
    },
  }]);
  assert.equal(app.expo.android.package, 'io.github.kunal26das.yify');
});
