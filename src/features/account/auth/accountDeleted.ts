export type AccountDeletedListener = (uid: string) => Promise<void> | void;

export const ACCOUNT_DELETED_TIMEOUT_MS = 5000;

export interface Timers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const SYSTEM_TIMERS: Timers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface AccountDeletedRegistry {
  add(listener: AccountDeletedListener): () => void;
  run(uid: string): Promise<void>;
}

export function createAccountDeletedRegistry(timers: Timers = SYSTEM_TIMERS, timeoutMs: number = ACCOUNT_DELETED_TIMEOUT_MS): AccountDeletedRegistry {
  const listeners = new Set<AccountDeletedListener>();
  return {
    add(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    run(uid) {
      const runs = [...listeners].map((listener) => Promise.resolve().then(() => listener(uid)).catch(() => undefined));
      return new Promise<void>((resolve) => {
        const handle = timers.set(resolve, timeoutMs);
        void Promise.all(runs).then(() => {
          timers.clear(handle);
          resolve();
        });
      });
    },
  };
}
