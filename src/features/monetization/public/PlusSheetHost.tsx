import type {JSX} from 'react';
import {PLUS_NAME} from '@/core/config/app';
import {useStore} from '@/core/store/createStore';
import {Sheet} from '@/core/ui/components/Sheet';
import {usePlayerOpen} from '@/core/ui/overlays';
import {PlusOffer} from '../components/PlusOffer';
import type {PaywallSheetState} from '../plus/paywallSheet';
import {closePaywallSheet, paywallSheet} from '../plus/paywallSheet';

function selectSheet(state: PaywallSheetState): PaywallSheetState {
  return state;
}

export function PlusSheetHost(): JSX.Element | null {
  const sheet = useStore(paywallSheet, selectSheet);
  const playerOpen = usePlayerOpen();
  if (sheet.placement === null) return null;
  return (
    <Sheet open={sheet.open && !playerOpen} onClose={closePaywallSheet} title={PLUS_NAME} presentation="auto" testID="plus-sheet">
      <PlusOffer key={sheet.serial} placement={sheet.placement} container="sheet"/>
    </Sheet>
  );
}
