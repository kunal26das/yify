import {fetchCatalogList} from '@/core/api/endpoints';
import type {CatalogQuality} from '@/core/domain/catalog';
import {DEFAULT_CATALOG_FILTERS} from '@/core/domain/catalog';
import {reportOperation} from '@/core/platform/telemetry/operations';
import {kv} from '@/core/storage/kv';
import {ALERT_KEY_PREFIXES} from '@/core/storage/legacyV1';
import type {AlertCoordinator} from './coordinator';
import {createAlertCoordinator} from './coordinator';
import {readWatchedIds, readWatchlistMovies} from './library';
import type {AlertMovie} from './newMovies';
import {alertMoviesFrom} from './newMovies';
import {alertDelivery, bindAlertLifecycle, sendAlertSettings, syncAlertRegistration} from './platform/notifications';
import type {AlertSettings} from './settings';
import {alertSettingsSignature, readAlertSettings} from './settings';
import {prefixedStore} from './store';

let coordinator: AlertCoordinator | null = null;
let signature: string | null = null;

export async function fetchNewestMovies(quality: CatalogQuality | null): Promise<AlertMovie[]> {
  const response = await fetchCatalogList({...DEFAULT_CATALOG_FILTERS, quality}, 1);
  return alertMoviesFrom(response.results);
}

export function currentAlertSettings(): AlertSettings {
  return readAlertSettings(kv);
}

export function alertCoordinator(): AlertCoordinator {
  coordinator ??= createAlertCoordinator({
    store: prefixedStore(kv, ALERT_KEY_PREFIXES.seen),
    delivery: alertDelivery,
    settings: currentAlertSettings,
    fetchMovies: fetchNewestMovies,
    watchlist: () => readWatchlistMovies(kv),
    watched: () => readWatchedIds(kv),
  });
  return coordinator;
}

export function reportAlertFailure(error: unknown): void {
  reportOperation('alerts.refresh', 'unknown', {error});
}

function refresh(active: boolean): void {
  void alertCoordinator().refresh(active).catch(reportAlertFailure);
}

function invalidate(): void {
  const current = alertCoordinator();
  current.invalidate();
  void current.refresh().catch(reportAlertFailure);
}

function sync(): void {
  void syncAlertRegistration().catch(reportAlertFailure);
}

export function refreshAlertContent(): void {
  invalidate();
}

export function publishAlertSettings(settings: AlertSettings = currentAlertSettings()): void {
  if (!sendAlertSettings(settings)) return;
  const next = alertSettingsSignature(settings);
  if (next === signature) return;
  signature = next;
  invalidate();
  sync();
}

export async function registerAlerts(): Promise<void> {
  const active = bindAlertLifecycle({refresh, invalidate, sync});
  if (active === null) return;
  publishAlertSettings();
  await alertCoordinator().refresh(active);
  await syncAlertRegistration();
}
