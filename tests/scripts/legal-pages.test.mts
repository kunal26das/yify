import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import brand from '../../config/brand.json' with {type: 'json'};
import fontSubsets from '../../src/core/ui/theme/fontSubsets.json' with {type: 'json'};
import {bannedMatches} from '../policy/bannedStrings.mts';
import {loadTs} from '../helpers/loadTs.mts';

const root = path.resolve(import.meta.dirname, '../..');
const publicDir = path.join(root, 'public');
const LEGAL = ['privacy', 'terms', 'support', 'delete-account'];
const STATIC = [...LEGAL, 'guide'];
const APP_ROUTES = new Set(['/', '/plus', '/search', '/shows', '/library']);
const {SUPPORT_EMAIL} = loadTs<typeof import('@/core/config/legal')>('src/core/config/legal.ts');
const {PLUS_COPY} = loadTs<typeof import('@/features/monetization/plus/copy')>('src/features/monetization/plus/copy.ts');
const ADDRESS = 'Kunal Das, C-92/93 Chhatrapati NAGAR, Bhopal, Madhya Pradesh 462041, India';
const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const name = brand.appName;

function htmlFiles(directory: string): string[] {
  return fs.readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return htmlFiles(file);
    return entry.name.endsWith('.html') ? [file] : [];
  });
}

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [file] : [];
  });
}

function read(page: string): string {
  return fs.readFileSync(path.join(publicDir, `${page}.html`), 'utf8');
}

function visibleText(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/i, ' ')
    .replace(/<\/?(?:a|span|strong|em|code|time)\b[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function blocks(html: string): string[] {
  return [...html.matchAll(/<(p|li|h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((match) => visibleText(match[2]));
}

function section(html: string, id: string): string {
  const start = html.indexOf(`<section aria-labelledby="${id}">`);
  assert.ok(start >= 0, `no section ${id}`);
  return html.slice(start, html.indexOf('</section>', start));
}

test('every static page has a byte-identical folder twin', () => {
  for (const page of STATIC) {
    const twin = fs.readFileSync(path.join(publicDir, page, 'index.html'), 'utf8');
    assert.equal(twin, read(page), `public/${page}/index.html must equal public/${page}.html`);
  }
});

test('every static page is a plain document with brand.css, legal.css, the stamped theme colours and its .html canonical', () => {
  for (const page of [...STATIC, 'licenses']) {
    const html = read(page);
    assert.match(html, /^<!doctype html>\n<html lang="en">/, page);
    assert.match(html, /<meta charset="utf-8">/, page);
    assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/, page);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://yify\\.expo\\.app/${page}\\.html">`), page);
    const stylesheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((match) => match[1]);
    assert.deepEqual(stylesheets, ['/brand.css', '/legal.css'], page);
    const themes = [...html.matchAll(/<meta name="theme-color" content="([^"]+)" media="\(prefers-color-scheme: (light|dark)\)">/g)];
    assert.deepEqual(themes.map((match) => [match[2], match[1]]), [['light', brand.colors.light.surface], ['dark', brand.colors.dark.surface]], page);
    assert.doesNotMatch(html, /<script\b|<style\b|\sstyle="|\son[a-z]+="/i, `${page} must not run code or carry inline styles`);
    const colours = html.replace(/<meta name="theme-color"[^>]*>/g, '').replace(/\s(?:href|id|aria-labelledby)="[^"]*"/g, '');
    assert.doesNotMatch(colours, /#[0-9a-f]{3,8}\b|rgba?\(/i, `${page} must take every other colour from brand.css`);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${page} has one h1`);
    assert.match(html, /<a class="skip" href="#main">Skip to content<\/a>/, page);
    assert.match(html, /<main id="main">/, page);
    assert.match(html, /<a class="brand" href="\/"><img src="\/icons\/icon-192\.png" alt="" width="32" height="32"><span class="app-name">/, page);
  }
  for (const page of LEGAL) assert.match(read(page), new RegExp(`<a href="/${page}\\.html" aria-current="page">`), `${page} marks itself in the header`);
});

test('every static page wraps the app name in app-name spans so yarn brand:stamp can rename it', () => {
  const word = new RegExp(`\\b(?:${[...new Set([name, 'Yify'])].map(escape).join('|')})\\b`);
  for (const page of [...STATIC, 'licenses']) {
    const html = read(page);
    assert.match(html, new RegExp(`<title>[^<]+ · ${escape(name)}</title>`), `${page} title ends with " · ${name}"`);
    assert.ok((html.match(/<span class="app-name">/g) ?? []).length >= 3, page);
    for (const span of html.matchAll(/<span class="app-name">([^<]*)<\/span>/g)) assert.equal(span[1], name, page);
    const rest = html.replace(/<title>[\s\S]*?<\/title>/, '').replace(/<span class="app-name">[^<]*<\/span>/g, '');
    const stray = rest.split('\n').filter((line) => word.test(line));
    assert.deepEqual(stray, [], `${page} names the app outside <span class="app-name">`);
  }
});

test('links resolve to published files, app routes or anchors', () => {
  for (const page of [...STATIC, 'licenses']) {
    const html = read(page);
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
    for (const [, attribute, target] of html.matchAll(/\s(href|src)="([^"]+)"/g)) {
      if (target.startsWith('#')) {
        assert.ok(ids.has(target.slice(1)), `${page}: ${target} has no matching id`);
      } else if (target.startsWith('/')) {
        const [file, anchor] = target.split('#');
        if (APP_ROUTES.has(file)) continue;
        assert.ok(fs.existsSync(path.join(publicDir, file)), `${page}: ${attribute}="${target}" is not a file in public/`);
        if (anchor) {
          const other = fs.readFileSync(path.join(publicDir, file), 'utf8');
          assert.match(other, new RegExp(`\\sid="${escape(anchor)}"`), `${page}: ${target} has no matching id`);
        }
      } else {
        assert.match(target, /^(?:https:\/\/|mailto:)/, `${page}: ${target} must be https or mailto`);
      }
    }
  }
});

test('the pages publish only the contact details the app already used: the support address, and the postal address on the privacy policy', () => {
  for (const page of STATIC) {
    const html = read(page);
    const emails = new Set(html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi));
    assert.deepEqual([...emails], [SUPPORT_EMAIL], page);
    for (const link of html.matchAll(/href="mailto:([^"]+)"/g)) assert.equal(link[1], SUPPORT_EMAIL, page);
    assert.doesNotMatch(html, /href="tel:|\+\d{6,}|\d{10,}/, `${page} must not publish a phone number`);
    if (page === 'privacy') assert.ok(visibleText(html).includes(`Correspondence address: ${ADDRESS}.`), page);
    else assert.doesNotMatch(html, /Bhopal|Madhya Pradesh/, `${page} must not repeat the postal address`);
  }
});

test('no public page promotes a store app or carries retired v1 web, tip-jar or ad-network wording', () => {
  const files = htmlFiles(publicDir);
  assert.ok(files.length >= STATIC.length * 2 + 1);
  for (const file of [...files, path.join(publicDir, 'legal.css')]) {
    const text = fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ');
    const relative = path.relative(root, file);
    assert.doesNotMatch(text, /play\.google\.com|apps\.apple\.com|App Store|\biOS\b|iPhone|iPad/i, `${relative} promotes or names a store app`);
    assert.doesNotMatch(text, /kunal26das\.github\.io|adsense|buy ?me ?a ?coffee|autoplay/i, relative);
    assert.doesNotMatch(text, /\bno ads\b/i, `${relative} makes a bare ads claim; say "${name} ads" and never claim the web has no ads at all`);
  }
});

test('Google Play appears only as guidance for Yify 1.8 and earlier and their purchasers', () => {
  for (const page of LEGAL) {
    const html = read(page);
    const older = page === 'privacy' ? section(html, 'older-versions') : '';
    for (const block of blocks(html.replace(older, ''))) {
      if (block.includes('Google Play')) assert.match(block, /\b1\.8\b/, `${page}: "${block.slice(0, 80)}…" mentions Google Play outside the 1.8 guidance`);
    }
  }
  assert.ok(visibleText(section(read('privacy'), 'older-versions')).includes('Google Play publishing has ended.'));
  for (const page of ['guide', 'licenses']) assert.doesNotMatch(read(page), /Google Play/, page);
});

test('only the privacy policy names the catalog sources, so only it keeps the web export exemption', async () => {
  const {LEGAL_PAGES} = await import('../../scripts/check-web-export.mts');
  assert.deepEqual([...LEGAL_PAGES].sort(), ['privacy.html', 'privacy/index.html']);
  assert.ok(bannedMatches(read('privacy')).length > 0, 'the privacy policy names YTS, EZTV and Nyaa');
  const exempt = new Set([...LEGAL_PAGES].map((file) => path.join(publicDir, file)));
  for (const file of htmlFiles(publicDir).filter((candidate) => !exempt.has(candidate))) {
    assert.deepEqual(bannedMatches(fs.readFileSync(file, 'utf8')), [], `${path.relative(root, file)} matches tests/policy/bannedStrings.mts`);
  }
});

test('the privacy policy describes the version 2 providers and data flows', () => {
  const html = read('privacy');
  const text = visibleText(html);
  assert.match(html, /<h1>Privacy Policy<\/h1>/);
  assert.ok(html.includes('href="https://policies.google.com/privacy"'));
  assert.ok(text.includes(`${name} uses YouTube API Services to play trailers. When you play a trailer, YouTube receives your IP address and what you watch, and may set cookies. Google's Privacy Policy applies: https://policies.google.com/privacy.`));
  for (const provider of ['Firebase Authentication', 'Cloud Firestore', 'Google Analytics for Firebase', 'Sentry', 'AdMob', 'User Messaging Platform',
    'RevenueCat Web Billing', 'Stripe', 'EAS Hosting', 'EAS Update', 'image.tmdb.org', 'JustWatch', 'TMDB', 'YTS', 'EZTV', 'Nyaa', 'youtube-nocookie.com']) {
    assert.ok(text.includes(provider), `the privacy policy names ${provider}`);
  }
  for (const fact of ['Usage analytics are off until you allow them', 'never its words', 'at most 25 error reports', 'does not depend on the analytics choice',
    'Your device does not send catalog requests to TMDB itself.', 'Those services see our server, not your device.', 'does not ask for location permission',
    'No push service is used and no notification token leaves your device.', 'The website and the desktop app show no', 'You › Settings › Privacy',
    'empty deletion marker', 'adults aged 18 and over', 'no IP address or account ID', 'Trailers load only when you play one.']) {
    assert.ok(text.includes(fact), `the privacy policy states "${fact}"`);
  }
  assert.match(html, new RegExp(`<h2 id="older-versions">\\d+\\. <span class="app-name">${escape(name)}</span> 1\\.8 and earlier \\(Android\\)</h2>`));
  const older = visibleText(section(html, 'older-versions'));
  for (const item of ['Firebase Crashlytics', 'Firebase Remote Config', 'before version 1.8.10', 'without asking first', 'location permission',
    'local notifications', 'EAS Insights', 'TMDB directly', 'from version 1.8.17 through our legacy API', 'in 1.8.16 and earlier directly']) {
    assert.ok(older.includes(item), `the 1.8 section lists ${item}`);
  }
  const current = visibleText(html.slice(0, html.indexOf('<section aria-labelledby="older-versions">')));
  assert.doesNotMatch(current, /directly to TMDB|TMDB directly|Crashlytics|Remote Config|BigDataCloud|location permission to/i, 'version 2 has none of these');
});

test('the privacy policy and the register route problem reports the way the app sends them', () => {
  const text = visibleText(read('privacy'));
  const register = fs.readFileSync(path.join(root, 'docs/privacy-processing-register.md'), 'utf8');
  const row = register.split('\n').find((line) => line.startsWith('| Problem reports'));
  assert.ok(row, 'the register has a problem-report row');
  const openers = [path.join(root, 'src'), path.join(root, 'app')].flatMap(sourceFiles)
    .filter((file) => /\b(?:showFeedback(?:Form|Widget|Button)|captureFeedback)\s*\(/.test(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(root, file));
  if (openers.length === 0) {
    assert.ok(text.includes(`Report a problem, under About ${name}, opens an email to us.`));
    assert.doesNotMatch(row, /Sentry user feedback/);
  } else {
    const message = `${openers.join(', ')} send problem reports to Sentry, so the privacy policy and the register must say so`;
    assert.match(text, /problem reports?[^.]*Sentry|Sentry[^.]*problem reports?/i, message);
    assert.match(row, /Sentry user feedback/, message);
  }
});

test('the terms cover the service, eligibility, Plus through the website, refunds and the YouTube terms', () => {
  const text = visibleText(read('terms'));
  assert.ok(read('terms').includes('href="https://www.youtube.com/t/terms"'));
  for (const sentence of [
    `${name} does not host, stream or sell movies or TV shows.`,
    `File listings, such as a release's quality and size, are shown for information only`,
    `${name} is for adults aged 18 and over. You must be at least 18 to use it`,
    'By playing trailers you agree to be bound by the YouTube Terms of Service: https://www.youtube.com/t/terms.',
    'Plus list storage has a fair-use limit of 100 lists and 2,000 listed titles per account.',
    'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    `no ${name} ads in the Android app`, 'unlimited lists', 'your year in review', 'accent themes',
    'You subscribe to Plus on the website, where checkout is provided by RevenueCat and payments are processed by Stripe.',
    'Subscriptions renew automatically until you cancel them.', "request a refund through Google Play's refund process",
  ]) {
    assert.ok(text.includes(sentence), `the terms state "${sentence}"`);
  }
  assert.match(text, /Copyright and takedown notices .*good faith/);
  assert.doesNotMatch(text, /customer portal|Apple|Sign-in is required for purchases|You don't need an account to buy/i);
});

test('the support page carries the in-app Plus copy and opens the Plus page', () => {
  const html = read('support');
  const text = visibleText(html);
  const sentences = [
    PLUS_COPY.subtitle,
    ...Object.values(PLUS_COPY.benefits).flatMap((benefit) => [benefit.headline, benefit.supporting]),
    'Renews automatically until you cancel. Cancel anytime from Manage subscription. Plus stays active until the end of the paid period.',
    PLUS_COPY.messages.pending,
    'Signing in does not start a subscription.',
    `choose ${PLUS_COPY.checkoutLink}.`,
    `choose ${PLUS_COPY.refresh} or ${PLUS_COPY.restore} on the Plus page`,
  ];
  for (const sentence of sentences) assert.ok(text.includes(sentence), `the support page states "${sentence}"`);
  assert.ok(html.includes('<a class="button" href="/plus">'));
  assert.doesNotMatch(html, /\/upgrade|source=website|Get the Android app/);
});

test('the account deletion page gives the version 2 path and what deletion leaves behind', () => {
  const text = visibleText(read('delete-account'));
  for (const fact of ['You › Settings › Account › Delete account', 'empty deletion marker', 'RevenueCat', 'does not cancel it',
    'Finish deleting account', 'within 30 days', 'Data that Yify 1.8 and earlier saved to the account'.replace('Yify', name)]) {
    assert.ok(text.includes(fact), `the deletion page states "${fact}"`);
  }
});

test('the guide describes the restored Home shelves, Shows and alerts', () => {
  const text = visibleText(read('guide'));
  const {HOME_COPY} = loadTs<typeof import('@/features/home/copy')>('src/features/home/copy.ts');
  const {HOME_SECTIONS} = loadTs<typeof import('@/features/home/homeSections')>('src/features/home/homeSections.ts');
  const {ALERT_COPY} = loadTs<typeof import('@/features/alerts/copy')>('src/features/alerts/copy.ts');
  const shelves = HOME_SECTIONS.flatMap((section) => {
    if (section.kind === 'shelf') return section.shelf.source === 'home' ? [section.shelf.title] : [];
    return section.kind === 'shows' ? [section.title] : [];
  });
  assert.deepEqual(shelves, ['Just Added', 'Just Added Episodes', 'Top 10 of All Time', '4K Ultra HD', 'Critically Acclaimed', 'Loved by Viewers']);
  const labels = [HOME_COPY.playTrailer, HOME_COPY.moreInfo, ...shelves, ALERT_COPY.master, ALERT_COPY.dailyPicks,
    'Library › Recent', 'On my services', 'Mark watched', 'Add details', 'Library › Watched', 'Use device country'];
  for (const label of labels) assert.ok(text.includes(label), `the guide mentions ${label}`);
  assert.ok(text.includes(`tap ${HOME_COPY.playTrailer} to watch one, or ${HOME_COPY.moreInfo} to open it`), 'the guide names the hero buttons as Home shows them');
});

test('legal.css uses only the stamped brand colours, the brand faces and no serif', () => {
  const css = fs.readFileSync(path.join(publicDir, 'legal.css'), 'utf8');
  const brandCss = fs.readFileSync(path.join(publicDir, 'brand.css'), 'utf8');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, 'no hex colours');
  assert.doesNotMatch(css, /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i, 'no colour functions');
  assert.doesNotMatch(css.replace(/sans-serif/g, ''), /serif|georgia|times|lora/i, 'no serif faces');
  const defined = new Set([...brandCss.matchAll(/(--c-[A-Za-z]+):/g)].map((match) => match[1]));
  const used = [...css.matchAll(/var\((--[A-Za-z-]+)\)/g)].map((match) => match[1]);
  assert.ok(used.length > 10);
  for (const variable of used) assert.ok(defined.has(variable), `${variable} is not stamped into brand.css`);
  const faces = [...css.matchAll(/@font-face \{([^}]+)\}/g)].map((match) => match[1]);
  const expected = Object.values(brand.fonts).flatMap((font) => fontSubsets.subsets.map((subset) => ({
    weight: String(font.weight),
    url: `/fonts/${font.web.replace(/\.woff2$/, `.${subset.name}.woff2`)}`,
    range: subset.unicodeRange,
  })));
  assert.equal(faces.length, expected.length);
  for (const face of expected) {
    const block = faces.find((body) => body.includes(`url(${face.url})`));
    assert.ok(block, `legal.css declares ${face.url}`);
    assert.ok(fs.existsSync(path.join(publicDir, face.url)), `${face.url} exists`);
    assert.match(block, new RegExp(`font-weight: ${face.weight};`));
    assert.ok(block.includes(`unicode-range: ${face.range};`), `${face.url} uses the shared unicode range`);
    assert.match(block, /font-display: swap;/);
  }
  assert.match(css, /\.site-header \{[^}]*border-bottom: 1px solid var\(--c-outlineVariant\);/, 'the browser check reads the solid header rule');
});
