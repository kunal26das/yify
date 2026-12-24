const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {loadTs} = require('../helpers/loadTs.cjs');

const root = path.resolve(__dirname, '../..');
const STORE_CLAIM = /iPhone|iPad|\biOS\b|App Store|Google Play|Play Store|play\.google\.com|apps\.apple\.com|Android app|mobile app|download (?:the|our) app|get it on/i;

function sources(directory) {
  return fs.readdirSync(path.join(root, directory), {withFileTypes: true}).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [file] : [];
  });
}

test('page titles, descriptions and social metadata make no store or device claims', () => {
  const seo = loadTs('src/core/config/seo.ts');
  const pages = ['home', 'search', 'shows', 'watchlist', 'watched', 'lists', 'recent', 'list', 'you', 'plus', 'settings', 'appearance', 'browse',
    'notifications', 'streaming', 'privacy', 'account', 'about', 'anime'];
  const templates = ['movie', 'tv', 'season', 'legacy'];
  const texts = [seo.HOME_TITLE, seo.HOME_DESCRIPTION, seo.SHARE_TITLE, seo.SHARE_DESCRIPTION, ...pages.map((page) => JSON.stringify(seo.staticMetadata(page))), ...templates.map((page) => JSON.stringify(seo.templateMetadata(page)))];
  for (const text of texts) assert.doesNotMatch(text, STORE_CLAIM, text);
});

test('the document shell, the sitemaps and the web manifest make no store or device claims, and no page carries an app listing', () => {
  const files = ['app/+html.tsx', 'src/core/config/seo.ts', ...sources('src/server/seo'), ...sources('src/core/ui/document'), 'public/manifest.json'];
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(text, STORE_CLAIM, file);
    assert.doesNotMatch(text, /SoftwareApplication|MobileApplication|operatingSystem/, file);
  }
});
