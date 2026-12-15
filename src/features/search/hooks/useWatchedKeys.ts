import type {DiaryEntry} from '@/core/domain/library';
import {useDiary} from '@/features/library/public/diary';

function watchedKeys(entries: readonly DiaryEntry[]): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const entry of entries) if (entry.deletedAt === 0) keys.add(entry.key);
  return keys;
}

function sameKeys(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const key of a) if (!b.has(key)) return false;
  return true;
}

export function useWatchedKeys(): ReadonlySet<string> {
  return useDiary(watchedKeys, sameKeys);
}
