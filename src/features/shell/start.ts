import {requestGate} from '@/core/api/gate';
import {subscribeOnline} from '@/core/platform/network';
import {startTelemetry} from '@/core/platform/telemetry/start';
import {startQueryLifecycle} from '@/core/query/lifecycle';
import {applyCatalogEpoch} from '@/core/storage/catalogEpoch';
import {kv} from '@/core/storage/kv';
import {setConnectivity} from '@/core/ui/connectivity';
import {settleImageHost} from '@/core/ui/imageHost';
import {startSession} from '@/features/account/public/session';
import {startAlerts} from '@/features/alerts/public/start';
import {migrateLocalV1} from '@/features/library/public/migration';
import {startAds} from '@/features/monetization/public/ads';
import {startPlus} from '@/features/monetization/public/plus';
import {startConsent} from '@/features/settings/public/consent';
import {startRegionDetection} from '@/features/settings/public/region';
import {isWelcomeConfirmed, subscribeWelcome} from '@/features/settings/public/welcome';
import {startSync} from '@/features/sync/public/sync';
import {isClientRuntime} from './platform/clientRuntime';

let started = false;

export function prepareLocalState(): true {
  applyCatalogEpoch(kv);
  migrateLocalV1();
  settleImageHost();
  if (isClientRuntime() && !isWelcomeConfirmed()) requestGate.hold();
  return true;
}

export function startApp(): void {
  if (started) return;
  started = true;
  startQueryLifecycle();
  subscribeOnline(setConnectivity);
  startTelemetry();
  startConsent();
  startSession();
  startSync();
  startRegionDetection();
  startPlus();
  startAds();
  startAlerts();
}

function beginServices(): void {
  requestGate.release();
  startApp();
}

export function startWhenWelcomed(): () => void {
  if (isWelcomeConfirmed()) {
    beginServices();
    return () => undefined;
  }
  const stop = subscribeWelcome(() => {
    if (!isWelcomeConfirmed()) return;
    stop();
    beginServices();
  });
  return stop;
}
