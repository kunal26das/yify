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

export type Gate = <T>(task: () => Promise<T>) => Promise<T>;

export function createGate(limit: number): Gate {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active < limit) active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next === undefined) active -= 1;
      else next();
    }
  };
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
