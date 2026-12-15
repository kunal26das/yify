import {KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {TitleOpenSource} from './adPolicy';
import {SESSION_IDLE_RESET_MS} from './adPolicy';

export interface AdSessionSnapshot {
  openOrdinal: number;
  lastAdOrdinal: number | null;
}

export interface AdSession {
  snapshot(): AdSessionSnapshot;
  recordTitleOpen(source: TitleOpenSource): number;
  markAdShown(openOrdinal: number): void;
  lastShownAt(): number | null;
  foregroundChanged(active: boolean): void;
  reset(): void;
}

export interface AdSessionDeps {
  storage: KeyValueStore;
  now(): number;
}

function parseShownAt(text: string | undefined): number | null {
  if (text === undefined || !/^\d{1,16}$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

export function createAdSession(deps: AdSessionDeps): AdSession {
  let state: AdSessionSnapshot = {openOrdinal: 0, lastAdOrdinal: null};
  let backgroundedAt: number | null = null;

  function writeShownAt(at: number): void {
    deps.storage.setString(KEYS.adsLastShownAt, String(Math.max(0, Math.round(at))));
  }

  return {
    snapshot: () => state,
    recordTitleOpen(source) {
      if (source === 'tap') state = {...state, openOrdinal: state.openOrdinal + 1};
      return state.openOrdinal;
    },
    markAdShown(openOrdinal) {
      state = {...state, lastAdOrdinal: openOrdinal};
      writeShownAt(deps.now());
    },
    lastShownAt() {
      const stored = parseShownAt(deps.storage.getString(KEYS.adsLastShownAt));
      if (stored === null) return null;
      const now = deps.now();
      if (stored <= now) return stored;
      writeShownAt(now);
      return now;
    },
    foregroundChanged(active) {
      const now = deps.now();
      if (!active) {
        backgroundedAt ??= now;
        return;
      }
      if (backgroundedAt !== null && now - backgroundedAt >= SESSION_IDLE_RESET_MS) state = {openOrdinal: 0, lastAdOrdinal: null};
      backgroundedAt = null;
    },
    reset() {
      state = {openOrdinal: 0, lastAdOrdinal: null};
      backgroundedAt = null;
    },
  };
}
