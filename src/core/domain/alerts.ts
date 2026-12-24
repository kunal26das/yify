import type {CatalogGenre, CatalogQuality} from './catalog';
import {isCatalogGenre, isCatalogQuality} from './catalog';

export interface AlertPreferences {
  dailyPicks: boolean;
  dailyHour: number;
  quality: CatalogQuality | null;
  minimumRating: number;
  genre: CatalogGenre | null;
  quietHours: boolean;
  quietStartHour: number;
  quietEndHour: number;
  perTitle: boolean;
}

export const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  dailyPicks: true,
  dailyHour: 19,
  quality: '2160p',
  minimumRating: 0,
  genre: null,
  quietHours: false,
  quietStartHour: 22,
  quietEndHour: 8,
  perTitle: false,
};

export const ALERT_FIELDS: readonly (keyof AlertPreferences)[] = [
  'dailyPicks', 'dailyHour', 'quality', 'minimumRating', 'genre', 'quietHours', 'quietStartHour', 'quietEndHour', 'perTitle',
];

export const MAX_ALERT_RATING = 10;

export function isAlertHour(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23;
}

export function isAlertRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_ALERT_RATING;
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

type AlertGuards = {readonly [K in keyof AlertPreferences]: (value: unknown) => value is AlertPreferences[K]};

const GUARDS: AlertGuards = {
  dailyPicks: isBoolean,
  dailyHour: isAlertHour,
  quality: (value): value is CatalogQuality | null => value === null || isCatalogQuality(value),
  minimumRating: isAlertRating,
  genre: (value): value is CatalogGenre | null => value === null || isCatalogGenre(value),
  quietHours: isBoolean,
  quietStartHour: isAlertHour,
  quietEndHour: isAlertHour,
  perTitle: isBoolean,
};

function assignField<K extends keyof AlertPreferences>(target: AlertPreferences, field: K, value: unknown): void {
  if (GUARDS[field](value)) target[field] = value;
}

export function decodeAlertPreferences(value: unknown): AlertPreferences | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const data = value as Record<string, unknown>;
  const preferences: AlertPreferences = {...DEFAULT_ALERT_PREFERENCES};
  for (const field of ALERT_FIELDS) assignField(preferences, field, data[field]);
  return preferences;
}

export function sameAlertPreferences(a: AlertPreferences, b: AlertPreferences): boolean {
  return ALERT_FIELDS.every((field) => Object.is(a[field], b[field]));
}
