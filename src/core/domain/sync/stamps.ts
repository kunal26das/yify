export const DAY_MS = 24 * 60 * 60 * 1000;

export function isStamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function stampOr(value: unknown, fallback: number): number {
  return isStamp(value) ? value : fallback;
}

export function nextStamp(now: number, latest: number): number {
  return Math.max(Math.trunc(now), latest + 1);
}

export function maxOf(values: Iterable<number | undefined>): number {
  let latest = 0;
  for (const value of values) if (value !== undefined && value > latest) latest = value;
  return latest;
}

export function maxStamp(...values: readonly (number | undefined)[]): number {
  return maxOf(values);
}
