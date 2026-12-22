import {useEffect, useMemo, useState} from 'react';
import {PRIVACY_URL, TERMS_URL} from '@/core/config/legal';
import {openUrl} from '@/core/platform/openUrl';
import {track} from '@/core/platform/telemetry/events';
import {useStore} from '@/core/store/createStore';
import {signIn} from '@/features/account/public/session';
import type {PaywallPlacement, PlusEntitlement, PlusStatus} from '../public/types';
import {isAlertMessage, manageUrl, messageText, PLAY_LISTING_URL, PLUS_COPY, savingsText, statusLine} from './copy';
import type {PlusMode} from './mode';
import {offersSavings, selectedOfferId} from './offers';
import type {PlusOffer, PlusState} from './plusMachine';
import {canPurchase, plusStatusAt} from './plusMachine';
import {plusController} from './plusRuntime';

export interface PaywallModel {
  mode: PlusMode;
  placement: PaywallPlacement;
  signedIn: boolean;
  status: PlusStatus;
  entitlement: PlusEntitlement;
  offers: PlusOffer[];
  offersStatus: PlusState['offers']['status'];
  selectedOfferId: string | null;
  savingsLabel: string | null;
  canPurchase: boolean;
  busy: 'purchasing' | 'restoring' | null;
  message: string | null;
  statusLine: string | null;
  disclosure: string | null;
  links: {terms: string; privacy: string; manage: string | null; playListing: string};
  pending: boolean;
  messageIsAlert: boolean;
  billingAvailable: boolean;
  canRestore: boolean;
}

export interface PaywallActions {
  select(offerId: string): void;
  purchase(): void;
  restore(): void;
  refresh(): void;
  retryOffers(): void;
  openManage(): void;
  openPlay(): void;
  signIn(): void;
}

export type Paywall = PaywallModel & PaywallActions;

export interface PaywallModelInput {
  state: PlusState;
  mode: PlusMode;
  placement: PaywallPlacement;
  chosen: string | null;
  now: number;
  locale?: string;
}

export function paywallModel({state, mode, placement, chosen, now, locale}: PaywallModelInput): PaywallModel {
  const status = plusStatusAt(state, now);
  const offers = state.offers.items;
  const selected = selectedOfferId(offers, chosen);
  const {flow} = state;
  return {
    mode,
    placement,
    signedIn: typeof state.identity.desired === 'string',
    status,
    entitlement: state.entitlement,
    offers,
    offersStatus: state.offers.status,
    selectedOfferId: selected,
    savingsLabel: savingsText(offersSavings(offers)),
    canPurchase: selected !== null && canPurchase(state, now),
    busy: flow.kind === 'purchasing' ? 'purchasing' : flow.kind === 'restoring' ? 'restoring' : null,
    message: messageText(state.message),
    statusLine: statusLine(state.entitlement, now, locale),
    disclosure: mode === 'store' ? PLUS_COPY.disclosure : null,
    links: {
      terms: TERMS_URL,
      privacy: PRIVACY_URL,
      manage: status === 'plus' ? manageUrl(state.entitlement, mode) : null,
      playListing: PLAY_LISTING_URL,
    },
    pending: flow.kind === 'pending',
    messageIsAlert: isAlertMessage(state.message),
    billingAvailable: state.sdk !== 'unavailable',
    canRestore: mode !== 'play_link' && state.sdk === 'ready' && (flow.kind === 'idle' || flow.kind === 'pending'),
  };
}

function selectState(state: PlusState): PlusState {
  return state;
}

function currentTime(): number {
  return Date.now();
}

export function usePaywall(placement: PaywallPlacement): Paywall {
  const controller = plusController();
  const state = useStore(controller.store, selectState);
  const [chosen, setChosen] = useState<string | null>(null);
  const model = useMemo(
    () => paywallModel({state, mode: controller.mode, placement, chosen, now: currentTime()}),
    [state, controller.mode, placement, chosen],
  );

  useEffect(() => controller.attachPaywall(), [controller]);

  useEffect(() => {
    const plus = plusStatusAt(controller.store.get(), currentTime()) === 'plus' ? 1 : 0;
    track({name: 'paywall_view', params: {placement, mode: controller.mode, plus}});
  }, [controller, placement]);

  const {selectedOfferId: offerId, links} = model;
  const actions = useMemo<PaywallActions>(() => ({
    select: setChosen,
    purchase: () => {
      if (offerId !== null) controller.dispatch({type: 'PURCHASE_REQUESTED', offerId, placement});
    },
    restore: () => controller.dispatch({type: 'RESTORE_REQUESTED', reason: 'user'}),
    refresh: () => {
      controller.dispatch({type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'});
      controller.dispatch({type: 'REFRESH_REQUESTED'});
    },
    retryOffers: () => controller.dispatch({type: 'OFFERS_REQUESTED'}),
    openManage: () => {
      if (links.manage !== null) void openUrl(links.manage, {external: true});
    },
    openPlay: () => track({name: 'play_store_open', params: {placement}}),
    signIn: () => {
      void signIn();
    },
  }), [controller, offerId, placement, links.manage]);

  return useMemo(() => ({...model, ...actions}), [model, actions]);
}
