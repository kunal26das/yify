import {useCallback, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {localToday} from '@/core/domain/dates';
import {titleKeyType} from '@/core/domain/keys';
import type {DiaryEntry, DiaryState, HalfStars} from '@/core/domain/library';
import {LIMITS} from '@/core/domain/library';
import type {Revisioned} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import {track} from '@/core/platform/telemetry/events';
import {Artwork} from '@/core/ui/components/Artwork';
import {Button} from '@/core/ui/components/Button';
import {Chip} from '@/core/ui/components/Chip';
import {useConfirm} from '@/core/ui/components/ConfirmDialog';
import {ListItem} from '@/core/ui/components/ListItem';
import {Sheet} from '@/core/ui/components/Sheet';
import {showSnackbar, useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {Text} from '@/core/ui/components/Text';
import {TextField} from '@/core/ui/components/TextField';
import {useTheme} from '@/core/ui/theme/useTheme';
import {addDays, shortDate} from '../calendar';
import {SAVE_FAILED} from '../copy';
import {logWatch, removeEntry, restoreEntry, updateEntry, useWatched} from '../public/diary';
import {clock} from '../stores/clock';
import {diaryStore} from '../stores/diaryStore';
import type {LibraryTarget} from '../target';
import {DatePickerSheet} from './DatePickerSheet';
import {StarRating} from './StarRating';

export interface DiarySheetProps {
  open: boolean;
  onClose: () => void;
  target: LibraryTarget;
  entryId?: string | null;
  startNew?: boolean;
}

interface DiaryForm {
  watchedOn: string | null;
  rating: HalfStars | null;
  rewatch: boolean;
  note: string;
}

type SheetMode = {kind: 'new'} | {kind: 'edit'; id: string};

export const EARLIEST_WATCH_DATE = '1900-01-01';
export const SAVED_TO_DIARY = 'Saved to your diary';
export const ENTRY_DELETED = 'Entry deleted';
export const RATING_HELPER = 'Tap a star. Tap its left half for a half star.';
export const PICK_A_DATE = 'Pick a date…';

export function formOf(entry: DiaryEntry | null, rewatch: boolean, today: string): DiaryForm {
  if (entry === null) return {watchedOn: today, rating: null, rewatch, note: ''};
  return {watchedOn: entry.watchedOn, rating: entry.rating, rewatch: entry.rewatch, note: entry.note};
}

export function sameForm(a: DiaryForm, b: DiaryForm): boolean {
  return a.watchedOn === b.watchedOn && a.rating === b.rating && a.rewatch === b.rewatch && a.note === b.note;
}

function initialMode(entryId: string | null | undefined, startNew: boolean | undefined): SheetMode {
  return typeof entryId === 'string' && startNew !== true ? {kind: 'edit', id: entryId} : {kind: 'new'};
}

export function DiarySheet({open, onClose, target, entryId, startNew}: DiarySheetProps) {
  const theme = useTheme();
  const confirm = useConfirm();
  const undo = useUndoSnackbar();
  const watched = useWatched(target.key);
  const [mode, setMode] = useState<SheetMode>(() => initialMode(entryId, startNew));
  const editId = mode.kind === 'edit' ? mode.id : null;
  const selectEntry = useCallback((record: Revisioned<DiaryState>) => {
    if (editId === null) return null;
    const entry = record.state.entries[editId];
    return entry === undefined || entry.deletedAt !== 0 ? null : entry;
  }, [editId]);
  const entry = useStore(diaryStore.store, selectEntry);
  const today = localToday(clock.now());
  const [initial, setInitial] = useState<DiaryForm>(() => formOf(entry, startNew === true, today));
  const [form, setForm] = useState<DiaryForm>(initial);
  const [picking, setPicking] = useState(false);
  const [openedWith, setOpenedWith] = useState({open, entryId, startNew});

  if (openedWith.open !== open || openedWith.entryId !== entryId || openedWith.startNew !== startNew) {
    setOpenedWith({open, entryId, startNew});
    if (open) {
      const nextMode = initialMode(entryId, startNew);
      const nextEntry = nextMode.kind === 'edit' ? diaryStore.state().entries[nextMode.id] ?? null : null;
      const start = formOf(nextEntry !== null && nextEntry.deletedAt === 0 ? nextEntry : null, startNew === true, today);
      setMode(nextEntry === null ? {kind: 'new'} : nextMode);
      setInitial(start);
      setForm(start);
      setPicking(false);
    }
  }

  const editing = mode.kind === 'edit' && entry !== null;
  const dirty = !sameForm(form, initial);
  const yesterday = addDays(today, -1);
  const pickedOther = form.watchedOn !== null && form.watchedOn !== today && form.watchedOn !== yesterday;
  const patch = (next: Partial<DiaryForm>) => setForm((current) => ({...current, ...next}));

  const dismiss = () => {
    if (!dirty) {
      onClose();
      return;
    }
    confirm({
      title: 'Discard changes?',
      message: "Your rating and note won't be saved.",
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      destructive: true,
      onConfirm: onClose,
    });
  };
  const save = () => {
    if (editing && entry !== null) {
      const updated = updateEntry(entry.id, {watchedOn: form.watchedOn, rating: form.rating, note: form.note, rewatch: form.rewatch});
      if (updated === null) {
        showSnackbar({message: SAVE_FAILED, tone: 'error'});
        return;
      }
    } else {
      const logged = logWatch({key: target.key, snapshot: target.snapshot, watchedOn: form.watchedOn, rating: form.rating, note: form.note, rewatch: form.rewatch});
      if (logged === 'full') return;
      track({
        name: 'watched_add',
        params: {content_type: titleKeyType(target.key), has_rating: form.rating === null ? 0 : 1, has_note: form.note.trim().length > 0 ? 1 : 0, rewatch: form.rewatch ? 1 : 0},
      });
    }
    onClose();
    showSnackbar({message: SAVED_TO_DIARY});
  };
  const remove = () => {
    if (entry === null) return;
    const removed = removeEntry(entry.id);
    onClose();
    if (removed !== null) undo(ENTRY_DELETED, () => restoreEntry(removed));
  };
  const logAnother = () => {
    const start = formOf(null, true, today);
    setMode({kind: 'new'});
    setInitial(start);
    setForm(start);
  };

  return (
    <>
      <Sheet
        open={open && !picking}
        onClose={dismiss}
        title={editing ? 'Edit diary entry' : 'Log a watch'}
        footer={(
          <>
            {editing ? (
              <View style={styles.leading}>
                <Button label="Delete entry" variant="text" onPress={remove}/>
              </View>
            ) : null}
            <Button label="Cancel" variant="text" onPress={dismiss}/>
            <Button label="Save" onPress={save}/>
          </>
        )}
      >
        <View style={[styles.column, {gap: theme.space.xl}]}>
          <View style={[styles.header, {gap: theme.space.lg}]}>
            <Artwork kind="poster" path={target.snapshot.posterPath} size="w154" width={48} alt="" decorative rounded="small"/>
            <View style={styles.grow}>
              <Text variant="titleMedium" numberOfLines={2}>{target.snapshot.title}</Text>
              {target.snapshot.year === null ? null : <Text variant="bodySmall" color="onSurfaceVariant">{String(target.snapshot.year)}</Text>}
            </View>
            {editing && watched.count > 0 ? <Button label="Log another watch" variant="text" onPress={logAnother}/> : null}
          </View>
          <View style={{gap: theme.space.sm}}>
            <Text variant="labelLarge" color="onSurfaceVariant">Date watched</Text>
            <View style={[styles.chips, {gap: theme.space.sm}]}>
              <Chip kind="filter" label="Today" selected={form.watchedOn === today} onPress={() => patch({watchedOn: today})}/>
              <Chip kind="filter" label="Yesterday" selected={form.watchedOn === yesterday} onPress={() => patch({watchedOn: yesterday})}/>
              <Chip
                kind="filter"
                label={pickedOther && form.watchedOn !== null ? shortDate(form.watchedOn) : PICK_A_DATE}
                selected={pickedOther}
                icon="calendar_month"
                onPress={() => setPicking(true)}
              />
            </View>
          </View>
          <View style={{gap: theme.space.xs}}>
            <StarRating label="Your rating" value={form.rating} onChange={(rating) => patch({rating})}/>
            <Text variant="bodySmall" color="onSurfaceVariant">{RATING_HELPER}</Text>
          </View>
          <View style={{marginHorizontal: -theme.space.xl}}>
            <ListItem
              headline="I've watched this before"
              supporting="Marks this entry as a rewatch"
              trailing={{kind: 'switch', value: form.rewatch, onValueChange: (rewatch) => patch({rewatch})}}
            />
          </View>
          <TextField
            label="Note"
            value={form.note}
            onChangeText={(note) => patch({note})}
            multiline
            maxLength={LIMITS.note}
            showCounter
            placeholder="What did you think? (optional)"
          />
        </View>
      </Sheet>
      <DatePickerSheet
        open={open && picking}
        value={form.watchedOn ?? today}
        min={EARLIEST_WATCH_DATE}
        max={today}
        onChange={(watchedOn) => patch({watchedOn})}
        onClose={() => setPicking(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  column: {alignSelf: 'stretch'},
  header: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1, minWidth: 0},
  chips: {flexDirection: 'row', flexWrap: 'wrap'},
  leading: {flex: 1, alignItems: 'flex-start'},
});
