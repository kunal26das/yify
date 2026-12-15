import {useCallback, useMemo, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {getSummary} from '@/core/api/summaryCache';
import type {EntryKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {DiaryState, LibraryEntry} from '@/core/domain/library';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {searchHref} from '@/core/navigation/hrefs';
import type {Revisioned} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import type {ActionSheetAction} from '@/core/ui/components/ActionSheet';
import {ActionSheet} from '@/core/ui/components/ActionSheet';
import {Chip} from '@/core/ui/components/Chip';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ListItem} from '@/core/ui/components/ListItem';
import {PosterGrid} from '@/core/ui/components/PosterGrid';
import {Sheet} from '@/core/ui/components/Sheet';
import {useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {Text} from '@/core/ui/components/Text';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {canShare, shareTarget, trackWatchlistRemove} from '../actions';
import {LibraryNotices} from '../components/LibraryNotices';
import {useLibraryQuery} from '../hooks/useLibraryQuery';
import {useLibrarySheets} from '../hooks/useLibrarySheets';
import {useNow} from '../hooks/useNow';
import {useWatchlistServices} from '../hooks/useWatchlistServices';
import {removeEntry, restoreEntry} from '../public/diary';
import {removeFromWatchlist, restoreWatchlistEntry, useWatchlist} from '../public/watchlist';
import {streamingUpdated} from '../relativeTime';
import {diaryStore, liveDiary, watchedKeys} from '../stores/diaryStore';
import {setLibraryQuery} from '../stores/uiStore';
import type {LibraryTarget} from '../target';
import {targetOf} from '../target';
import type {WatchlistFilters, WatchlistSort} from '../watchlistView';
import {NO_FILTERS, selectWatchlist, SORT_LABELS, SORT_ORDER, titleCount} from '../watchlistView';

export const REMOVED_FROM_WATCHLIST = 'Removed from Watchlist';
export const REMOVED_FROM_WATCHED = 'Removed from watched';
export const SORT_TITLE = 'Sort by';

const FILTER_CHIPS: readonly {key: keyof WatchlistFilters; label: string}[] = [
  {key: 'movies', label: 'Movies'},
  {key: 'tv', label: 'TV shows'},
  {key: 'onServices', label: 'On my services'},
  {key: 'notWatched', label: 'Not watched'},
];

function selectEntries(entries: readonly LibraryEntry[]): readonly LibraryEntry[] {
  return entries;
}

function selectWatched(record: Revisioned<DiaryState>): ReadonlySet<EntryKey> {
  return watchedKeys(record.state);
}

function ratingOf(key: EntryKey): number | null {
  const parsed = parseTitleKey(key);
  return parsed === null ? null : getSummary(parsed.key)?.rating ?? null;
}

export function WatchlistScreen() {
  const theme = useTheme();
  const gutter = theme.layout.gutter[useWindowClass() ?? 'compact'];
  const entries = useWatchlist(selectEntries);
  const watched = useStore(diaryStore.store, selectWatched);
  const query = useLibraryQuery();
  const services = useWatchlistServices(entries);
  const openMedia = useOpenMedia('library');
  const undo = useUndoSnackbar();
  const now = useNow();
  const library = useLibrarySheets();
  const [filters, setFilters] = useState<WatchlistFilters>(NO_FILTERS);
  const [sort, setSort] = useState<WatchlistSort>('added');
  const [sorting, setSorting] = useState(false);
  const [actions, setActions] = useState<{open: boolean; target: LibraryTarget} | null>(null);

  const selected = useMemo(() => selectWatchlist(entries, {
    query,
    filters,
    sort,
    isWatched: (key) => watched.has(key),
    isOnServices: services.onServices,
    ratingOf,
  }), [entries, query, filters, sort, watched, services]);
  const items = useMemo<MediaCardItem[]>(() => selected.map((entry) => ({kind: 'entry', key: entry.key, snapshot: entry.snapshot})), [selected]);
  const providerFor = useCallback((item: MediaCardItem) => services.providerFor(targetOf(item).key), [services]);

  const remove = (target: LibraryTarget) => {
    const removed = removeFromWatchlist(target.key);
    if (removed === null) return;
    trackWatchlistRemove(target);
    undo(REMOVED_FROM_WATCHLIST, () => restoreWatchlistEntry(removed));
  };
  const removeWatched = (target: LibraryTarget) => {
    const removed = liveDiary(diaryStore.state()).filter((entry) => entry.key === target.key).map((entry) => removeEntry(entry.id));
    const restorable = removed.filter((entry) => entry !== null);
    if (restorable.length === 0) return;
    undo(REMOVED_FROM_WATCHED, () => {
      for (const entry of restorable) restoreEntry(entry);
    });
  };
  const quickActions = (target: LibraryTarget): ActionSheetAction[] => [
    watched.has(target.key)
      ? {icon: 'check_circle', label: 'Remove from watched', onPress: () => removeWatched(target)}
      : {icon: 'check_circle', label: 'Mark watched', onPress: () => library.markWatched(target)},
    {icon: 'playlist_add', label: 'Add to list…', onPress: () => library.openLists(target)},
    {icon: 'delete', label: 'Remove from Watchlist', onPress: () => remove(target), destructive: true},
    ...(canShare(target) ? [{icon: 'share' as const, label: 'Share', onPress: () => void shareTarget(target)}] : []),
  ];

  const header = (
    <View style={{gap: theme.space.sm, paddingVertical: theme.space.sm}}>
      <LibraryNotices/>
      {entries.length === 0 ? null : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{marginHorizontal: -gutter}} contentContainerStyle={[styles.controls, {gap: theme.space.sm, paddingHorizontal: gutter}]}>
          <Text variant="bodyMedium" color="onSurfaceVariant" role="status">{titleCount(selected.length)}</Text>
          {FILTER_CHIPS.map((chip) => (
            <Chip
              key={chip.key}
              kind="filter"
              label={chip.label}
              selected={filters[chip.key]}
              onPress={() => setFilters({...filters, [chip.key]: !filters[chip.key]})}
            />
          ))}
          <Chip kind="dropdown" label="Sort" value={SORT_LABELS[sort]} expanded={sorting} onPress={() => setSorting(true)}/>
        </ScrollView>
      )}
      {entries.length > 0 && services.updatedAt !== null ? (
        <Text variant="bodySmall" color="onSurfaceVariant">{streamingUpdated(services.updatedAt, now)}</Text>
      ) : null}
    </View>
  );
  const empty = entries.length > 0 ? (
    <EmptyState
      icon="tune"
      title="Nothing matches these filters"
      size="section"
      primary={{label: 'Clear filters', onPress: () => {
        setFilters(NO_FILTERS);
        setLibraryQuery('');
      }}}
    />
  ) : (
    <EmptyState
      icon="bookmark"
      title="Your watchlist is empty"
      body="Save movies and shows you want to watch. You'll see where to stream them here."
      primary={{label: 'Browse popular titles', href: searchHref({type: 'movie', sort: 'popular'})}}
    />
  );

  return (
    <>
      <PosterGrid
        items={items}
        surface="library"
        status="ready"
        hasMore={false}
        loadingMore={false}
        onLoadMore={noop}
        onRetry={noop}
        onOpen={openMedia}
        header={header}
        empty={empty}
        watchedKeys={watched}
        providerFor={providerFor}
        onQuickActions={(item) => setActions({open: true, target: targetOf(item)})}
      />
      {actions === null ? null : (
        <ActionSheet
          open={actions.open}
          onClose={() => setActions({...actions, open: false})}
          title={actions.target.snapshot.title}
          actions={quickActions(actions.target)}
        />
      )}
      <Sheet open={sorting} onClose={() => setSorting(false)} title={SORT_TITLE}>
        <View style={{marginHorizontal: -theme.space.xl}}>
          {SORT_ORDER.map((option) => (
            <ListItem
              key={option}
              headline={SORT_LABELS[option]}
              trailing={{kind: 'check', checked: option === sort}}
              onPress={() => {
                setSort(option);
                setSorting(false);
              }}
            />
          ))}
        </View>
      </Sheet>
      {library.sheets}
    </>
  );
}

function noop(): void {
  return;
}

const styles = StyleSheet.create({
  controls: {flexDirection: 'row', alignItems: 'center'},
});
