import type {TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';

export function titlePath(key: TitleKey, slug: string): string {
  const parsed = parseTitleKey(key);
  if (parsed === null) throw new RangeError(`Invalid title key: ${key}`);
  if (parsed.type === 'tv') return `/title/tv/${parsed.id}`;
  return slug ? `/title/movie/${parsed.id}-${slug}` : `/title/movie/${parsed.id}`;
}
