const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

function installedBridge(): unknown {
  return (globalThis as {yifyDesktop?: unknown}).yifyDesktop;
}

function bridgeField(bridge: unknown, field: 'apiOrigin' | 'isDesktop'): unknown {
  return typeof bridge === 'object' && bridge !== null ? Reflect.get(bridge, field) : undefined;
}

export function isDesktopApp(bridge: unknown = installedBridge()): boolean {
  return bridgeField(bridge, 'isDesktop') === true;
}

export function desktopApiOrigin(bridge: unknown = installedBridge()): string {
  const value = bridgeField(bridge, 'apiOrigin');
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
