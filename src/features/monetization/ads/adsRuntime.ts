import {subscribeForeground} from '@/core/platform/appState';
import {isOnline} from '@/core/platform/network';
import {track} from '@/core/platform/telemetry/events';
import {reportOperation} from '@/core/platform/telemetry/operations';
import {kv} from '@/core/storage/kv';
import {isPlayerOpen, subscribePlayerOpen} from '@/core/ui/overlays';
import {isConsentPromptResolved, subscribeConsent} from '@/features/settings/public/consent';
import {adConsent} from '../platform/adConsent';
import {interstitialGateway} from '../platform/interstitialGateway';
import {PLATFORM} from '../platform/platformName';
import {adsEntitlement} from '../plus/plusMachine';
import {plusController} from '../plus/plusRuntime';
import {ADS_ENABLED} from './adPolicy';
import {setAdPrivacyRequired} from './adPrivacy';
import {createAdSession} from './adSession';
import type {AdsController} from './adsController';
import {createAdsController} from './adsController';
import {hideTransitionSurface, showTransitionSurface} from './transitionSurface';

let controller: AdsController | null = null;

function createController(): AdsController {
  const plus = plusController();
  return createAdsController({
    platform: PLATFORM,
    enabled: ADS_ENABLED,
    gateway: interstitialGateway,
    consent: adConsent,
    session: createAdSession({storage: kv, now: () => Date.now()}),
    now: () => Date.now(),
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    isOnline,
    entitlement: () => adsEntitlement(plus.store.get(), Date.now()),
    subscribeEntitlement: (listener) => plus.store.subscribe(listener),
    isPlayerOpen,
    subscribePlayerOpen,
    subscribeForeground,
    isConsentPromptResolved,
    subscribeConsentPrompt: subscribeConsent,
    track,
    reportOperation,
    showSurface: showTransitionSurface,
    hideSurface: hideTransitionSurface,
    setPrivacyRequired: setAdPrivacyRequired,
  });
}

export function adsController(): AdsController {
  controller ??= createController();
  return controller;
}
