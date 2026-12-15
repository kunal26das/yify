import type {AnalyticsEvent} from '@/core/platform/telemetry/events';
import {contentId} from '@/core/platform/telemetry/events';
import type {OperationDetail, OperationOutcome} from '@/core/platform/telemetry/operations';
import type {OpenTitleInput} from '../public/types';
import type {AdLoadOutcome} from './adFailure';
import type {AdDecisionInput} from './adPolicy';
import {AD_LOAD_BACKOFF_MS, AD_PRESHOW_DELAY_MS, decideAd, LOGGED_SKIP_REASONS, pacingAllows, shouldPreload} from './adPolicy';
import type {AdSession} from './adSession';
import type {AdConsentAdapter, AdConsentResult, AdConsentState, AdLoadResult, InterstitialGateway, PresentResult} from './types';

export const UMP_DELAY_MS = 2000;
export const UMP_RECHECK_MS = 5000;

export type TrailerState = 'requested' | 'playing' | 'stopped';

export interface AdsControllerDeps {
  platform: 'android' | 'web';
  enabled: boolean;
  gateway: InterstitialGateway;
  consent: AdConsentAdapter;
  session: AdSession;
  now(): number;
  setTimer(callback: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  isOnline(): boolean;
  entitlement(): 'plus' | 'free' | 'unknown';
  subscribeEntitlement(listener: () => void): () => void;
  isPlayerOpen(): boolean;
  subscribePlayerOpen(listener: () => void): () => void;
  subscribeForeground(listener: (active: boolean) => void): () => void;
  isConsentPromptResolved(): boolean;
  subscribeConsentPrompt(listener: () => void): () => void;
  track(event: AnalyticsEvent): void;
  reportOperation(operation: string, outcome: OperationOutcome, detail?: OperationDetail): void;
  showSurface(surface: {title: string; posterPath: string | null}): void;
  hideSurface(): void;
  setPrivacyRequired(required: boolean): void;
}

export interface AdsController {
  start(): void;
  openTitle(navigate: () => void, input: OpenTitleInput): void;
  reportTrailerState(state: TrailerState): void;
  showPrivacyOptions(): Promise<void>;
  consent(): AdConsentState;
}

const LOAD_OUTCOMES: Readonly<Record<AdLoadOutcome, OperationOutcome>> = {ok: 'ok', no_fill: 'no_fill', network: 'network', error: 'blocked'};
const PRESENT_OUTCOMES: Readonly<Record<PresentResult | 'late_open', OperationOutcome>> = {closed: 'ok', failed: 'blocked', timeout: 'timeout', late_open: 'timeout'};
const CONSENT_OUTCOMES: Readonly<Record<AdConsentResult['outcome'], OperationOutcome>> = {can_request: 'ok', denied: 'blocked', error: 'configuration'};
const CONSENT_FAILED: AdConsentResult = {consent: 'unknown', privacyOptionsRequired: false, outcome: 'error'};

export function createAdsController(deps: AdsControllerDeps): AdsController {
  let started = false;
  let consent: AdConsentState = 'unknown';
  let ump: 'waiting' | 'running' | 'done' = 'waiting';
  let umpDelayElapsed = false;
  let umpTimer: unknown = null;
  let flowRunning = false;
  let plusLocked = false;
  let loadFailures = 0;
  let backoffTimer: unknown = null;
  let trailerPlaying = false;
  let trailerRequestedAt: number | null = null;

  function metric(operation: string, outcome: OperationOutcome, attributes: Record<string, string | number>): void {
    deps.reportOperation(operation, outcome, {attributes});
  }

  function baseInput(openOrdinal: number): Omit<AdDecisionInput, 'source'> {
    return {
      enabled: deps.enabled,
      platform: deps.platform,
      entitlement: deps.entitlement(),
      openOrdinal,
      lastAdOrdinal: deps.session.snapshot().lastAdOrdinal,
      lastAdShownAt: deps.session.lastShownAt(),
      now: deps.now(),
      trailer: {playing: trailerPlaying || deps.isPlayerOpen(), lastRequestedAt: trailerRequestedAt},
      consent,
      online: deps.isOnline(),
      adLoadedAt: deps.gateway.loadedAt(),
    };
  }

  function evaluatePreload(): void {
    if (!deps.gateway.supported || plusLocked || flowRunning || backoffTimer !== null) return;
    if (!shouldPreload(baseInput(deps.session.snapshot().openOrdinal))) return;
    void deps.gateway.ensureInitialized().then((ready) => {
      if (!ready || plusLocked || deps.entitlement() !== 'free') return;
      deps.gateway.preload();
    });
  }

  function onLoadResult(result: AdLoadResult): void {
    metric('ads.load', LOAD_OUTCOMES[result.outcome], {result: result.outcome, code: result.code});
    if (result.outcome === 'ok') {
      loadFailures = 0;
      return;
    }
    const delay = AD_LOAD_BACKOFF_MS[Math.min(loadFailures, AD_LOAD_BACKOFF_MS.length - 1)];
    loadFailures += 1;
    if (backoffTimer !== null) deps.clearTimer(backoffTimer);
    backoffTimer = deps.setTimer(() => {
      backoffTimer = null;
      evaluatePreload();
    }, delay);
  }

  function applyConsent(result: AdConsentResult): void {
    consent = result.consent;
    deps.setPrivacyRequired(result.privacyOptionsRequired);
    metric('ads.consent', CONSENT_OUTCOMES[result.outcome], {result: result.outcome});
  }

  function maybeGatherConsent(): void {
    if (!started || ump !== 'waiting' || !umpDelayElapsed || plusLocked || !deps.consent.supported) return;
    if (deps.entitlement() !== 'free' || deps.isPlayerOpen() || !deps.isConsentPromptResolved()) return;
    ump = 'running';
    void deps.consent.gather()
      .catch(() => CONSENT_FAILED)
      .then((result) => {
        applyConsent(result);
        ump = 'done';
        evaluatePreload();
      });
  }

  function scheduleUmpCheck(ms: number): void {
    if (umpTimer !== null) deps.clearTimer(umpTimer);
    umpTimer = deps.setTimer(() => {
      umpTimer = null;
      umpDelayElapsed = true;
      maybeGatherConsent();
      if (ump === 'waiting' && !plusLocked && !deps.isConsentPromptResolved()) scheduleUmpCheck(UMP_RECHECK_MS);
    }, ms);
  }

  function entitlementChanged(): void {
    if (!plusLocked && deps.entitlement() === 'plus') {
      plusLocked = true;
      deps.gateway.discard();
      if (backoffTimer !== null) deps.clearTimer(backoffTimer);
      backoffTimer = null;
    }
    maybeGatherConsent();
  }

  async function present(navigate: () => void, openOrdinal: number): Promise<void> {
    let result: PresentResult;
    try {
      result = await deps.gateway.present({
        onOpened: () => {
          deps.session.markAdShown(openOrdinal);
          deps.track({name: 'ad_shown', params: {placement: 'title_open', open_ordinal: openOrdinal}});
        },
        onLateOpen: () => {
          deps.session.markAdShown(openOrdinal);
          metric('ads.present', PRESENT_OUTCOMES.late_open, {result: 'late_open'});
        },
      });
    } catch {
      result = 'failed';
    }
    if (result === 'timeout') {
      deps.track({name: 'ad_skipped', params: {reason: 'show_timeout'}});
      deps.gateway.discard();
    }
    metric('ads.present', PRESENT_OUTCOMES[result], {result});
    navigate();
    deps.hideSurface();
    flowRunning = false;
    evaluatePreload();
  }

  function openTitle(navigate: () => void, input: OpenTitleInput): void {
    if (flowRunning) return;
    const openOrdinal = deps.session.recordTitleOpen(input.source);
    deps.track({
      name: 'select_content',
      params: {content_type: input.contentType, content_id: contentId(input.contentType, input.contentId), surface: input.surface},
    });
    const decisionInput: AdDecisionInput = {...baseInput(openOrdinal), source: input.source};
    const decision = decideAd(decisionInput);
    if (decision.action === 'skip') {
      navigate();
      metric('ads.decision', 'blocked', {reason: decision.reason});
      if (LOGGED_SKIP_REASONS.has(decision.reason) && pacingAllows(decisionInput)) {
        deps.track({name: 'ad_skipped', params: {reason: decision.reason}});
      }
      evaluatePreload();
      maybeGatherConsent();
      return;
    }
    metric('ads.decision', 'ok', {reason: 'show'});
    flowRunning = true;
    deps.showSurface({title: input.title, posterPath: input.posterPath});
    deps.setTimer(() => {
      void present(navigate, openOrdinal);
    }, AD_PRESHOW_DELAY_MS);
  }

  function reportTrailerState(state: TrailerState): void {
    if (state === 'requested') {
      trailerRequestedAt = deps.now();
      return;
    }
    if (state === 'playing') {
      trailerPlaying = true;
      return;
    }
    trailerPlaying = false;
    maybeGatherConsent();
  }

  async function showPrivacyOptions(): Promise<void> {
    if (!deps.consent.supported) return;
    let result: AdConsentResult;
    try {
      result = await deps.consent.showPrivacyOptions();
    } catch {
      result = CONSENT_FAILED;
    }
    applyConsent(result);
    if (consent === 'can_request') evaluatePreload();
    else deps.gateway.discard();
  }

  function start(): void {
    if (started) return;
    started = true;
    if (!deps.gateway.supported) return;
    deps.gateway.onLoadResult(onLoadResult);
    deps.subscribeForeground((active) => deps.session.foregroundChanged(active));
    deps.subscribeEntitlement(entitlementChanged);
    deps.subscribeConsentPrompt(maybeGatherConsent);
    deps.subscribePlayerOpen(maybeGatherConsent);
    entitlementChanged();
    scheduleUmpCheck(UMP_DELAY_MS);
  }

  return {start, openTitle, reportTrailerState, showPrivacyOptions, consent: () => consent};
}
