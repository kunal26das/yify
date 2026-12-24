import type {Consent} from '@/core/domain/preferences';
import {consentPromptDue, DEFAULT_CONSENT, V2_NOTICE_VERSION} from '@/core/domain/preferences';
import {readValue, writeValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export const DEFER_AFTER_VISIBLE_MS = 60_000;
export const DEFER_AFTER_TITLE_PAGES = 3;

export interface PromptSession {
  deferred: boolean;
  visibleMs: number;
  titlePages: number;
  lastPath: string | null;
}

export interface ConsentStoreOptions {
  kv: KeyValueStore;
  applyTelemetryConsent(analytics: boolean): void;
  now?: () => number;
  onAnalyticsChange?(analytics: boolean): void;
}

export interface ConsentStore {
  store: Store<Consent>;
  prompt: Store<PromptSession>;
  get(): Consent;
  set(patch: Partial<Pick<Consent, 'analytics' | 'youtube'>>): void;
  answer(analytics: boolean): void;
  start(): void;
  isPromptDue(): boolean;
  isResolved(): boolean;
  subscribe(listener: () => void): () => void;
  defer(): void;
  addVisibleTime(ms: number): void;
  remainingVisibleMs(): number;
  observePath(pathname: string, visible: boolean): void;
}

export interface VisibilityEnvironment {
  now(): number;
  setTimer(callback: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  isForeground(): boolean;
  subscribeForeground(listener: (active: boolean) => void): () => void;
}

const FRESH_SESSION: PromptSession = {deferred: false, visibleMs: 0, titlePages: 0, lastPath: null};

export function isTitlePath(pathname: string): boolean {
  return pathname.startsWith('/title/');
}

function sameConsent(a: Consent, b: Consent): boolean {
  return a.analytics === b.analytics && a.youtube === b.youtube && a.noticeVersion === b.noticeVersion && a.decidedAt === b.decidedAt;
}

export function createConsentStore(options: ConsentStoreOptions): ConsentStore {
  const now = options.now ?? (() => Date.now());
  const store = createStore<Consent>({
    load: () => readValue(options.kv, KEYS.consent, CODECS.consent) ?? DEFAULT_CONSENT,
    save: (consent) => {
      writeValue(options.kv, KEYS.consent, CODECS.consent, consent);
    },
    equals: sameConsent,
    serverState: DEFAULT_CONSENT,
  });
  const prompt = createStore<PromptSession>({load: () => FRESH_SESSION, serverState: FRESH_SESSION});

  const defer = (): void => {
    prompt.set((session) => (session.deferred ? session : {...session, deferred: true}));
  };

  const set = (patch: Partial<Pick<Consent, 'analytics' | 'youtube'>>): void => {
    const current = store.get();
    const youtube = patch.youtube ?? current.youtube;
    if (patch.analytics === undefined) {
      store.set((consent) => ({...consent, youtube}));
      return;
    }
    const analytics = patch.analytics;
    store.set(() => ({analytics, youtube, noticeVersion: V2_NOTICE_VERSION, decidedAt: new Date(now()).toISOString()}));
    options.applyTelemetryConsent(analytics);
    if (analytics !== current.analytics) options.onAnalyticsChange?.(analytics);
  };

  return {
    store,
    prompt,
    get: () => store.get(),
    set,
    answer: (analytics) => set({analytics}),
    start() {
      options.applyTelemetryConsent(store.get().analytics);
    },
    isPromptDue: () => consentPromptDue(store.get()) && !prompt.get().deferred,
    isResolved: () => !consentPromptDue(store.get()) || prompt.get().deferred,
    subscribe(listener) {
      const stopConsent = store.subscribe(listener);
      const stopPrompt = prompt.subscribe(listener);
      return () => {
        stopConsent();
        stopPrompt();
      };
    },
    defer,
    addVisibleTime(ms) {
      if (!(ms > 0)) return;
      prompt.set((session) => ({...session, visibleMs: session.visibleMs + ms}));
      if (prompt.get().visibleMs >= DEFER_AFTER_VISIBLE_MS) defer();
    },
    remainingVisibleMs: () => Math.max(0, DEFER_AFTER_VISIBLE_MS - prompt.get().visibleMs),
    observePath(pathname, visible) {
      const previous = prompt.get().lastPath;
      if (previous === pathname) return;
      const counts = visible && previous !== null && isTitlePath(pathname);
      prompt.set((session) => ({...session, lastPath: pathname, titlePages: session.titlePages + (counts ? 1 : 0)}));
      if (prompt.get().titlePages >= DEFER_AFTER_TITLE_PAGES) defer();
    },
  };
}

export function watchVisibleTime(consent: ConsentStore, env: VisibilityEnvironment): () => void {
  let since: number | null = null;
  let timer: unknown = null;
  const pause = (): void => {
    if (since === null) return;
    env.clearTimer(timer);
    timer = null;
    const elapsed = env.now() - since;
    since = null;
    consent.addVisibleTime(elapsed);
  };
  const resume = (): void => {
    if (since !== null || consent.prompt.get().deferred) return;
    since = env.now();
    timer = env.setTimer(() => {
      pause();
      resume();
    }, consent.remainingVisibleMs());
  };
  const stop = env.subscribeForeground((active) => {
    if (active) resume();
    else pause();
  });
  if (env.isForeground()) resume();
  return () => {
    stop();
    pause();
  };
}
