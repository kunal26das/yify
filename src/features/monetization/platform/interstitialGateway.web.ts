import type {InterstitialGateway} from '../ads/types';

export const interstitialGateway: InterstitialGateway = {
  supported: false,
  ensureInitialized: () => Promise.resolve(false),
  preload: () => undefined,
  loadedAt: () => null,
  present: () => Promise.resolve('failed'),
  discard: () => undefined,
  onLoadResult: () => () => undefined,
};
