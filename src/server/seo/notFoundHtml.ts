import {APP_NAME} from '@/core/config/app';
import {brand} from '@/core/config/brand';

export type PageKind = 'title' | 'person';

interface ErrorPage {
  documentTitle: string;
  heading: string;
  body: string;
  links: readonly {label: string; href: string}[];
}

export const NOT_FOUND_COPY: Readonly<Record<PageKind, {heading: string; body: string}>> = {
  title: {heading: "We couldn't find this title", body: 'It may have been removed from the catalog, or the link is incomplete.'},
  person: {heading: "We couldn't find this person", body: 'They may have been removed from the catalog, or the link is incomplete.'},
};

export const UNAVAILABLE_COPY = {
  heading: "This page couldn't load right now",
  body: 'The catalog is not responding. Try again in a moment.',
} as const;

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function styles(): string {
  const colors = brand.colors.dark;
  return [
    '*,*::before,*::after{box-sizing:border-box}',
    'html,body{margin:0;padding:0}',
    `body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:${colors.surface};color:${colors.onSurface};font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}`,
    'main{max-width:480px;padding:48px 24px;text-align:center}',
    'h1{margin:0 0 12px;font-size:28px;line-height:36px}',
    `p{margin:0 0 24px;color:${colors.onSurfaceVariant}}`,
    'nav{display:flex;flex-wrap:wrap;gap:12px;justify-content:center}',
    'a{display:inline-flex;align-items:center;min-height:40px;padding:0 24px;border-radius:9999px;font-weight:600;text-decoration:none}',
    `a:first-child{background:${colors.primary};color:${colors.onPrimary}}`,
    `a+a{color:${colors.primary}}`,
    `a:focus-visible{outline:2px solid ${colors.focusRing};outline-offset:2px}`,
  ].join('');
}

function errorHtml(page: ErrorPage): string {
  const links = page.links.map((link) => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`).join('');
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex">',
    `<meta name="theme-color" content="${escapeHtml(brand.colors.dark.surface)}">`,
    `<title>${escapeHtml(page.documentTitle)}</title>`,
    '<link rel="icon" href="/favicon.ico">',
    `<style>${styles()}</style>`,
    '</head><body><main>',
    `<h1>${escapeHtml(page.heading)}</h1>`,
    `<p>${escapeHtml(page.body)}</p>`,
    `<nav aria-label="${escapeHtml(APP_NAME)}">${links}</nav>`,
    '</main></body></html>',
  ].join('');
}

export function notFoundHtml(kind: PageKind): string {
  return errorHtml({
    documentTitle: `Not found · ${APP_NAME}`,
    ...NOT_FOUND_COPY[kind],
    links: [{label: 'Go to Home', href: '/'}, {label: 'Search', href: '/search'}],
  });
}

export function unavailableHtml(retryPath: string): string {
  return errorHtml({
    documentTitle: `Temporarily unavailable · ${APP_NAME}`,
    ...UNAVAILABLE_COPY,
    links: [{label: 'Try again', href: retryPath}, {label: 'Go to Home', href: '/'}],
  });
}
