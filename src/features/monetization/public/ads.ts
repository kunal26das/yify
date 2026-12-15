import {useMemo} from 'react';
import {useStore} from '@/core/store/createStore';
import type {AdPrivacyState} from '../ads/adPrivacy';
import {adPrivacy} from '../ads/adPrivacy';
import {adsController} from '../ads/adsRuntime';

function selectRequired(state: AdPrivacyState): boolean {
  return state.required;
}

function showAdPrivacyOptions(): Promise<void> {
  return adsController().showPrivacyOptions();
}

export function startAds(): void {
  adsController().start();
}

export function reportTrailerState(state: 'requested' | 'playing' | 'stopped'): void {
  adsController().reportTrailerState(state);
}

export function useAdPrivacyOptions(): {required: boolean; show(): Promise<void>} {
  const required = useStore(adPrivacy, selectRequired);
  return useMemo(() => ({required, show: showAdPrivacyOptions}), [required]);
}
