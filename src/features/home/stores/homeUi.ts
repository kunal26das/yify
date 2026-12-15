import type {MediaType} from '@/core/domain/keys';
import {readValue, writeValue} from '@/core/storage/json';
import type {HomeUiState} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import type {Store} from '@/core/store/createStore';
import {createStore, useStore} from '@/core/store/createStore';

export const DEFAULT_HOME_UI: HomeUiState = {popular: 'movie'};

export const homeUiStore: Store<HomeUiState> = createStore<HomeUiState>({
  load: () => readValue(kv, KEYS.homeUi, CODECS.homeUi) ?? DEFAULT_HOME_UI,
  save: (state) => {
    writeValue(kv, KEYS.homeUi, CODECS.homeUi, state);
  },
  equals: (a, b) => a.popular === b.popular,
  serverState: DEFAULT_HOME_UI,
});

function selectPopular(state: HomeUiState): MediaType {
  return state.popular;
}

export function usePopularType(): MediaType {
  return useStore(homeUiStore, selectPopular);
}

export function setPopularType(popular: MediaType): void {
  homeUiStore.set((state) => ({...state, popular}));
}
