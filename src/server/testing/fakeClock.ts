import type {Clock} from '@/server/http/clock';
import {setClock} from '@/server/http/clock';

interface Scheduled {
  at: number;
  order: number;
  run: () => void;
}

export interface FakeClock extends Clock {
  advance(ms: number): Promise<void>;
  pending(): number;
  restore(): void;
}

export function installFakeClock(start: number = Date.UTC(2026, 11, 15, 10, 0, 0)): FakeClock {
  let now = start;
  let order = 0;
  const queue: Scheduled[] = [];
  const settle = async () => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const fake: FakeClock = {
    now: () => now,
    schedule(run, ms) {
      const entry: Scheduled = {at: now + Math.max(0, ms), order: order++, run};
      queue.push(entry);
      return () => {
        const index = queue.indexOf(entry);
        if (index >= 0) queue.splice(index, 1);
      };
    },
    async advance(ms) {
      const target = now + ms;
      await settle();
      for (;;) {
        queue.sort((a, b) => a.at - b.at || a.order - b.order);
        const next = queue[0];
        if (next === undefined || next.at > target) break;
        queue.shift();
        now = next.at;
        next.run();
        await settle();
      }
      now = target;
      await settle();
    },
    pending: () => queue.length,
    restore: () => setClock(null),
  };
  setClock(fake);
  return fake;
}
