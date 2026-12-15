import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export interface AdPrivacyState {
  required: boolean;
}

const NOT_REQUIRED: AdPrivacyState = {required: false};

export const adPrivacy: Store<AdPrivacyState> = createStore<AdPrivacyState>({load: () => NOT_REQUIRED, serverState: NOT_REQUIRED});

export function setAdPrivacyRequired(required: boolean): void {
  adPrivacy.set((state) => (state.required === required ? state : {required}));
}
