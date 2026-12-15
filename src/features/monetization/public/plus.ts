import {useMemo} from 'react';
import {useStore} from '@/core/store/createStore';
import {isPaywallSheetOpen, paywallSheet, showPaywallSheet} from '../plus/paywallSheet';
import type {PaywallSheetState} from '../plus/paywallSheet';
import type {PlusState} from '../plus/plusMachine';
import {plusStatusAt} from '../plus/plusMachine';
import {plusController} from '../plus/plusRuntime';
import type {PaywallPlacement, PlusEntitlement, PlusStatus} from './types';

export {FREE_ENTITLEMENT} from '../plus/entitlementCache';
export {canCreateCustomList, effectiveAccent, insightsAccess} from '../plus/gates';

function selectEntitlement(state: PlusState): PlusEntitlement {
  return state.entitlement;
}

function selectStatus(state: PlusState): PlusStatus {
  return plusStatusAt(state, Date.now());
}

function selectSheetOpen(state: PaywallSheetState): boolean {
  return state.open;
}

export function getPlusStatus(): PlusStatus {
  return plusController().status();
}

export function openPaywall(placement: PaywallPlacement): void {
  const controller = plusController();
  controller.boot();
  controller.dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'});
  showPaywallSheet(placement);
}

function ensureKnown(): Promise<'free' | 'plus'> {
  return plusController().ensureKnown();
}

export function usePlus(): {status: PlusStatus; entitlement: PlusEntitlement; ensureKnown(): Promise<'free' | 'plus'>; openPaywall(placement: PaywallPlacement): void} {
  const {store} = plusController();
  const entitlement = useStore(store, selectEntitlement);
  const status = useStore(store, selectStatus);
  return useMemo(() => ({status, entitlement, ensureKnown, openPaywall}), [status, entitlement]);
}

export function usePlusSheetOpen(): boolean {
  return useStore(paywallSheet, selectSheetOpen);
}

export function isPlusSheetOpen(): boolean {
  return isPaywallSheetOpen();
}

export function startPlus(): void {
  plusController().start();
}
