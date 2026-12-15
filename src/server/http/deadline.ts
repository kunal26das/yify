import {timer} from './clock';

export class DeadlineError extends Error {
  constructor() {
    super('The handler deadline passed.');
    this.name = 'DeadlineError';
  }
}

export interface Deadline {
  signal: AbortSignal;
  expired: Promise<never>;
  isExpired(): boolean;
  dispose(): void;
}

export function linkSignals(...signals: (AbortSignal | null | undefined)[]): AbortSignal | undefined {
  const present = signals.filter((signal): signal is AbortSignal => signal !== null && signal !== undefined);
  if (present.length === 0) return undefined;
  return present.length === 1 ? present[0] : AbortSignal.any(present);
}

export function assertActive(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DeadlineError();
}

export async function withSignal<T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  assertActive(signal);
  const result = await work();
  assertActive(signal);
  return result;
}

export function startDeadline(ms: number, caller?: AbortSignal | null): Deadline {
  const controller = new AbortController();
  const clockTimer = timer(ms);
  let expired = false;
  let fail: (error: DeadlineError) => void = () => undefined;
  const promise = new Promise<never>((_, reject) => {
    fail = reject;
  });
  promise.catch(() => undefined);
  const expire = () => {
    if (expired) return;
    expired = true;
    controller.abort(new DeadlineError());
    fail(new DeadlineError());
  };
  clockTimer.signal.addEventListener('abort', expire, {once: true});
  caller?.addEventListener('abort', expire, {once: true});
  if (caller?.aborted) expire();
  return {
    signal: controller.signal,
    expired: promise,
    isExpired: () => expired,
    dispose() {
      clockTimer.cancel();
      clockTimer.signal.removeEventListener('abort', expire);
      caller?.removeEventListener('abort', expire);
    },
  };
}
