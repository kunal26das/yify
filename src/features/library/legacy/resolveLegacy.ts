import type {ResolvedTitle, ResolveRequest, ResolveResponse, V1Candidate} from '@/core/domain/api';
import type {LegacyKey} from '@/core/domain/keys';
import {diaryLegacyKeys, listsLegacyKeys, recentLegacyKeys, watchlistLegacyKeys} from '@/core/domain/legacy/rekey';
import type {DiaryState, ListsState, RecentState, TitleSnapshot, WatchlistState} from '@/core/domain/library';
import {UNAVAILABLE_TITLE} from '@/core/domain/sync/snapshot';
import type {LegacyResolution, MigrationState, UnresolvedLegacy} from '@/core/storage/keys';

export const RESOLVE_BATCH_SIZE = 12;
const HOUR_MS = 60 * 60 * 1000;
export const RESOLVE_BACKOFF_MS: readonly number[] = [HOUR_MS, 6 * HOUR_MS, 24 * HOUR_MS, 72 * HOUR_MS, 7 * 24 * HOUR_MS];

export interface LegacySections {
  watchlist: WatchlistState;
  diary: DiaryState;
  lists: ListsState;
  recent: RecentState;
}

export interface BatchOutcome {
  state: MigrationState;
  resolved: number;
  unresolved: number;
  failed: number;
}

export interface LegacyStatus {
  unresolved: number;
  pending: number;
}

export function backoffDelay(attempts: number): number {
  return RESOLVE_BACKOFF_MS[Math.min(Math.max(attempts, 1), RESOLVE_BACKOFF_MS.length) - 1];
}

export function presentLegacyKeys(sections: LegacySections): LegacyKey[] {
  const keys = new Set<LegacyKey>([
    ...watchlistLegacyKeys(sections.watchlist),
    ...diaryLegacyKeys(sections.diary),
    ...listsLegacyKeys(sections.lists),
    ...recentLegacyKeys(sections.recent),
  ]);
  return [...keys].sort();
}

function isUnresolved(resolution: LegacyResolution | undefined): resolution is UnresolvedLegacy {
  return resolution !== undefined && 'unresolved' in resolution;
}

export function isDue(resolution: LegacyResolution | undefined, now: number): boolean {
  if (resolution === undefined) return true;
  return isUnresolved(resolution) && !resolution.final && resolution.nextAttemptAt <= now;
}

export function dueKeys(sections: LegacySections, migration: MigrationState, now: number): LegacyKey[] {
  return presentLegacyKeys(sections).filter((key) => isDue(migration.resolutions[key], now));
}

function snapshotsFor(sections: LegacySections, key: LegacyKey): TitleSnapshot[] {
  const found: TitleSnapshot[] = [];
  const watch = sections.watchlist.entries[key];
  if (watch !== undefined) found.push(watch.snapshot);
  for (const entry of Object.values(sections.diary.entries)) if (entry.key === key && entry.deletedAt === 0) found.push(entry.snapshot);
  for (const list of Object.values(sections.lists.lists)) {
    const item = list.items[key];
    if (item !== undefined) found.push(item.snapshot);
  }
  const seen = sections.recent.entries[key];
  if (seen !== undefined) found.push(seen.snapshot);
  return found;
}

export function candidateFor(sections: LegacySections, id: number, key: LegacyKey): V1Candidate {
  const snapshot = snapshotsFor(sections, key).find((item) => item.title !== UNAVAILABLE_TITLE && item.title.trim().length > 0);
  return {id, title: snapshot?.title ?? null, year: snapshot?.year ?? null};
}

export function buildRequest(keys: readonly LegacyKey[], sections: LegacySections): ResolveRequest {
  const request: ResolveRequest = {imdb: [], v1: []};
  for (const key of keys) {
    if (key.startsWith('imdb:')) request.imdb.push(key.slice(5));
    else request.v1.push(candidateFor(sections, Number(key.slice(3)), key));
  }
  return request;
}

function lookup(response: ResolveResponse, key: LegacyKey): ResolvedTitle | null | undefined {
  const table: Record<string, ResolvedTitle | null> = key.startsWith('imdb:') ? response.imdb : response.v1;
  const id = key.startsWith('imdb:') ? key.slice(5) : key.slice(3);
  return Object.hasOwn(table, id) ? table[id] : undefined;
}

function failedIn(response: ResolveResponse, key: LegacyKey): boolean {
  if (key.startsWith('imdb:')) return response.failed.imdb.includes(key.slice(5));
  return response.failed.v1.includes(Number(key.slice(3)));
}

function attemptsOf(resolution: LegacyResolution | undefined): number {
  return isUnresolved(resolution) ? resolution.attempts : 0;
}

export function applyBatch(migration: MigrationState, keys: readonly LegacyKey[], response: ResolveResponse | null, now: number): BatchOutcome {
  const resolutions = {...migration.resolutions};
  let resolved = 0;
  let unresolved = 0;
  let failed = 0;
  for (const key of keys) {
    const previous = resolutions[key];
    const answer = response === null || failedIn(response, key) ? undefined : lookup(response, key);
    if (answer !== undefined && answer !== null) {
      resolutions[key] = answer;
      resolved += 1;
    } else if (answer === null) {
      resolutions[key] = {unresolved: true, attempts: attemptsOf(previous) + 1, nextAttemptAt: now, final: true};
      unresolved += 1;
    } else {
      const attempts = attemptsOf(previous) + 1;
      resolutions[key] = {unresolved: true, attempts, nextAttemptAt: now + backoffDelay(attempts), final: false};
      failed += 1;
    }
  }
  return {state: {...migration, resolutions}, resolved, unresolved, failed};
}

export function retryUnresolved(migration: MigrationState, now: number): MigrationState {
  let changed = false;
  const resolutions = {...migration.resolutions};
  for (const [key, resolution] of Object.entries(migration.resolutions) as [LegacyKey, LegacyResolution | undefined][]) {
    if (!isUnresolved(resolution)) continue;
    resolutions[key] = {...resolution, final: false, nextAttemptAt: now};
    changed = true;
  }
  return changed ? {...migration, resolutions} : migration;
}

export function legacyStatus(sections: LegacySections, migration: MigrationState): LegacyStatus {
  let unresolved = 0;
  let pending = 0;
  for (const key of presentLegacyKeys(sections)) {
    const resolution = migration.resolutions[key];
    if (resolution === undefined) pending += 1;
    else if (isUnresolved(resolution)) {
      if (resolution.final) unresolved += 1;
      else pending += 1;
    }
  }
  return {unresolved, pending};
}

export function migrationResult(sentBatches: number, okBatches: number, failed: number): 'ok' | 'partial' | 'failed' {
  if (okBatches === 0) return 'failed';
  return okBatches < sentBatches || failed > 0 ? 'partial' : 'ok';
}
