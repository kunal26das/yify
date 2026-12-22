import {migrateLocalNow} from '../legacy/legacyRunner';

export function migrateLocalV1(): void {
  migrateLocalNow();
}
