export type LegacyTarget =
  | {state: 'resolved'; href: string}
  | {state: 'old-link'};

export function firstParam(value: string | string[] | undefined): string {
  return ((Array.isArray(value) ? value[0] : value) ?? '').trim();
}
