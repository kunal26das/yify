import type {JSX} from 'react';
import {AddToListSheet as ListPickerSheet} from '../components/AddToListSheet';
import type {LibraryTarget} from '../target';

export function AddToListSheet(props: {open: boolean; onClose: () => void; target: LibraryTarget}): JSX.Element | null {
  return <ListPickerSheet {...props}/>;
}
