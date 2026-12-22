import {useState} from 'react';
import type {UserList} from '@/core/domain/library';
import {LIMITS} from '@/core/domain/library';
import {Button} from '@/core/ui/components/Button';
import {Sheet} from '@/core/ui/components/Sheet';
import {TextField} from '@/core/ui/components/TextField';
import {useLists} from '../public/lists';

export interface ListNameSheetProps {
  open: boolean;
  mode: 'create' | 'rename';
  initialName?: string;
  listId?: string | null;
  onClose: () => void;
  onSubmit: (name: string) => boolean;
}

export const LIST_NAME_LABEL = 'List name';

export function duplicateListError(name: string): string {
  return `You already have a list called “${name}”.`;
}

export function findDuplicate(lists: readonly UserList[], name: string, exceptId: string | null): UserList | null {
  const folded = name.trim().toLowerCase();
  if (folded.length === 0) return null;
  return lists.find((list) => list.id !== exceptId && list.name.trim().toLowerCase() === folded) ?? null;
}

function selectLists(lists: readonly UserList[]): readonly UserList[] {
  return lists;
}

export function ListNameSheet({open, mode, initialName = '', listId = null, onClose, onSubmit}: ListNameSheetProps) {
  const lists = useLists(selectLists);
  const [name, setName] = useState(initialName);
  const [openedWith, setOpenedWith] = useState({open, initialName});

  if (openedWith.open !== open || openedWith.initialName !== initialName) {
    setOpenedWith({open, initialName});
    if (open) setName(initialName);
  }

  const trimmed = name.trim();
  const duplicate = findDuplicate(lists, trimmed, listId);
  const unchanged = mode === 'rename' && trimmed === initialName.trim();
  const disabled = trimmed.length === 0 || duplicate !== null || unchanged;
  const submit = () => {
    if (disabled) return;
    if (onSubmit(trimmed)) onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={mode === 'create' ? 'New list' : 'Rename list'}
      footer={(
        <>
          <Button label="Cancel" variant="text" onPress={onClose}/>
          <Button label={mode === 'create' ? 'Create' : 'Save'} disabled={disabled} onPress={submit}/>
        </>
      )}
    >
      <TextField
        label={LIST_NAME_LABEL}
        value={name}
        onChangeText={setName}
        maxLength={LIMITS.listName}
        autoFocus
        error={duplicate === null ? null : duplicateListError(duplicate.name)}
      />
    </Sheet>
  );
}
