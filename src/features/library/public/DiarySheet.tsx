import type {JSX} from 'react';
import {DiarySheet as DiaryEntrySheet} from '../components/DiarySheet';
import type {LibraryTarget} from '../target';

export type {LibraryTarget};

export function DiarySheet(props: {open: boolean; onClose: () => void; target: LibraryTarget; entryId?: string | null; startNew?: boolean}): JSX.Element | null {
  return <DiaryEntrySheet {...props}/>;
}
