import type {Preferences, PreferencesSectionState} from '@/core/domain/preferences';
import type {SyncedStoreAccess} from '@/core/domain/sync/types';
import {kv} from '@/core/storage/kv';
import {useStore} from '@/core/store/createStore';
import {trackPreferenceChange} from '../settingChanges';
import {createPreferencesStore} from '../stores/preferences';
import type {PreferencesRecord} from '../stores/preferences';

const preferences = createPreferencesStore({kv, onChange: trackPreferenceChange});

export function usePreferences<T>(select: (preferences: Preferences) => T, equals?: (a: T, b: T) => boolean): T {
  return useStore(preferences.store, (record: PreferencesRecord) => select(record.state.values), equals);
}

export function getPreferences(): Preferences {
  return preferences.get();
}

export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  preferences.set(key, value);
}

export function savePreference<K extends keyof Preferences>(key: K, value: Preferences[K]): boolean {
  return preferences.set(key, value);
}

export const preferencesSyncAccess: SyncedStoreAccess<PreferencesSectionState> = preferences.access;
