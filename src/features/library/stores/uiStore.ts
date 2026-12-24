import {readValue, writeValue} from '@/core/storage/json';
import type {LibraryUiState} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import {createStore} from '@/core/store/createStore';

export interface LibrarySearchState {
  open: boolean;
  query: string;
}

const CLOSED: LibrarySearchState = {open: false, query: ''};
const VISIBLE: LibraryUiState = {signInRowHidden: false};

export const librarySearchStore = createStore<LibrarySearchState>({load: () => CLOSED, serverState: CLOSED});

export const libraryUiStore = createStore<LibraryUiState>({
  load: () => readValue(kv, KEYS.libraryUi, CODECS.libraryUi) ?? VISIBLE,
  save: (state) => {
    writeValue(kv, KEYS.libraryUi, CODECS.libraryUi, state);
  },
  serverState: VISIBLE,
});

export function toggleLibrarySearch(): void {
  librarySearchStore.set((state) => (state.open ? CLOSED : {open: true, query: state.query}));
}

export function setLibraryQuery(query: string): void {
  librarySearchStore.set((state) => (state.query === query ? state : {...state, query}));
}

export function hideSignInRow(): void {
  libraryUiStore.set((state) => (state.signInRowHidden ? state : {signInRowHidden: true}));
}
