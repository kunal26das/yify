import type {Preferences} from '@/core/domain/preferences';
import type {SettingName} from '@/core/platform/telemetry/events';
import {track} from '@/core/platform/telemetry/events';

const TRACKED: Readonly<Partial<Record<keyof Preferences, SettingName>>> = {
  theme: 'theme',
  accent: 'accent',
  region: 'region',
  trailerCaptions: 'trailer_captions',
};

export function settingValue<K extends keyof Preferences>(key: K, value: Preferences[K]): string {
  if (key === 'region') return typeof value === 'string' ? value : 'auto';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  return String(value);
}

export function trackPreferenceChange<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  const setting = TRACKED[key];
  if (setting === undefined) return;
  track({name: 'setting_change', params: {setting, value: settingValue(key, value)}});
}

export function trackSettingChange(setting: SettingName, value: string): void {
  track({name: 'setting_change', params: {setting, value}});
}
