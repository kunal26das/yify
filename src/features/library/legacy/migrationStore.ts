import {readValue, writeValue} from '@/core/storage/json';
import type {MigrationState} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import {createStore} from '@/core/store/createStore';

export const INITIAL_MIGRATION: MigrationState = {localV1: 'pending', completedAt: null, v1CleanupAt: null};

export const migrationStore = createStore<MigrationState>({
  load: () => readValue(kv, KEYS.migration, CODECS.migration) ?? INITIAL_MIGRATION,
  save: (state) => {
    writeValue(kv, KEYS.migration, CODECS.migration, state);
  },
  serverState: INITIAL_MIGRATION,
});
