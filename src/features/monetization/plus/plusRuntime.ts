import {isDesktopApp} from '@/core/platform/desktop';
import {isOnline} from '@/core/platform/network';
import {setUserProperties, track} from '@/core/platform/telemetry/events';
import {reportOperation} from '@/core/platform/telemetry/operations';
import {kv} from '@/core/storage/kv';
import {readV1EntitlementCache} from '@/core/storage/legacyV1';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {onAccountDeleted, subscribeUid} from '@/features/account/public/session';
import {whenIdle} from '../platform/idle';
import {PLATFORM} from '../platform/platformName';
import {purchasesAdapter} from '../platform/purchasesAdapter';
import {subscribeReturn} from '../platform/returnSignal';
import {PLUS_COPY} from './copy';
import {plusMode} from './mode';
import {closePaywallSheet} from './paywallSheet';
import type {PlusController} from './plusController';
import {createPlusController} from './plusController';

let controller: PlusController | null = null;

function thank(current: PlusController): void {
  if (current.store.get().message !== 'thanks') return;
  current.dispatch({type: 'MESSAGE_DISMISSED'});
  closePaywallSheet();
  showSnackbar({message: PLUS_COPY.messages.thanks, key: 'plus-thanks'});
}

function createController(): PlusController {
  const created = createPlusController({
    mode: plusMode(PLATFORM, isDesktopApp()),
    adapter: purchasesAdapter,
    storage: kv,
    now: () => Date.now(),
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    whenIdle,
    subscribeUid,
    onAccountDeleted,
    subscribeReturn,
    isOnline,
    track,
    reportOperation,
    setPlusProperty: (plus) => setUserProperties({plus}),
    readV1Entitlement: (uid) => readV1EntitlementCache(uid, kv),
  });
  created.store.subscribe(() => thank(created));
  return created;
}

export function plusController(): PlusController {
  controller ??= createController();
  return controller;
}
