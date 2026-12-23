import type {AlertPreferences} from '@/core/domain/alerts';
import type {CatalogGenre, CatalogQuality} from '@/core/domain/catalog';
import {CATALOG_GENRES, CATALOG_QUALITIES, genreName, MAX_MINIMUM_RATING, QUALITY_LABELS} from '@/core/domain/catalog';

export type AlertChoiceField = 'dailyHour' | 'quality' | 'minimumRating' | 'genre' | 'quietStartHour' | 'quietEndHour';

export interface AlertChoice<T> {
  value: T;
  label: string;
}

export const ALERT_COPY = {
  master: 'Movie notifications',
  enableFailed: 'Could not enable alerts. Please try again.',
  allow: 'Allow notifications',
  retry: 'Retry alerts',
  dailyPicks: 'Daily picks',
  dailyPicksBody: 'One film a day from your watchlist or the catalogue.',
  dailyHour: 'Delivery time',
  quality: 'Quality',
  minimumRating: 'Minimum rating',
  genre: 'Genre',
  quietHours: 'Quiet hours',
  quietHoursBody: 'Keep alerts outside your quiet hours.',
  quietStartHour: 'Quiet from',
  quietEndHour: 'Quiet until',
  perTitle: 'One alert per title',
  perTitleBody: 'A separate notification for each new title instead of one summary.',
  off: 'Off',
  blocked: 'Blocked',
  on: 'On',
  all: 'All',
  anyRating: 'Any',
} as const;

export const FILTER_FIELDS: readonly AlertChoiceField[] = ['quality', 'minimumRating', 'genre'];
export const QUIET_FIELDS: readonly AlertChoiceField[] = ['quietStartHour', 'quietEndHour'];
export const CHOICE_FIELDS: readonly AlertChoiceField[] = ['dailyHour', ...FILTER_FIELDS, ...QUIET_FIELDS];

export function hourLabel(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour < 12) return `${hour} AM`;
  return hour === 12 ? '12 PM' : `${hour - 12} PM`;
}

export const HOUR_CHOICES: readonly AlertChoice<number>[] = Array.from({length: 24}, (_, hour) => ({value: hour, label: hourLabel(hour)}));
export const QUALITY_CHOICES: readonly AlertChoice<CatalogQuality | null>[] = [
  {value: null, label: ALERT_COPY.all},
  ...CATALOG_QUALITIES.map((value) => ({value, label: QUALITY_LABELS[value]})),
];
export const GENRE_CHOICES: readonly AlertChoice<CatalogGenre | null>[] = [
  {value: null, label: ALERT_COPY.all},
  ...CATALOG_GENRES.map((genre) => ({value: genre.slug, label: genre.name})),
];
export const RATING_CHOICES: readonly AlertChoice<number>[] = [
  {value: 0, label: ALERT_COPY.anyRating},
  ...Array.from({length: MAX_MINIMUM_RATING}, (_, index) => ({value: index + 1, label: `${index + 1}+`})),
];

export function ratingLabel(rating: number): string {
  return rating > 0 ? `${rating}+` : ALERT_COPY.anyRating;
}

export function choiceLabel(field: AlertChoiceField, preferences: AlertPreferences): string {
  if (field === 'quality') return preferences.quality === null ? ALERT_COPY.all : QUALITY_LABELS[preferences.quality];
  if (field === 'genre') return preferences.genre === null ? ALERT_COPY.all : genreName(preferences.genre);
  if (field === 'minimumRating') return ratingLabel(preferences.minimumRating);
  return hourLabel(preferences[field]);
}

export function alertsSummary(enabled: boolean, blocked: boolean, preferences: AlertPreferences): string {
  if (!enabled) return ALERT_COPY.off;
  if (blocked) return ALERT_COPY.blocked;
  if (preferences.dailyPicks) return `Daily · ${hourLabel(preferences.dailyHour)}`;
  return preferences.quality === null ? ALERT_COPY.on : `${ALERT_COPY.on} · ${QUALITY_LABELS[preferences.quality]}`;
}
