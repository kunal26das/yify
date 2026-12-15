import {asRecord, canonicalJson, readPayload} from './canonical';
import {isStamp} from './stamps';

export const META_SCHEMA = 1;
export const META_BUDGET_BYTES = 4_000;

export interface V1ImportRecord {
  at: number;
  journalUpdateTime: string | null;
  usersUpdateTime: string | null;
}

export interface MetaState {
  v1Import: V1ImportRecord | null;
}

function updateTime(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : null;
}

export function decode(payload: string): MetaState | null {
  const data = readPayload(payload, META_SCHEMA);
  if (data === null) return null;
  const record = asRecord(data.v1Import);
  if (record === null || !isStamp(record.at)) return {v1Import: null};
  return {
    v1Import: {
      at: record.at,
      journalUpdateTime: updateTime(record.journalUpdateTime),
      usersUpdateTime: updateTime(record.usersUpdateTime),
    },
  };
}

export function encode(meta: MetaState): string {
  return canonicalJson({v: META_SCHEMA, v1Import: meta.v1Import ?? undefined});
}
