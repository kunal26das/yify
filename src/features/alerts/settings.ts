import type {AlertPreferences} from '@/core/domain/alerts';
import {DEFAULT_ALERT_PREFERENCES} from '@/core/domain/alerts';
import {parseV1NotificationsEnabled, parseV1Notify} from '@/core/domain/legacy/v1Formats';
import {readValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import {V1_KEYS} from '@/core/storage/legacyV1';

export interface AlertSettings {
  enabled: boolean;
  preferences: AlertPreferences;
}

export const ALERTS_ENABLED_BY_DEFAULT = true;

function parseJson(raw: string | undefined): unknown {
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function readAlertsEnabled(store: KeyValueStore): boolean {
  const stored = readValue(store, KEYS.alerts, CODECS.alerts);
  if (stored !== null) return stored.enabled;
  return parseV1NotificationsEnabled(store.getString(V1_KEYS.notifications)) ?? ALERTS_ENABLED_BY_DEFAULT;
}

export function readAlertPreferences(store: KeyValueStore): AlertPreferences {
  const stored = readValue(store, KEYS.prefs, CODECS.prefs);
  if (stored !== null) return stored.values.alerts;
  return parseV1Notify(parseJson(store.getString(V1_KEYS.notify))) ?? DEFAULT_ALERT_PREFERENCES;
}

export function readAlertSettings(store: KeyValueStore): AlertSettings {
  return {enabled: readAlertsEnabled(store), preferences: readAlertPreferences(store)};
}

export function alertSettingsSignature(settings: AlertSettings): string {
  return JSON.stringify({enabled: settings.enabled, ...settings.preferences});
}
