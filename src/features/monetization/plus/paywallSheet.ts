import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';
import type {PaywallPlacement} from '../public/types';

export interface PaywallSheetState {
  open: boolean;
  placement: PaywallPlacement | null;
  serial: number;
}

const CLOSED: PaywallSheetState = {open: false, placement: null, serial: 0};

export const paywallSheet: Store<PaywallSheetState> = createStore<PaywallSheetState>({load: () => CLOSED, serverState: CLOSED});

export function showPaywallSheet(placement: PaywallPlacement): void {
  paywallSheet.set((state) => ({open: true, placement, serial: state.serial + 1}));
}

export function closePaywallSheet(): void {
  paywallSheet.set((state) => (state.open ? {...state, open: false} : state));
}

export function isPaywallSheetOpen(): boolean {
  return paywallSheet.get().open;
}
