import {onlineManager} from '@tanstack/react-query';
import {useSyncExternalStore} from 'react';

function subscribe(listener: () => void): () => void {
  return onlineManager.subscribe(() => listener());
}

function online(): boolean {
  return onlineManager.isOnline();
}

function serverOnline(): boolean {
  return true;
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, online, serverOnline);
}
