export function artworkUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'https:') return trimmed;
    if (url.protocol !== 'http:') return undefined;
    url.protocol = 'https:';
    return url.href;
  } catch {
    return undefined;
  }
}
