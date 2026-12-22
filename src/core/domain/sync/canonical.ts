export type JsonRecord = Record<string, unknown>;

function write(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? 'null' : write(item))).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const parts: string[] = [];
    for (const key of Object.keys(value).sort()) {
      const item = (value as JsonRecord)[key];
      if (item === undefined) continue;
      parts.push(`${JSON.stringify(key)}:${write(item)}`);
    }
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function canonicalJson(value: unknown): string {
  return write(value);
}

export function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export function asRecord(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : null;
}

export function readPayload(payload: string, schema: number): JsonRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return {};
  }
  const data = asRecord(parsed);
  if (data === null) return {};
  if (typeof data.v === 'number' && data.v > schema) return null;
  return data;
}

export function readSectionPayload(payload: string, schema: number): JsonRecord | null {
  const data = readPayload(payload, schema);
  if (data === null) return null;
  return data.v === schema ? data : {};
}

export function posterBytes(posterPath: string | null): number {
  return posterPath === null ? 0 : utf8Bytes(JSON.stringify(posterPath)) - utf8Bytes('null');
}

export function postersToDrop<T>(oldestFirst: readonly T[], overBytes: number, posterOf: (item: T) => string | null): Set<T> {
  const dropped = new Set<T>();
  let remaining = overBytes;
  for (const item of oldestFirst) {
    if (remaining <= 0) break;
    const saved = posterBytes(posterOf(item));
    if (saved <= 0) continue;
    dropped.add(item);
    remaining -= saved;
  }
  return dropped;
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function ownValue<T>(record: Partial<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
