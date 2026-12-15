import {timer} from './clock';

export interface PoolOptions {
  limit: number;
  stop?: () => boolean;
}

export async function runPool<T>(items: readonly T[], options: PoolOptions, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !(options.stop?.() ?? false)) {
      const item = items[next];
      next += 1;
      try {
        await task(item);
      } catch {
        continue;
      }
    }
  };
  await Promise.all(Array.from({length: Math.min(options.limit, items.length)}, worker));
}

export interface Cutoff {
  signal: AbortSignal;
  reached: Promise<'cutoff'>;
  cancel(): void;
}

export function startCutoff(ms: number): Cutoff {
  const clockTimer = timer(ms);
  const reached = new Promise<'cutoff'>((resolve) => {
    clockTimer.signal.addEventListener('abort', () => resolve('cutoff'), {once: true});
  });
  return {signal: clockTimer.signal, reached, cancel: clockTimer.cancel};
}
