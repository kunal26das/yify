import {postResolve} from '@/core/api/endpoints';
import type {ResolveResponse} from '@/core/domain/api';
import {normalize as normalizeDiary} from '@/core/domain/sync/diary';
import {normalize as normalizeLists} from '@/core/domain/sync/lists';
import {normalize as normalizeRecent} from '@/core/domain/sync/recent';
import {normalize as normalizeWatchlist} from '@/core/domain/sync/watchlist';
import {subscribeForeground} from '@/core/platform/appState';
import {isOnline, subscribeOnline} from '@/core/platform/network';
import {track} from '@/core/platform/telemetry/events';
import {kv} from '@/core/storage/kv';
import {clock} from '../stores/clock';
import {diaryStore} from '../stores/diaryStore';
import {listsStore} from '../stores/listsStore';
import {recentStore} from '../stores/recentStore';
import {watchlistStore} from '../stores/watchlistStore';
import {runPhaseA, runV1Cleanup} from './migrateLocal';
import {migrationStore, resolutionsOf} from './migrationStore';
import type {LegacySections} from './resolveLegacy';
import {applyBatch, buildRequest, dueKeys, migrationResult, RESOLVE_BATCH_SIZE, retryUnresolved} from './resolveLegacy';

export const LEGACY_CHANGE_DELAY_MS = 2000;

let running: Promise<void> | null = null;
let rerun = false;
let started = false;
let changeTimer: ReturnType<typeof setTimeout> | null = null;

export function currentSections(): LegacySections {
  return {
    watchlist: watchlistStore.state(),
    diary: diaryStore.state(),
    lists: listsStore.state(),
    recent: recentStore.state(),
  };
}

export function rekeyLibrary(): void {
  const resolutions = resolutionsOf(migrationStore.get());
  if (resolutions.size === 0) return;
  watchlistStore.mutate((state) => normalizeWatchlist(state, resolutions));
  diaryStore.mutate((state) => normalizeDiary(state, resolutions));
  listsStore.mutate((state) => normalizeLists(state, resolutions));
  recentStore.mutate((state) => normalizeRecent(state, resolutions));
}

export function migrateLocalNow(): void {
  const now = clock.now();
  migrationStore.set((state) => runV1Cleanup(kv, runPhaseA(kv, state, resolutionsOf(state), now), now));
}

async function resolveOnce(): Promise<void> {
  let sent = 0;
  let succeeded = 0;
  let resolved = 0;
  let unmatched = 0;
  let failed = 0;
  while (isOnline()) {
    const sections = currentSections();
    const keys = dueKeys(sections, migrationStore.get(), clock.now()).slice(0, RESOLVE_BATCH_SIZE);
    if (keys.length === 0) break;
    sent += 1;
    let response: ResolveResponse | null = null;
    try {
      response = await postResolve(buildRequest(keys, sections));
      succeeded += 1;
    } catch {
      response = null;
    }
    const outcome = applyBatch(migrationStore.get(), keys, response, clock.now());
    migrationStore.set(() => outcome.state);
    resolved += outcome.resolved;
    unmatched += outcome.unresolved;
    failed += outcome.failed;
    if (outcome.resolved > 0) rekeyLibrary();
    if (response === null) break;
  }
  if (sent > 0) {
    track({name: 'library_migration', params: {resolved, unresolved: unmatched, result: migrationResult(sent, succeeded, failed + unmatched)}});
  }
}

export function runLegacyResolution(): Promise<void> {
  if (running !== null) {
    rerun = true;
    return running;
  }
  running = (async () => {
    do {
      rerun = false;
      await resolveOnce();
    } while (rerun);
  })().finally(() => {
    running = null;
  });
  return running;
}

function hasDueKeys(): boolean {
  return dueKeys(currentSections(), migrationStore.get(), clock.now()).length > 0;
}

function onLibraryChange(): void {
  if (changeTimer !== null) clearTimeout(changeTimer);
  changeTimer = setTimeout(() => {
    changeTimer = null;
    if (running === null && hasDueKeys()) void runLegacyResolution();
  }, LEGACY_CHANGE_DELAY_MS);
}

export function startLegacyRunner(): void {
  if (started) return;
  started = true;
  rekeyLibrary();
  subscribeForeground((active) => {
    if (active && hasDueKeys()) void runLegacyResolution();
  });
  subscribeOnline((online) => {
    if (online && hasDueKeys()) void runLegacyResolution();
  });
  for (const section of [watchlistStore, diaryStore, listsStore, recentStore]) section.store.subscribe(onLibraryChange);
  void runLegacyResolution();
}

export function retryLegacyNow(): void {
  migrationStore.set((state) => retryUnresolved(state, clock.now()));
  void runLegacyResolution();
}
