export const BLOCKED_FIELDS: ReadonlySet<string> = new Set([
  'torrent', 'hash', 'infoHash', 'info_hash', 'url', 'magnetUrl', 'magnet_url', 'torrentUrl', 'torrent_url', 'download_count', 'size_bytes',
]);

export const BLOCKED_TEXT = /magnet\s*:|urn:btih:|\.torrent(?:$|[?\s#])/i;

export function metadataViolations(value: unknown, path = '$'): string[] {
  if (typeof value === 'string') return BLOCKED_TEXT.test(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((item, index) => metadataViolations(item, `${path}[${index}]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) => [
    ...(BLOCKED_FIELDS.has(key) ? [`${path}.${key}`] : []),
    ...metadataViolations(item, `${path}.${key}`),
  ]);
}

export function assertMetadataOnly(value: unknown): void {
  const violations = metadataViolations(value);
  if (violations.length > 0) throw new Error(`The catalog returned an invalid metadata response: ${violations.join(', ')}`);
}
