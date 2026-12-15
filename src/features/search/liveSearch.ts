import {normalizeSearchUrlState} from '@/core/navigation/searchUrl';

export const LIVE_SEARCH_DELAY_MS = 300;

export type Cancel = () => void;

export interface LiveField {
  text: string;
  source: string | null;
  pending: readonly string[];
}

export function scheduleCommit(callback: () => void, delayMs: number): Cancel {
  const timer = setTimeout(callback, delayMs);
  return () => clearTimeout(timer);
}

export function urlQuery(text: string): string {
  return normalizeSearchUrlState({q: text}).q;
}

export function initialField(source: string | null): LiveField {
  return {text: source ?? '', source, pending: []};
}

export function reconcileField(field: LiveField, source: string | null): LiveField {
  if (source === field.source) return field;
  if (source === null) return {text: field.text, source, pending: []};
  const index = field.pending.indexOf(source);
  if (index >= 0) return {text: field.text, source, pending: field.pending.slice(index + 1)};
  return {text: source, source, pending: []};
}

export function markSent(field: LiveField, text: string): LiveField {
  const sent = urlQuery(text);
  if (sent === field.source && field.pending.length === 0) return field;
  return {...field, pending: [...field.pending.filter((value) => value !== sent), sent]};
}
