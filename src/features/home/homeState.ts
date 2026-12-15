import type {HomeNoticeKind} from './copy';

export type HomePage = 'content' | 'loading' | 'error' | 'offline';

export interface HomeQuerySignals {
  hasData: boolean;
  fromSnapshot: boolean;
  failed: boolean;
  paused: boolean;
  online: boolean;
}

export function homePage(signals: HomeQuerySignals): HomePage {
  if (signals.hasData) return 'content';
  if (!signals.online || signals.paused) return 'offline';
  if (signals.failed) return 'error';
  return 'loading';
}

export function homeNoticeKind(signals: HomeQuerySignals): HomeNoticeKind | null {
  if (!signals.hasData || !signals.fromSnapshot) return null;
  if (!signals.online || signals.paused) return 'offline';
  if (signals.failed) return 'outage';
  return null;
}

export function refreshFailed(signals: HomeQuerySignals): boolean {
  return signals.hasData && !signals.fromSnapshot && signals.failed && signals.online && !signals.paused;
}
