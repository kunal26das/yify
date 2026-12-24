import {useMemo} from 'react';
import {FlatList, StyleSheet, View} from 'react-native';
import type {KeyedRecentEntry} from '@/core/domain/sync/recent';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {IconButton} from '@/core/ui/components/IconButton';
import {MediaCard} from '@/core/ui/components/MediaCard';
import {useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {Heading} from '@/core/ui/components/Text';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {setPreference, usePreferences} from '@/features/settings/public/preferences';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {LibraryBanner} from '../components/LibraryBanner';
import {useLibraryQuery} from '../hooks/useLibraryQuery';
import {useNow} from '../hooks/useNow';
import {removeRecent, restoreRecent, useRecent} from '../public/recent';
import {filterRecent, groupRecent} from '../recentView';
import {entryItem} from '../target';

export const HISTORY_PAUSED = "History is paused. New titles you open won't be added.";
export const REMOVED_FROM_RECENT = 'Removed from Recent';

type RecentItem =
  | {type: 'paused'; key: string}
  | {type: 'empty'; key: string}
  | {type: 'header'; key: string; label: string}
  | {type: 'entry'; key: string; entry: KeyedRecentEntry};

export function removeFromRecentLabel(title: string): string {
  return `Remove ${title} from Recent`;
}

function selectEntries(entries: readonly KeyedRecentEntry[]): readonly KeyedRecentEntry[] {
  return entries;
}

function selectPaused(preferences: {recentPaused: boolean}): boolean {
  return preferences.recentPaused;
}

export function recentItems(entries: readonly KeyedRecentEntry[], query: string, paused: boolean, now: number): RecentItem[] {
  const items: RecentItem[] = paused ? [{type: 'paused', key: 'paused'}] : [];
  const shown = filterRecent(entries, query);
  if (shown.length === 0) items.push({type: 'empty', key: entries.length === 0 ? 'empty' : 'no-match'});
  for (const group of groupRecent(shown, now)) {
    items.push({type: 'header', key: `header-${group.label}`, label: group.label});
    for (const entry of group.entries) items.push({type: 'entry', key: entry.key, entry});
  }
  return items;
}

export function RecentScreen() {
  const theme = useTheme();
  const windowClass = useWindowClass() ?? 'compact';
  const gutter = theme.layout.gutter[windowClass];
  const entries = useRecent(selectEntries);
  const paused = usePreferences(selectPaused);
  const query = useLibraryQuery();
  const openMedia = useOpenMedia('library');
  const undo = useUndoSnackbar();
  const now = useNow();
  const items = useMemo(() => recentItems(entries, query, paused, now), [entries, query, paused, now]);

  const remove = (entry: KeyedRecentEntry) => {
    const removed = removeRecent(entry.key);
    if (removed !== null) undo(REMOVED_FROM_RECENT, () => restoreRecent(entry.key, removed));
  };

  const renderItem = ({item}: {item: RecentItem}) => {
    switch (item.type) {
      case 'paused':
        return <LibraryBanner icon="history" message={HISTORY_PAUSED} action={{label: 'Resume', onPress: () => setPreference('recentPaused', false)}}/>;
      case 'empty':
        return item.key === 'empty'
          ? <EmptyState icon="history" title="Nothing here yet" body="Titles you open will show up here."/>
          : <EmptyState icon="search" title="Nothing matches your search" size="section"/>;
      case 'header':
        return <Heading level={2} variant="titleMedium" style={{paddingTop: theme.space.md}}>{item.label}</Heading>;
      case 'entry':
        return (
          <View style={[styles.row, {gap: theme.space.xs}]}>
            <View style={styles.grow}>
              <MediaCard item={entryItem(item.entry)} variant="row" width="100%" surface="library" showType onOpen={openMedia}/>
            </View>
            <IconButton icon="close" label={removeFromRecentLabel(item.entry.snapshot.title)} onPress={() => remove(item.entry)}/>
          </View>
        );
    }
  };

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.key}
      renderItem={renderItem}
      initialNumToRender={16}
      contentContainerStyle={[styles.content, {paddingHorizontal: gutter, paddingTop: theme.space.sm, paddingBottom: theme.space.xl, gap: theme.space.xs}]}
    />
  );
}

const styles = StyleSheet.create({
  content: {flexGrow: 1},
  row: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1, minWidth: 0},
});
