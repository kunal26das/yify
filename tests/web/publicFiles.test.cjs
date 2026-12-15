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
