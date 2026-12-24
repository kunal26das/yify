import {useMemo, useState} from 'react';
import {FlatList, StyleSheet, View} from 'react-native';
import type {UserList} from '@/core/domain/library';
import {liveItems} from '@/core/domain/sync/lists';
import {listHref} from '@/core/navigation/hrefs';
import {track} from '@/core/platform/telemetry/events';
import {Button} from '@/core/ui/components/Button';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ListItem} from '@/core/ui/components/ListItem';
import {Text} from '@/core/ui/components/Text';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {FREE_CUSTOM_LIST_LIMIT} from '@/features/monetization/public/types';
import {usePlus} from '@/features/monetization/public/plus';
import {useNewListGate} from '../actions';
import {ListNameSheet} from '../components/ListNameSheet';
import {useLibraryQuery} from '../hooks/useLibraryQuery';
import {createList, useLists} from '../public/lists';
import {matchesQuery} from '../textSearch';
import {titleCount} from '../watchlistView';

export const NEW_LIST = 'New list';

type ListsItem =
  | {type: 'header'; key: string}
  | {type: 'empty'; key: string}
  | {type: 'list'; key: string; list: UserList; count: number; poster: string | null};

export function freeListsUsed(used: number): string {
  return `${Math.min(used, FREE_CUSTOM_LIST_LIMIT)} of ${FREE_CUSTOM_LIST_LIMIT} free lists`;
}

function selectLists(lists: readonly UserList[]): readonly UserList[] {
  return lists;
}

export function listsItems(lists: readonly UserList[], query: string): ListsItem[] {
  const items: ListsItem[] = [{type: 'header', key: 'header'}];
  const shown = lists.filter((list) => matchesQuery(list.name, query));
  if (shown.length === 0) items.push({type: 'empty', key: lists.length === 0 ? 'empty' : 'no-match'});
  for (const list of shown) {
    const live = liveItems(list);
    items.push({type: 'list', key: list.id, list, count: live.length, poster: live.find((item) => item.snapshot.posterPath !== null)?.snapshot.posterPath ?? null});
  }
  return items;
}

export function ListsScreen() {
  const theme = useTheme();
  const gutter = theme.layout.gutter[useWindowClass() ?? 'compact'];
  const lists = useLists(selectLists);
  const query = useLibraryQuery();
  const plus = usePlus();
  const gate = useNewListGate();
  const [naming, setNaming] = useState(false);
  const items = useMemo(() => listsItems(lists, query), [lists, query]);
  const startNewList = () => gate(() => setNaming(true));
  const create = (name: string): boolean => {
    const result = createList(name);
    if (!result.ok) return false;
    track({name: 'list_create', params: {list_count: lists.length + 1, plus: plus.status === 'plus' ? 1 : 0}});
    return true;
  };

  const renderItem = ({item}: {item: ListsItem}) => {
    if (item.type === 'header') {
      return (
        <View style={[styles.header, {gap: theme.space.md, paddingTop: theme.space.md, paddingBottom: theme.space.sm}]}>
          <Button label={NEW_LIST} variant="tonal" icon="add" onPress={startNewList}/>
          {plus.status === 'plus' ? null : <Text variant="bodySmall" color="onSurfaceVariant">{freeListsUsed(lists.length)}</Text>}
        </View>
      );
    }
    if (item.type === 'empty') {
      return item.key === 'empty' ? (
        <EmptyState
          icon="playlist_add"
          title="No lists yet"
          body="Group titles your way: date night, comfort shows, best of 2026."
          primary={{label: NEW_LIST, onPress: startNewList}}
        />
      ) : (
        <EmptyState icon="search" title="Nothing matches your search" size="section"/>
      );
    }
    return (
      <View style={{marginHorizontal: -theme.space.lg}}>
        <ListItem
          headline={item.list.name}
          supporting={titleCount(item.count)}
          leading={{kind: 'artwork', artworkKind: 'poster', path: item.poster, alt: ''}}
          trailing={{kind: 'chevron'}}
          href={listHref(item.list.id)}
        />
      </View>
    );
  };

  return (
    <>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        contentContainerStyle={[styles.content, {paddingHorizontal: gutter, paddingBottom: theme.space.xl}]}
      />
      <ListNameSheet open={naming} mode="create" onClose={() => setNaming(false)} onSubmit={create}/>
    </>
  );
}

const styles = StyleSheet.create({
  content: {flexGrow: 1},
  header: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap'},
});
