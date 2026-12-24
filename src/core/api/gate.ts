export interface RequestGate {
  hold(): void;
  release(): void;
  held(): boolean;
  wait(signal?: AbortSignal): Promise<void>;
}

function abortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason;
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

export function createRequestGate(): RequestGate {
  let holding = false;
  const waiting = new Set<() => void>();
  return {
    hold() {
      holding = true;
    },
    release() {
      if (!holding) return;
      holding = false;
      const released = [...waiting];
      waiting.clear();
      for (const resume of released) resume();
    },
    held: () => holding,
    wait(signal) {
      if (signal?.aborted) return Promise.reject(abortReason(signal));
      if (!holding) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const abort = () => {
          waiting.delete(resume);
          if (signal !== undefined) reject(abortReason(signal));
        };
        const resume = () => {
          signal?.removeEventListener('abort', abort);
          resolve();
        };
        waiting.add(resume);
        signal?.addEventListener('abort', abort, {once: true});
      });
    },
  };
}

export const requestGate: RequestGate = createRequestGate();
