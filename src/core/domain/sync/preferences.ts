import {decodeAlertPreferences} from '../alerts';
import {decodeCatalogFilters} from '../catalog';
import type {Accent, Preferences, PreferencesSectionState, PreferenceStamps, ThemePreference} from '../preferences';
import {DEFAULT_PREFERENCES} from '../preferences';
import type {MyServices, RegionCode} from '../providers';
import {asRecord, canonicalJson, readPayload} from './canonical';
import {clampStamp} from './clamp';
import {isStamp} from './stamps';

export const PREFERENCES_SCHEMA = 1;
export const PREFERENCES_BUDGET_BYTES = 8_000;
export const MAX_SERVICE_REGIONS = 250;
export const MAX_SERVICES_PER_REGION = 64;
export const MAX_SERVICES_JSON_LENGTH = 2800;

const REGION = /^[A-Z]{2}$/;
const MAX_PROVIDER_ID = 999999;
const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark'];
const ACCENTS: readonly Accent[] = ['default', 'accent1', 'accent2', 'accent3'];

export const PREFERENCE_FIELDS: readonly (keyof Preferences)[] = ['theme', 'accent', 'region', 'services', 'recentPaused', 'trailerCaptions', 'browseDefaults', 'alerts'];

export function zeroStamps(): PreferenceStamps {
  return {theme: 0, accent: 0, region: 0, services: 0, recentPaused: 0, trailerCaptions: 0, browseDefaults: 0, alerts: 0};
}

export function empty(): PreferencesSectionState {
  return {values: {...DEFAULT_PREFERENCES, services: {}}, stamps: zeroStamps()};
}

function isProviderId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_PROVIDER_ID;
}

export function decodeServices(value: unknown): MyServices | undefined {
  const data = asRecord(value);
  if (data === null) return undefined;
  const services: MyServices = {};
  for (const region of Object.keys(data).sort()) {
    const ids = data[region];
    if (!REGION.test(region) || !Array.isArray(ids)) return undefined;
    const unique = [...new Set(ids.filter(isProviderId))].slice(0, MAX_SERVICES_PER_REGION);
    if (unique.length > 0) services[region] = unique;
  }
  if (Object.keys(services).length > MAX_SERVICE_REGIONS) return undefined;
  return JSON.stringify(services).length > MAX_SERVICES_JSON_LENGTH ? undefined : services;
}

type Decoders = {readonly [K in keyof Preferences]: (value: unknown) => Preferences[K] | undefined};

const DECODERS: Decoders = {
  theme: (value) => (typeof value === 'string' && (THEMES as readonly string[]).includes(value) ? (value as ThemePreference) : undefined),
  accent: (value) => (typeof value === 'string' && (ACCENTS as readonly string[]).includes(value) ? (value as Accent) : value === undefined ? undefined : 'default'),
  region: (value): RegionCode | null | undefined => (value === null || (typeof value === 'string' && REGION.test(value)) ? value : undefined),
  services: decodeServices,
  recentPaused: (value) => (typeof value === 'boolean' ? value : undefined),
  trailerCaptions: (value) => (typeof value === 'boolean' ? value : undefined),
  browseDefaults: decodeCatalogFilters,
  alerts: decodeAlertPreferences,
};

function decodeField<K extends keyof Preferences>(field: K, values: Record<string, unknown>, stamps: Record<string, unknown>, target: PreferencesSectionState): void {
  const value = DECODERS[field](values[field]);
  if (value === undefined) return;
  target.values[field] = value;
  target.stamps[field] = isStamp(stamps[field]) ? stamps[field] : 0;
}

export function decodeState(value: unknown): PreferencesSectionState {
  const data = asRecord(value) ?? {};
  const state = empty();
  const values = asRecord(data.values) ?? {};
  const stamps = asRecord(data.stamps) ?? {};
  for (const field of PREFERENCE_FIELDS) decodeField(field, values, stamps, state);
  return state;
}

export function decode(payload: string): PreferencesSectionState | null {
  const data = readPayload(payload, PREFERENCES_SCHEMA);
  return data === null ? null : decodeState(data);
}

export function encode(state: PreferencesSectionState): string {
  return canonicalJson({stamps: state.stamps, v: PREFERENCES_SCHEMA, values: state.values});
}

export function same(a: PreferencesSectionState, b: PreferencesSectionState): boolean {
  return a === b || encode(a) === encode(b);
}

function takeField<K extends keyof Preferences>(field: K, from: PreferencesSectionState, target: PreferencesSectionState): void {
  target.values[field] = from.values[field];
  target.stamps[field] = from.stamps[field];
}

export function merge(local: PreferencesSectionState, remote: PreferencesSectionState): PreferencesSectionState {
  const merged: PreferencesSectionState = {values: {...local.values}, stamps: {...local.stamps}};
  for (const field of PREFERENCE_FIELDS) {
    if (remote.stamps[field] > local.stamps[field]) takeField(field, remote, merged);
  }
  return merged;
}

export function clamp(state: PreferencesSectionState, ceiling: number): PreferencesSectionState {
  const stamps = zeroStamps();
  for (const field of PREFERENCE_FIELDS) stamps[field] = clampStamp(state.stamps[field], ceiling);
  return {values: state.values, stamps};
}

export function normalize(state: PreferencesSectionState): PreferencesSectionState {
  return state;
}

export function latestStamp(state: PreferencesSectionState): number {
  return Math.max(0, ...PREFERENCE_FIELDS.map((field) => state.stamps[field]));
}
