export interface Clock {
  now(): number;
  schedule(run: () => void, ms: number): () => void;
}

export interface Timer {
  signal: AbortSignal;
  cancel(): void;
}

const systemClock: Clock = {
  now: () => Date.now(),
  schedule(run, ms) {
    const handle = setTimeout(run, ms);
    return () => clearTimeout(handle);
  },
};

let current: Clock = systemClock;

export function clock(): Clock {
  return current;
}

export function setClock(next: Clock | null): void {
  current = next ?? systemClock;
}

export function timeoutReason(message: string = 'The operation timed out.'): DOMException {
  return new DOMException(message, 'TimeoutError');
}

export function timer(ms: number): Timer {
  const controller = new AbortController();
  const cancel = current.schedule(() => controller.abort(timeoutReason()), ms);
  return {signal: controller.signal, cancel};
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      cancel();
      reject(signal?.reason);
    };
    const cancel = current.schedule(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
