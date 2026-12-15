import {useCanGoBack, useLocalSearchParams, useRouter} from 'expo-router';
import {useMemo, useState} from 'react';
import {View} from 'react-native';
import type {DiaryState} from '@/core/domain/library';
import type {EntryKey} from '@/core/domain/keys';
import {liveItems} from '@/core/domain/sync/lists';
import {staticPageTitle} from '@/core/config/seo';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import type {Revisioned} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import type {ActionSheetAction} from '@/core/ui/components/ActionSheet';
import {ActionSheet} from '@/core/ui/components/ActionSheet';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {PosterGrid} from '@/core/ui/components/PosterGrid';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {canShare, shareTarget} from '../actions';
import {ListNameSheet} from '../components/ListNameSheet';
import {removeList, renameList, restoreList, setListItem, useList} from '../public/lists';
import {diaryStore, watchedKeys} from '../stores/diaryStore';
import type {LibraryTarget} from '../target';
import {entryItem, targetOf} from '../target';
import {titleCount} from '../watchlistView';

export const LIST_DELETED = 'List deleted';
export const LISTS_HREF = '/library/lists';

export function removedFromList(name: string): string {
  return `Removed from ${name}`;
}

function selectWatched(record: Revisioned<DiaryState>): ReadonlySet<EntryKey> {
  return watchedKeys(record.state);
}

function paramId(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export function ListScreen() {
  const theme = useTheme();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const params = useLocalSearchParams<{id?: string | string[]}>();
  const id = paramId(params.id);
  const list = useList(id);
  const watched = useStore(diaryStore.store, selectWatched);
  const openMedia = useOpenMedia('library');
  const undo = useUndoSnackbar();
  const [renaming, setRenaming] = useState(false);
  const [actions, setActions] = useState<{open: boolean; target: LibraryTarget} | null>(null);
  const items = useMemo<MediaCardItem[]>(() => (list === null ? [] : liveItems(list).map((item) => entryItem({key: item.key, snapshot: item.snapshot}))), [list]);

  if (list === null) {
    return (
      <ScreenScaffold title="List" documentTitle={staticPageTitle('list')} topBar={<TopAppBar variant="small" title="List" back/>}>
        <EmptyState icon="playlist_add" title="This list isn't here" body="It may have been deleted on another device." primary={{label: 'Go to your lists', href: LISTS_HREF}}/>
      </ScreenScaffold>
    );
  }

  const leave = () => {
    if (canGoBack) router.back();
    else router.replace(LISTS_HREF);
  };
  const deleteList = () => {
    const removed = removeList(list.id);
    if (removed === null) return;
    leave();
    undo(LIST_DELETED, () => restoreList(removed));
  };
  const removeItem = (target: LibraryTarget) => {
    setListItem(list.id, target.key, target.snapshot, false);
    undo(removedFromList(list.name), () => setListItem(list.id, target.key, target.snapshot, true));
  };
  const quickActions = (target: LibraryTarget): ActionSheetAction[] => [
    {icon: 'delete', label: `Remove from ${list.name}`, onPress: () => removeItem(target), destructive: true},
    {icon: 'open_in_new', label: 'Open title', onPress: () => openMedia(entryItem(target))},
    ...(canShare(target) ? [{icon: 'share' as const, label: 'Share', onPress: () => void shareTarget(target)}] : []),
  ];

  return (
    <ScreenScaffold
      title={list.name}
      documentTitle={staticPageTitle('list')}
      topBar={(
        <TopAppBar
          variant="small"
          title={list.name}
          back
          overflow={[
            {icon: 'edit', label: 'Rename list', onPress: () => setRenaming(true)},
            {icon: 'delete', label: 'Delete list', onPress: deleteList},
          ]}
        />
      )}
    >
      <PosterGrid
        items={items}
        surface="library"
        status="ready"
        hasMore={false}
        loadingMore={false}
        onLoadMore={noop}
        onRetry={noop}
        onOpen={openMedia}
        header={items.length === 0 ? undefined : (
          <View style={{paddingTop: theme.space.sm}}>
            <Text variant="bodyMedium" color="onSurfaceVariant">{titleCount(items.length)}</Text>
          </View>
        )}
        empty={<EmptyState icon="playlist_add" title="This list is empty" body="Add titles from any title page with Add to list."/>}
        watchedKeys={watched}
        onQuickActions={(item) => setActions({open: true, target: targetOf(item)})}
      />
      {actions === null ? null : (
        <ActionSheet open={actions.open} onClose={() => setActions({...actions, open: false})} title={actions.target.snapshot.title} actions={quickActions(actions.target)}/>
      )}
      <ListNameSheet
        open={renaming}
        mode="rename"
        initialName={list.name}
        listId={list.id}
        onClose={() => setRenaming(false)}
        onSubmit={(name) => renameList(list.id, name).ok}
      />
    </ScreenScaffold>
  );
}

function noop(): void {
  return;
}
