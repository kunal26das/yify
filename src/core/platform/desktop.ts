const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

function bridgeApiOrigin(bridge: unknown): unknown {
  return typeof bridge === 'object' && bridge !== null ? (bridge as {apiOrigin?: unknown}).apiOrigin : undefined;
}

export function desktopApiOrigin(bridge: unknown = (globalThis as {yifyDesktop?: unknown}).yifyDesktop): string {
  const value = bridgeApiOrigin(bridge);
  if (typeof value !== 'string' || value === '') return '';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return '';
  }
  if (url.username !== '' || url.password !== '') return '';
  if (url.protocol === 'https:') return url.origin;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname) ? url.origin : '';
}
