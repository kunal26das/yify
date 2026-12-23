import {useCallback} from 'react';
import {isWatchDate, localToday} from '@/core/domain/dates';
import type {EntryKey} from '@/core/domain/keys';
import type {DiaryEntry, DiaryState, HalfStars, TitleSnapshot} from '@/core/domain/library';
import {isHalfStars} from '@/core/domain/sync/diary';
import type {Revisioned} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {LIMIT_COPY} from '../copy';
import {clock} from '../stores/clock';
import type {WatchedSummary} from '../stores/diaryStore';
import {diaryStore, liveDiary, logDiaryEntry, removeDiaryEntry, restoreDiaryEntry, updateDiaryEntry, watchedSummary} from '../stores/diaryStore';

export interface LogWatchInput {
  key: EntryKey;
  snapshot: TitleSnapshot;
  watchedOn: string | null;
  rating: HalfStars | null;
  note: string;
  rewatch: boolean;
}

export type DiaryPatch = Partial<Pick<DiaryEntry, 'watchedOn' | 'rating' | 'note' | 'rewatch'>>;

function sameSummary(a: WatchedSummary, b: WatchedSummary): boolean {
  return a.watched === b.watched && a.latest === b.latest && a.count === b.count;
}

export function useDiary<T>(select: (entries: readonly DiaryEntry[]) => T, equals?: (a: T, b: T) => boolean): T {
  const derive = useCallback((record: Revisioned<DiaryState>) => select(liveDiary(record.state)), [select]);
  return useStore(diaryStore.store, derive, equals);
}

export function useWatched(key: EntryKey): {watched: boolean; latest: DiaryEntry | null; count: number} {
  const derive = useCallback((record: Revisioned<DiaryState>) => watchedSummary(record.state, key), [key]);
  return useStore(diaryStore.store, derive, sameSummary);
}

export function logWatch(input: LogWatchInput): DiaryEntry | 'full' {
  const now = clock.now();
  const result = logDiaryEntry({
    key: input.key,
    snapshot: input.snapshot,
    watchedOn: input.watchedOn === null || isWatchDate(input.watchedOn, now) ? input.watchedOn : localToday(now),
    rating: input.rating !== null && isHalfStars(input.rating) ? input.rating : null,
    note: typeof input.note === 'string' ? input.note : '',
    rewatch: input.rewatch === true,
  });
  if (result === 'invalid' || result === 'full') {
    showSnackbar({message: LIMIT_COPY.diaryFull, duration: 'long'});
    return 'full';
  }
  return result;
}

export function updateEntry(id: string, patch: DiaryPatch): DiaryEntry | null {
  return updateDiaryEntry(id, patch);
}

export function removeEntry(id: string): DiaryEntry | null {
  return removeDiaryEntry(id);
}

export function restoreEntry(entry: DiaryEntry): void {
  restoreDiaryEntry(entry);
}
