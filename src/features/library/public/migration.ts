import {migrateLocalNow} from '../legacy/migrateLocal';

export function migrateLocalV1(): void {
  migrateLocalNow();
}
