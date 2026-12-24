import type {ReactNode} from 'react';
import {useCallback, useState} from 'react';
import {localToday} from '@/core/domain/dates';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {AddToListSheet} from '../components/AddToListSheet';
import {DiarySheet} from '../components/DiarySheet';
import {logWatch} from '../public/diary';
import {clock} from '../stores/clock';
import type {LibraryTarget} from '../target';

export const MARKED_WATCHED = 'Marked as watched';
export const ADD_DETAILS = 'Add details';

interface DiaryRequest {
  target: LibraryTarget;
  entryId: string | null;
  startNew: boolean;
}

export interface LibrarySheets {
  openDiary(target: LibraryTarget, entryId?: string | null, startNew?: boolean): void;
  openLists(target: LibraryTarget): void;
  markWatched(target: LibraryTarget): void;
  sheets: ReactNode;
}

export function useLibrarySheets(): LibrarySheets {
  const [diary, setDiary] = useState<{open: boolean; request: DiaryRequest} | null>(null);
  const [lists, setLists] = useState<{open: boolean; target: LibraryTarget} | null>(null);
  const openDiary = useCallback((target: LibraryTarget, entryId: string | null = null, startNew = false) => {
    setDiary({open: true, request: {target, entryId, startNew}});
  }, []);
  const openLists = useCallback((target: LibraryTarget) => setLists({open: true, target}), []);
  const markWatched = useCallback((target: LibraryTarget) => {
    const entry = logWatch({key: target.key, snapshot: target.snapshot, watchedOn: localToday(clock.now()), rating: null, note: '', rewatch: false});
    if (entry === 'full') return;
    showSnackbar({message: MARKED_WATCHED, duration: 'long', action: {label: ADD_DETAILS, onPress: () => openDiary(target, entry.id)}});
  }, [openDiary]);
  const sheets = (
    <>
      {diary === null ? null : (
        <DiarySheet
          open={diary.open}
          onClose={() => setDiary({...diary, open: false})}
          target={diary.request.target}
          entryId={diary.request.entryId}
          startNew={diary.request.startNew}
        />
      )}
      {lists === null ? null : <AddToListSheet open={lists.open} onClose={() => setLists({...lists, open: false})} target={lists.target}/>}
    </>
  );
  return {openDiary, openLists, markWatched, sheets};
}
