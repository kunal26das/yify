import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import brand from '../../../../config/brand.json';
import fontSubsets from './fontSubsets.json';
import type {AccentName} from './tokens';
import {ACCENT_NAMES, resolveColors, tokens} from './tokens';
import {WEB_FONT_PRELOADS, themeColorFor, webChromeCss, webDesktopCss, webDocumentCss, webFontFaceCss, webInteractionCss, webThemeCss} from './webCss';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..');

function declarations(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector}{`);
  assert.notEqual(start, -1, selector);
  const body = css.slice(start + selector.length + 1, css.indexOf('}', start));
  return Object.fromEntries(body.split(';').map((part) => part.split(':')).map(([key, ...value]) => [key, value.join(':')]));
}

test('the dark palette is the :root default and light, system and accent blocks override it', () => {
  const css = webThemeCss();
  const root = declarations(css, ':root');
  const light = declarations(css, '[data-theme="light"]');
  assert.equal(root['color-scheme'], 'dark');
  assert.equal(light['color-scheme'], 'light');
  for (const role of Object.keys(tokens.colors.dark)) {
    assert.equal(root[`--c-${role}`], brand.colors.dark[role as keyof typeof brand.colors.dark], role);
    assert.equal(light[`--c-${role}`], brand.colors.light[role as keyof typeof brand.colors.light], role);
  }
  assert.match(css, /@media \(prefers-color-scheme: light\)\{\[data-theme="system"\]\{color-scheme:light;--c-surface:#F5F6F9/);
  const ice = declarations(css, ':root[data-accent="accent1"]');
  assert.deepEqual(Object.keys(ice).sort(), ['--c-focusRing', '--c-inversePrimary', '--c-onPrimary', '--c-onPrimaryContainer', '--c-primary', '--c-primaryContainer']);
  assert.equal(ice['--c-primary'], '#6BE4F2');
  assert.equal(declarations(css, '[data-theme="light"][data-accent="accent3"]')['--c-primaryContainer'], '#0F131A');
  assert.equal(css.includes('[data-accent="default"]'), false);
  assert.ok(css.indexOf(':root[data-accent="accent1"]') > css.indexOf('[data-theme="light"]{'));
});

interface CssRule {
  selector: string;
  body: Record<string, string>;
}

interface Element {
  tag: string;
  attributes: Record<string, string>;
  parent: Element | null;
}

function plainRules(css: string): CssRule[] {
  const rules: CssRule[] = [];
  let index = 0;
  while (index < css.length) {
    const open = css.indexOf('{', index);
    if (open === -1) break;
    const selector = css.slice(index, open);
    if (selector.startsWith('@')) {
      let depth = 1;
      let cursor = open + 1;
      while (depth > 0) {
        if (css[cursor] === '{') depth += 1;
        if (css[cursor] === '}') depth -= 1;
        cursor += 1;
      }
      index = cursor;
      continue;
    }
    const close = css.indexOf('}', open);
    const body = Object.fromEntries(css.slice(open + 1, close).split(';').map((part) => part.split(':')).map(([key, ...value]) => [key, value.join(':')]));
    for (const each of selector.split(',')) rules.push({selector: each, body});
    index = close + 1;
  }
  return rules;
}

function compoundParts(compound: string): string[] | null {
  const parts = compound.match(/:root|\[[^\]]+\]|[a-z]+/g) ?? [];
  return parts.join('') === compound ? parts : null;
}

function matchesCompound(compound: string, element: Element): boolean {
  const parts = compoundParts(compound);
  if (parts === null) return false;
  return parts.every((part) => {
    if (part === ':root') return element.parent === null;
    if (!part.startsWith('[')) return element.tag === part;
    const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part) ?? [];
    return value === undefined ? Object.hasOwn(element.attributes, name) : element.attributes[name] === value;
  });
}

function matches(selector: string, element: Element): boolean {
  const compounds = selector.split(' ');
  if (!matchesCompound(compounds.at(-1) ?? '', element)) return false;
  let ancestor = element.parent;
  for (const compound of compounds.slice(0, -1).reverse()) {
    while (ancestor !== null && !matchesCompound(compound, ancestor)) ancestor = ancestor.parent;
    if (ancestor === null) return false;
    ancestor = ancestor.parent;
  }
  return true;
}

function specificity(selector: string): number {
  const parts = selector.split(' ').flatMap((compound) => compoundParts(compound) ?? []);
  return parts.filter((part) => part === ':root' || part.startsWith('[')).length * 100 + parts.filter((part) => /^[a-z]/.test(part)).length;
}

function computed(rules: readonly CssRule[], element: Element, property: string): string | undefined {
  const winner = rules
    .map((rule, order) => ({rule, order}))
    .filter(({rule}) => property in rule.body && matches(rule.selector, element))
    .sort((a, b) => specificity(a.rule.selector) - specificity(b.rule.selector) || a.order - b.order)
    .at(-1);
  if (winner) return winner.rule.body[property];
  return element.parent === null ? undefined : computed(rules, element.parent, property);
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5]
    .map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

test('a media scope takes the dark roles of the accent, so its focus ring reaches 3:1 on media in the light theme too', () => {
  const rules = plainRules(webThemeCss());
  const media = tokens.colors.dark.surfaceContainerLowest;
  for (const accent of ACCENT_NAMES) {
    for (const theme of ['light', 'dark'] as const) {
      const html: Element = {tag: 'html', attributes: {'data-theme': theme, 'data-accent': accent}, parent: null};
      const body: Element = {tag: 'body', attributes: {}, parent: html};
      const scope: Element = {tag: 'div', attributes: {'data-media-scope': ''}, parent: body};
      const inside: Element = {tag: 'div', attributes: {'data-focusable': ''}, parent: scope};
      const outside: Element = {tag: 'div', attributes: {'data-focusable': ''}, parent: body};
      const label = `${theme} ${accent}`;
      const dark = resolveColors('dark', accent as AccentName);
      for (const [role, value] of Object.entries(dark)) assert.equal(computed(rules, inside, `--c-${role}`), value, `${label} ${role}`);
      assert.equal(computed(rules, inside, 'color-scheme'), 'dark', label);
      assert.equal(computed(rules, outside, '--c-focusRing'), resolveColors(theme, accent as AccentName).focusRing, label);
      const ring = computed(rules, inside, '--c-focusRing') ?? '';
      assert.ok(contrast(ring, media) >= 3, `${label}: ${ring} on ${media} is ${contrast(ring, media).toFixed(2)}:1`);
    }
  }
});

test('every Archivo face declares latin, latin-ext and vietnamese subsets that exist in public/fonts', () => {
  const css = webFontFaceCss();
  const faces = css.match(/@font-face\{[^}]+\}/g) ?? [];
  assert.equal(faces.length, 9);
  for (const face of ['display', 'body', 'bodyStrong'] as const) {
    for (const subset of fontSubsets.subsets) {
      const file = brand.fonts[face].web.replace('.woff2', `.${subset.name}.woff2`);
      const block = faces.find((entry) => entry.includes(`/fonts/${file}`));
      assert.ok(block, file);
      assert.ok(block.includes(`font-family:"${brand.fonts[face].family}"`));
      assert.ok(block.includes('font-display:swap'));
      assert.ok(block.includes(`unicode-range:${subset.unicodeRange}`));
      assert.ok(statSync(join(ROOT, 'public', 'fonts', file)).size > 4000, file);
    }
  }
  assert.equal(/font-weight/.test(css), false);
});

test('only the latin display and body faces are preloaded', () => {
  assert.deepEqual(WEB_FONT_PRELOADS, [
    {href: '/fonts/Archivo-800.latin.woff2', type: 'font/woff2'},
    {href: '/fonts/Archivo-400.latin.woff2', type: 'font/woff2'},
  ]);
});

test('the chrome rules show exactly one navigation variant per window class', () => {
  const css = webChromeCss();
  assert.match(css, /@media \(max-width:599\.98px\)\{:root \[data-nav="header"\],:root \[data-nav="rail"\]\{display:none\}/);
  assert.match(css, /@media \(min-width:600px\) and \(max-width:839\.98px\)\{:root \[data-nav="header"\],:root \[data-nav="bar"\]\{display:none\}:root \[data-screen\]\{padding-left:80px\}\}/);
  assert.match(css, /@media \(min-width:840px\)\{:root \[data-nav="rail"\],:root \[data-nav="bar"\]\{display:none\}:root \[data-top-app-bar\],:root \[data-narrow-title\]\{display:none\}:root \[data-page-title\]\{display:flex\}\}/);
  assert.equal(css.includes('[data-narrow-title]{display:flex}'), false);
  assert.ok(css.indexOf(':root [data-page-title]{display:none}') < css.indexOf(':root [data-page-title]{display:flex}'));
  assert.match(css, /calc\(64px \+ env\(safe-area-inset-bottom\) \+ var\(--overlay-height,0px\)\)/);
});

test('focus rings, state layers, skeleton pulse and reduced motion come from tokens', () => {
  const css = webInteractionCss();
  assert.ok(css.includes(':root [data-focusable]:focus-visible{outline:2px solid var(--c-focusRing);outline-offset:2px}'));
  assert.ok(css.includes(':root [data-focusable]:hover>[data-state-layer]{opacity:0.08}'));
  assert.ok(css.includes(':root [data-focusable]:active>[data-state-layer]{opacity:0.1}'));
  assert.ok(css.includes('animation:yify-pulse 1200ms ease-in-out infinite'));
  assert.ok(css.includes(':root [data-hit-slop]::before{content:"";position:absolute;inset:-4px}'));
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{:root \[data-state-layer\]\{transition:none\}:root \[data-skeleton\]\{animation:none\}\}/);
  assert.ok(webDocumentCss().includes(css));
});

function topLevelSelectors(css: string): string[] {
  return [...css.matchAll(/(?:^|[{}])([^{}@]+)\{/g)].flatMap((match) => {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const char of match[1]) {
      if (char === ',' && depth === 0) {
        parts.push(current);
        current = '';
        continue;
      }
      if (char === '(') depth += 1;
      if (char === ')') depth -= 1;
      current += char;
    }
    return [...parts, current];
  });
}

test('desktop rules make frosted windows transparent and give the macOS top bar a padded drag region', () => {
  const css = webDesktopCss();
  const mac = ':root[data-desktop="darwin"]';
  const bars = ':is([data-nav="header"],[data-top-app-bar],[data-sheet-header="fullscreen"])';
  assert.ok(css.includes(`${mac},${mac} body,${mac} #root,:root[data-desktop="win32"],:root[data-desktop="win32"] body,:root[data-desktop="win32"] #root{background-color:transparent}`));
  assert.ok(css.includes(`${mac} ${bars}{-webkit-app-region:drag;app-region:drag}`));
  assert.ok(css.includes(`${mac} ${bars} :is([data-focusable],[data-text-input],a,button,input,textarea,select,[role="button"],[role="link"],[role="searchbox"]){-webkit-app-region:no-drag;app-region:no-drag}`));
  assert.ok(css.includes(`${mac} :is([data-nav="header"],[data-sheet-header="fullscreen"]){padding-left:88px!important}`));
  assert.ok(css.includes(`@media (min-width:600px) and (max-width:839.98px){${mac} [data-nav="rail"]{padding-top:72px!important}}`));
  assert.ok(css.includes(`@media (max-width:599.98px){${mac} [data-top-app-bar]{padding-left:88px}}`));
  const selectors = topLevelSelectors(css);
  assert.equal(selectors.length, 12);
  assert.deepEqual(selectors.filter((selector) => !selector.startsWith(':root[data-desktop="')), []);
  assert.equal(css.includes('linux'), false);
  assert.ok(webDocumentCss().endsWith(css));
});

test('an open dialog is never a macOS drag region, so the top bar under its scrim cannot swallow its clicks', () => {
  const css = webDesktopCss();
  const mac = ':root[data-desktop="darwin"]';
  const dialog = `${mac} [aria-modal=true]{-webkit-app-region:no-drag;app-region:no-drag}`;
  assert.ok(css.includes(dialog));
  assert.equal(css.includes(':root[data-desktop="win32"] [aria-modal'), false);
  assert.doesNotMatch(webDocumentCss(), /aria-modal="true"/);
  const modules = join(ROOT, 'node_modules/react-native-web/dist/exports/Modal');
  const content = readFileSync(join(modules, 'ModalContent.js'), 'utf8');
  assert.match(content, /"aria-modal": true/);
  assert.match(content, /position: 'fixed',\s*top: 0,\s*right: 0,\s*bottom: 0,\s*left: 0/);
  assert.match(readFileSync(join(modules, 'ModalPortal.js'), 'utf8'), /document\.body\.appendChild\(element\)/);
});

test('a fullscreen sheet header starts clear of the macOS window controls and drags the window like a top bar', () => {
  const css = webDesktopCss();
  const mac = ':root[data-desktop="darwin"]';
  const sheetHeader = '[data-sheet-header="fullscreen"]';
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => selector.includes(sheetHeader)).map(([, selector, body]) => [selector, body]);
  assert.deepEqual(rules.map(([, body]) => body), [
    '-webkit-app-region:drag;app-region:drag',
    '-webkit-app-region:no-drag;app-region:no-drag',
    'padding-left:88px!important',
  ]);
  assert.ok(rules.every(([selector]) => selector.startsWith(`${mac} `)));
  assert.equal(css.includes('[data-sheet-header="dialog"]'), false);
  assert.equal(css.includes('[data-sheet-header="sheet"]'), false);
});

test('theme-color follows the surface of each scheme and the module carries no colour literal of its own', () => {
  assert.equal(themeColorFor('dark'), '#0B0D13');
  assert.equal(themeColorFor('light'), '#F5F6F9');
  const source = readFileSync(join(ROOT, 'src/core/ui/theme/webCss.ts'), 'utf8');
  assert.equal(/#[0-9A-Fa-f]{3,8}\b/.test(source), false);
});
