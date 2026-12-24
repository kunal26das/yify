import type {Consent} from '@/core/domain/preferences';
import {isForeground, subscribeForeground} from '@/core/platform/appState';
import {applyTelemetryConsent} from '@/core/platform/telemetry/consent';
import {kv} from '@/core/storage/kv';
import {useStore} from '@/core/store/createStore';
import {trackSettingChange} from '../settingChanges';
import type {PromptSession} from '../stores/consent';
import {createConsentStore, watchVisibleTime} from '../stores/consent';

const consent = createConsentStore({
  kv,
  applyTelemetryConsent,
  onAnalyticsChange: (analytics) => trackSettingChange('analytics', analytics ? 'on' : 'off'),
});

function selectConsent(value: Consent): Consent {
  return value;
}

function selectDeferred(session: PromptSession): boolean {
  return session.deferred;
}

export function useConsent(): Consent {
  return useStore(consent.store, selectConsent);
}

export function getConsent(): Consent {
  return consent.get();
}

export function setConsent(patch: Partial<Pick<Consent, 'analytics' | 'youtube'>>): void {
  consent.set(patch);
}

export function isConsentPromptResolved(): boolean {
  return consent.isResolved();
}

export function subscribeConsent(listener: () => void): () => void {
  return consent.subscribe(listener);
}

export function startConsent(): void {
  consent.start();
}

export function answerConsentPrompt(analytics: boolean): void {
  consent.answer(analytics);
}

export function useConsentPromptDeferred(): boolean {
  return useStore(consent.prompt, selectDeferred);
}

export function observeConsentPath(pathname: string, visible: boolean): void {
  consent.observePath(pathname, visible);
}

export function watchConsentPromptTime(): () => void {
  return watchVisibleTime(consent, {
    now: () => Date.now(),
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    isForeground,
    subscribeForeground,
  });
}
