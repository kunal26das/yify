import {ApiError} from '@/core/api/errors';
import {MAX_TMDB_ID} from '@/core/domain/keys';

export type LegacyTarget =
  | {state: 'resolving'}
  | {state: 'resolved'; href: string}
  | {state: 'old-link'}
  | {state: 'error'; retry: () => void};

const V1_ID = /^[1-9]\d{0,9}$/;
const FINAL_STATUSES: ReadonlySet<number> = new Set([400, 404, 410]);

export function firstParam(value: string | string[] | undefined): string {
  return ((Array.isArray(value) ? value[0] : value) ?? '').trim();
}

export function parseV1Id(value: string | string[] | undefined): number | null {
  const raw = firstParam(value);
  if (!V1_ID.test(raw)) return null;
  const id = Number(raw);
  return id <= MAX_TMDB_ID ? id : null;
}

export function isFinalMiss(error: unknown): boolean {
  return error instanceof ApiError && FINAL_STATUSES.has(error.status);
}
