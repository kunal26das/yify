import {kv} from '@/core/storage/kv';
import {clock} from '../stores/clock';
import {runPhaseA, runV1Cleanup} from './migrateLocal';
import {migrationStore} from './migrationStore';

export function migrateLocalNow(): void {
  const now = clock.now();
  migrationStore.set((state) => runV1Cleanup(kv, runPhaseA(kv, state, now), now));
}
