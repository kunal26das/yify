export const ADS_ENABLED = true;
export const AD_UNIT_INTERSTITIAL = 'ca-app-pub-2292299294214510/8726265265';
export const SESSION_WARMUP_OPENS = 3;
export const OPENS_PER_AD = 4;
export const MIN_AD_INTERVAL_MS = 180_000;
export const TRAILER_GUARD_MS = 30_000;
export const SESSION_IDLE_RESET_MS = 1_800_000;
export const AD_MAX_AGE_MS = 3_300_000;
export const AD_PRESHOW_DELAY_MS = 400;
export const AD_OPEN_TIMEOUT_MS = 2_000;
export const AD_LOAD_BACKOFF_MS: readonly number[] = [30_000, 60_000, 120_000];
export const PRELOAD_LEAD_OPENS = 2;

export type TitleOpenSource = 'tap' | 'deep_link';

export type AdSkipReason =
  | 'disabled' | 'platform' | 'entitlement_unknown' | 'plus' | 'not_tap' | 'trailer'
  | 'session_warmup' | 'frequency' | 'cooldown' | 'consent' | 'offline' | 'not_loaded' | 'stale_ad';

export interface AdDecisionInput {
  enabled: boolean;
  platform: 'android' | 'web';
  entitlement: 'plus' | 'free' | 'unknown';
  source: TitleOpenSource;
  openOrdinal: number;
  lastAdOrdinal: number | null;
  lastAdShownAt: number | null;
  now: number;
  trailer: {playing: boolean; lastRequestedAt: number | null};
  consent: 'can_request' | 'denied' | 'unknown';
  online: boolean;
  adLoadedAt: number | null;
}

export type AdDecision = {action: 'show'} | {action: 'skip'; reason: AdSkipReason};

export const LOGGED_SKIP_REASONS: ReadonlySet<AdSkipReason> = new Set<AdSkipReason>([
  'entitlement_unknown', 'trailer', 'consent', 'offline', 'not_loaded', 'stale_ad',
]);

type PacingInput = Pick<AdDecisionInput, 'openOrdinal' | 'lastAdOrdinal' | 'lastAdShownAt' | 'now'>;

function skip(reason: AdSkipReason): AdDecision {
  return {action: 'skip', reason};
}

function trailerActive(input: Pick<AdDecisionInput, 'trailer' | 'now'>): boolean {
  const {playing, lastRequestedAt} = input.trailer;
  return playing || (lastRequestedAt != null && input.now - lastRequestedAt < TRAILER_GUARD_MS);
}

function pacingSkip(input: PacingInput): AdSkipReason | null {
  if (input.openOrdinal <= SESSION_WARMUP_OPENS) return 'session_warmup';
  if (input.lastAdOrdinal != null && input.openOrdinal - input.lastAdOrdinal < OPENS_PER_AD) return 'frequency';
  if (input.lastAdShownAt != null && input.now - input.lastAdShownAt < MIN_AD_INTERVAL_MS) return 'cooldown';
  return null;
}

function adIsStale(adLoadedAt: number, now: number): boolean {
  return now - adLoadedAt > AD_MAX_AGE_MS;
}

export function decideAd(input: AdDecisionInput): AdDecision {
  if (!input.enabled) return skip('disabled');
  if (input.platform !== 'android') return skip('platform');
  if (input.entitlement === 'unknown') return skip('entitlement_unknown');
  if (input.entitlement === 'plus') return skip('plus');
  if (input.source !== 'tap') return skip('not_tap');
  if (trailerActive(input)) return skip('trailer');
  const paced = pacingSkip(input);
  if (paced !== null) return skip(paced);
  if (input.consent !== 'can_request') return skip('consent');
  if (!input.online) return skip('offline');
  if (input.adLoadedAt == null) return skip('not_loaded');
  if (adIsStale(input.adLoadedAt, input.now)) return skip('stale_ad');
  return {action: 'show'};
}

export function nextEligibleOrdinal(lastAdOrdinal: number | null): number {
  return Math.max(SESSION_WARMUP_OPENS + 1, lastAdOrdinal == null ? 0 : lastAdOrdinal + OPENS_PER_AD);
}

export function pacingAllows(input: PacingInput): boolean {
  return pacingSkip(input) === null;
}

export function shouldPreload(input: Omit<AdDecisionInput, 'source'>): boolean {
  if (!input.enabled || input.platform !== 'android' || input.entitlement !== 'free') return false;
  if (input.consent !== 'can_request' || !input.online || input.trailer.playing) return false;
  if (input.adLoadedAt != null && !adIsStale(input.adLoadedAt, input.now)) return false;
  return nextEligibleOrdinal(input.lastAdOrdinal) - input.openOrdinal <= PRELOAD_LEAD_OPENS;
}
