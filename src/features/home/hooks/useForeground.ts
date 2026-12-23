import {useSyncExternalStore} from 'react';
import {isForeground, subscribeForeground} from '@/core/platform/appState';

function subscribe(listener: () => void): () => void {
  return subscribeForeground(() => listener());
}

function serverSnapshot(): boolean {
  return true;
}

export function useForeground(): boolean {
  return useSyncExternalStore(subscribe, isForeground, serverSnapshot);
}
