export function clampStamp(value: number, ceiling: number): number {
  return value > ceiling ? ceiling : value;
}

export function clampStamps<K extends string>(record: Partial<Record<K, number>>, ceiling: number): Partial<Record<K, number>> {
  const result: Partial<Record<K, number>> = {};
  for (const key of Object.keys(record) as K[]) {
    const value = record[key];
    if (value !== undefined) result[key] = clampStamp(value, ceiling);
  }
  return result;
}

const RFC3339 = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;

export function isoToMs(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null;
  const match = RFC3339.exec(value);
  if (match === null) return null;
  const fraction = (match[2] ?? '').padEnd(3, '0').slice(0, 3);
  const time = Date.parse(`${match[1]}.${fraction}${match[3]}`);
  return Number.isFinite(time) ? time : null;
}
