import type {AlertPreferences} from '@/core/domain/alerts';
import type {AlertKindParam, AnalyticsEvent, SettingName} from '@/core/platform/telemetry/events';
import {contentId, track} from '@/core/platform/telemetry/events';
import type {AlertKind, AlertTarget} from './target';

const PREFERENCE_SETTINGS: Readonly<Record<keyof AlertPreferences, SettingName>> = {
  dailyPicks: 'notifications_daily_picks',
  dailyHour: 'notifications_daily_hour',
  quality: 'notifications_quality',
  minimumRating: 'notifications_minimum_rating',
  genre: 'notifications_genre',
  quietHours: 'notifications_quiet_hours',
  quietStartHour: 'notifications_quiet_start',
  quietEndHour: 'notifications_quiet_end',
  perTitle: 'notifications_per_title',
};

const KIND_PARAMS: Readonly<Record<AlertKind, AlertKindParam>> = {
  'daily-pick': 'daily_pick',
  'new-release': 'new_release',
  availability: 'availability',
};

export function alertSettingValue(value: boolean | number | string | null): string {
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (value === null) return 'any';
  return String(value);
}

export function trackAlertsSwitch(enabled: boolean): void {
  track({name: 'setting_change', params: {setting: 'notifications', value: alertSettingValue(enabled)}});
}

export function trackAlertPreference<K extends keyof AlertPreferences>(key: K, value: AlertPreferences[K]): void {
  track({name: 'setting_change', params: {setting: PREFERENCE_SETTINGS[key], value: alertSettingValue(value)}});
}

export function alertOpenEvent(target: AlertTarget): AnalyticsEvent {
  const kind = KIND_PARAMS[target.kind];
  if ('movieId' in target) return {name: 'alert_open', params: {alert_kind: kind, content_id: contentId('movie', target.movieId)}};
  return {name: 'alert_open', params: {alert_kind: kind}};
}
