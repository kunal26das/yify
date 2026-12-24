import {useState} from 'react';
import {View} from 'react-native';
import type {EntryKey} from '@/core/domain/keys';
import {titleKeyType} from '@/core/domain/keys';
import type {UserList} from '@/core/domain/library';
import {track} from '@/core/platform/telemetry/events';
import {Button} from '@/core/ui/components/Button';
import {ListItem} from '@/core/ui/components/ListItem';
import {Sheet} from '@/core/ui/components/Sheet';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {useTheme} from '@/core/ui/theme/useTheme';
import {usePlus} from '@/features/monetization/public/plus';
import {useNewListGate} from '../actions';
import {createList, setListItem, useLists} from '../public/lists';
import type {LibraryTarget} from '../target';
import {ListNameSheet} from './ListNameSheet';

export interface AddToListSheetProps {
  open: boolean;
  onClose: () => void;
  target: LibraryTarget;
}

export const ADD_TO_LIST_TITLE = 'Add to list';
export const LISTS_UPDATED = 'Lists updated';

export function addedToList(name: string): string {
  return `Added to ${name}`;
}

export function closingMessage(added: readonly string[], changed: boolean): string | null {
  if (added.length === 1) return addedToList(added[0]);
  return changed ? LISTS_UPDATED : null;
}

function selectLists(lists: readonly UserList[]): readonly UserList[] {
  return lists;
}

export function includedIn(lists: readonly UserList[], key: EntryKey): ReadonlySet<string> {
  return new Set(lists.filter((list) => list.items[key]?.value === true).map((list) => list.id));
}

export function AddToListSheet({open, onClose, target}: AddToListSheetProps) {
  const theme = useTheme();
  const lists = useLists(selectLists);
  const plus = usePlus();
  const gate = useNewListGate();
  const [naming, setNaming] = useState(false);
  const [session, setSession] = useState(() => ({open, initial: includedIn(lists, target.key)}));

  if (session.open !== open) setSession({open, initial: open ? includedIn(lists, target.key) : session.initial});

  const toggle = (list: UserList, include: boolean) => {
    setListItem(list.id, target.key, target.snapshot, include);
    if (include) track({name: 'list_item_add', params: {content_type: titleKeyType(target.key)}});
  };
  const close = () => {
    const now = includedIn(lists, target.key);
    const added = lists.filter((list) => now.has(list.id) && !session.initial.has(list.id)).map((list) => list.name);
    const changed = added.length > 0 || [...session.initial].some((id) => !now.has(id));
    setSession({open, initial: now});
    onClose();
    const message = closingMessage(added, changed);
    if (message !== null) showSnackbar({message});
  };
  const create = (name: string): boolean => {
    const result = createList(name);
    if (!result.ok) return false;
    track({name: 'list_create', params: {list_count: lists.length + 1, plus: plus.status === 'plus' ? 1 : 0}});
    toggle(result.list, true);
    return true;
  };

  return (
    <>
      <Sheet open={open && !naming} onClose={close} title={ADD_TO_LIST_TITLE} footer={<Button label="Done" onPress={close}/>}>
        <View role="list" style={{marginHorizontal: -theme.space.xl}}>
          <View role="listitem">
            <ListItem headline="New list" leading={{kind: 'icon', icon: 'add'}} onPress={() => gate(() => setNaming(true))}/>
          </View>
          {lists.map((list) => {
            const checked = list.items[target.key]?.value === true;
            return (
              <View role="listitem" key={list.id}>
                <ListItem headline={list.name} trailing={{kind: 'check', checked}} onPress={() => toggle(list, !checked)}/>
              </View>
            );
          })}
        </View>
      </Sheet>
      <ListNameSheet open={open && naming} mode="create" onClose={() => setNaming(false)} onSubmit={create}/>
    </>
  );
}
