import {useMemo, useState} from 'react';
import {FlatList, StyleSheet, View} from 'react-native';
import type {DiaryEntry} from '@/core/domain/library';
import type {UrlCodec, UrlParams} from '@/core/navigation/urlState';
import {useUrlState} from '@/core/navigation/urlState';
import type {ActionSheetAction} from '@/core/ui/components/ActionSheet';
import {ActionSheet} from '@/core/ui/components/ActionSheet';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {SegmentedButton} from '@/core/ui/components/SegmentedButton';
import {useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {Heading} from '@/core/ui/components/Text';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {insightsAccess, usePlus} from '@/features/monetization/public/plus';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {DiaryRow} from '../components/DiaryRow';
import {InsightsCard} from '../components/InsightsCard';
import {InsightsView} from '../components/InsightsView';
import {filterDiary, groupDiary} from '../diaryView';
import {useLibraryQuery} from '../hooks/useLibraryQuery';
import {useLibrarySheets} from '../hooks/useLibrarySheets';
import {parseInsightsYear} from '../insightsCopy';
import {removeEntry, restoreEntry, useDiary} from '../public/diary';
import {ENTRY_DELETED} from '../components/DiarySheet';
import {entryItem} from '../target';

export type WatchedView = 'diary' | 'insights';

export interface WatchedUrlState {
  view: WatchedView;
  year: number | null;
}

type DiaryItem =
  | {type: 'controls'; key: string}
  | {type: 'card'; key: string}
  | {type: 'insights'; key: string}
  | {type: 'empty'; key: string}
  | {type: 'header'; key: string; label: string}
  | {type: 'entry'; key: string; entry: DiaryEntry};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export const WATCHED_URL: UrlCodec<WatchedUrlState> = {
  keys: ['view', 'year', 'tab'],
  parse(params: UrlParams): WatchedUrlState {
    const view: WatchedView = first(params.view) === 'insights' || first(params.tab) === 'insights' ? 'insights' : 'diary';
    return {view, year: view === 'insights' ? parseInsightsYear(first(params.year)) : null};
  },
  serialize(state: WatchedUrlState) {
    const insights = state.view === 'insights';
    return {view: insights ? 'insights' : undefined, year: insights && state.year !== null ? String(state.year) : undefined, tab: undefined};
  },
};

const VIEW_OPTIONS = [
  {value: 'diary' as const, label: 'Diary'},
  {value: 'insights' as const, label: 'Insights'},
];

function selectEntries(entries: readonly DiaryEntry[]): readonly DiaryEntry[] {
  return entries;
}

export function diaryItems(entries: readonly DiaryEntry[], query: string, view: WatchedView): DiaryItem[] {
  const items: DiaryItem[] = [{type: 'controls', key: 'controls'}];
  if (view === 'insights') {
    items.push({type: 'insights', key: 'insights'});
    return items;
  }
  if (entries.length === 0) {
    items.push({type: 'empty', key: 'empty'});
    return items;
  }
  items.push({type: 'card', key: 'card'});
  const shown = filterDiary(entries, query);
  if (shown.length === 0) items.push({type: 'empty', key: 'no-match'});
  for (const group of groupDiary(shown)) {
    items.push({type: 'header', key: `header-${group.label}`, label: group.label});
    for (const entry of group.entries) items.push({type: 'entry', key: entry.id, entry});
  }
  return items;
}

export function DiaryScreen() {
  const theme = useTheme();
  const gutter = theme.layout.gutter[useWindowClass() ?? 'compact'];
  const url = useUrlState(WATCHED_URL);
  const entries = useDiary(selectEntries);
  const query = useLibraryQuery();
  const plus = usePlus();
  const access = insightsAccess(plus.status);
  const openMedia = useOpenMedia('library');
  const undo = useUndoSnackbar();
  const library = useLibrarySheets();
  const [actions, setActions] = useState<{open: boolean; entry: DiaryEntry} | null>(null);
  const items = useMemo(() => diaryItems(entries, query, url.state.view), [entries, query, url.state.view]);

  const remove = (entry: DiaryEntry) => {
    const removed = removeEntry(entry.id);
    if (removed !== null) undo(ENTRY_DELETED, () => restoreEntry(removed));
  };
  const quickActions = (entry: DiaryEntry): ActionSheetAction[] => [
    {icon: 'edit', label: 'Edit entry', onPress: () => library.openDiary({key: entry.key, snapshot: entry.snapshot}, entry.id)},
    {icon: 'open_in_new', label: 'Open title', onPress: () => openMedia(entryItem({key: entry.key, snapshot: entry.snapshot}))},
    {icon: 'delete', label: 'Delete entry', onPress: () => remove(entry), destructive: true},
  ];

  const renderItem = ({item}: {item: DiaryItem}) => {
    switch (item.type) {
      case 'controls':
        return (
          <View style={{paddingTop: theme.space.sm}}>
            <SegmentedButton
              value={url.state.view}
              options={VIEW_OPTIONS}
              onChange={(view) => url.commit({view, year: view === 'insights' ? url.state.year : null})}
              accessibilityLabel="Watched view"
            />
          </View>
        );
      case 'card':
        return <InsightsCard access={access} onOpenInsights={() => url.commit({view: 'insights', year: null})}/>;
      case 'insights':
        return <InsightsView access={access} year={url.state.year} onYearChange={(year) => url.commit({view: 'insights', year})}/>;
      case 'empty':
        return item.key === 'empty' ? (
          <EmptyState
            icon="check_circle"
            title="No watches logged yet"
            body="Mark titles as watched to build your diary."
            primary={{label: 'Find something to watch', href: '/'}}
          />
        ) : (
          <EmptyState icon="search" title="Nothing matches your search" size="section"/>
        );
      case 'header':
        return <Heading level={2} variant="titleMedium" style={{paddingTop: theme.space.md}}>{item.label}</Heading>;
      case 'entry':
        return (
          <DiaryRow
            entry={item.entry}
            onPress={() => library.openDiary({key: item.entry.key, snapshot: item.entry.snapshot}, item.entry.id)}
            onQuickActions={() => setActions({open: true, entry: item.entry})}
          />
        );
    }
  };

  return (
    <>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        initialNumToRender={16}
        contentContainerStyle={[styles.content, {paddingHorizontal: gutter, paddingBottom: theme.space.xl, gap: theme.space.md}]}
      />
      {actions === null ? null : (
        <ActionSheet open={actions.open} onClose={() => setActions({...actions, open: false})} title={actions.entry.snapshot.title} actions={quickActions(actions.entry)}/>
      )}
      {library.sheets}
    </>
  );
}

const styles = StyleSheet.create({
  content: {flexGrow: 1},
});
