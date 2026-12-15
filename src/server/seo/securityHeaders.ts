export const ENFORCED_CSP = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'";

export const NOT_FOUND_CACHE_CONTROL = 'public, max-age=300, s-maxage=3600';
export const REDIRECT_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400';
export const UNAVAILABLE_RETRY_AFTER_SECONDS = 30;

const HTML_TYPE = 'text/html; charset=utf-8';

export function documentErrorHeaders(cacheControl: string): Record<string, string> {
  return {
    'Content-Type': HTML_TYPE,
    'Cache-Control': cacheControl,
    'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': ENFORCED_CSP,
    'X-Content-Type-Options': 'nosniff',
  };
}

export function notFoundHeaders(): Record<string, string> {
  return documentErrorHeaders(NOT_FOUND_CACHE_CONTROL);
}

export function unavailableHeaders(): Record<string, string> {
  return {...documentErrorHeaders('no-store'), 'Retry-After': String(UNAVAILABLE_RETRY_AFTER_SECONDS)};
}
