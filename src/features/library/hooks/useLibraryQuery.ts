import {useStore} from '@/core/store/createStore';
import type {LibrarySearchState} from '../stores/uiStore';
import {librarySearchStore} from '../stores/uiStore';

function selectQuery(state: LibrarySearchState): string {
  return state.open ? state.query : '';
}

export function useLibraryQuery(): string {
  return useStore(librarySearchStore, selectQuery);
}
