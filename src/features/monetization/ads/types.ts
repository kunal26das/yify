import type {AdLoadOutcome} from './adFailure';

export type AdConsentState = 'can_request' | 'denied' | 'unknown';

export interface AdConsentResult {
  consent: AdConsentState;
  privacyOptionsRequired: boolean;
  outcome: 'can_request' | 'denied' | 'error';
}

export interface AdConsentAdapter {
  readonly supported: boolean;
  gather(): Promise<AdConsentResult>;
  showPrivacyOptions(): Promise<AdConsentResult>;
}

export type PresentResult = 'closed' | 'failed' | 'timeout';

export interface PresentHandlers {
  onOpened(): void;
  onLateOpen(): void;
}

export interface AdLoadResult {
  outcome: AdLoadOutcome;
  code: string;
}

export interface InterstitialGateway {
  readonly supported: boolean;
  ensureInitialized(): Promise<boolean>;
  preload(): void;
  loadedAt(): number | null;
  present(handlers: PresentHandlers): Promise<PresentResult>;
  discard(): void;
  onLoadResult(listener: (result: AdLoadResult) => void): () => void;
}
