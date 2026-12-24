export const IDLE_TIMEOUT_MS = 1500;

interface IdleScope {
  requestIdleCallback?: (callback: () => void, options?: {timeout: number}) => unknown;
}

export function whenIdle(callback: () => void): void {
  const scope = globalThis as IdleScope;
  if (typeof scope.requestIdleCallback === 'function') {
    scope.requestIdleCallback(() => callback(), {timeout: IDLE_TIMEOUT_MS});
    return;
  }
  setTimeout(callback, IDLE_TIMEOUT_MS);
}
