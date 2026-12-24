import {useEffect, useRef} from 'react';
import type {TitleKey} from '@/core/domain/keys';
import type {Preferences} from '@/core/domain/preferences';
import type {TitleSummary} from '@/core/domain/title';
import {recordView} from '@/features/library/public/recent';
import {usePreferences} from '@/features/settings/public/preferences';
import {snapshotOf} from '../titleModel';

function selectRecentPaused(preferences: Preferences): boolean {
  return preferences.recentPaused;
}

export function useRecordView(key: TitleKey, header: TitleSummary | null): void {
  const paused = usePreferences(selectRecentPaused);
  const recorded = useRef<TitleKey | null>(null);
  useEffect(() => {
    if (header === null || paused || recorded.current === key) return;
    recorded.current = key;
    recordView(key, snapshotOf(header));
  }, [key, header, paused]);
}
