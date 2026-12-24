import {subscribeForeground} from '@/core/platform/appState';

export function subscribeReturn(listener: () => void): () => void {
  return subscribeForeground((active) => {
    if (active) listener();
  });
}
