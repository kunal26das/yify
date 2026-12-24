const DAY_MS = 24 * 60 * 60 * 1000;
const MONDAY = Date.UTC(2024, 0, 1);

export interface CalendarMonth {
  year: number;
  month: number;
}

function utc(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function isoOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return isoOf(new Date(utc(iso).getTime() + days * DAY_MS));
}

export function monthOf(iso: string): CalendarMonth {
  return {year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7))};
}

export function shiftMonth(month: CalendarMonth, delta: number): CalendarMonth {
  const index = month.year * 12 + (month.month - 1) + delta;
  return {year: Math.floor(index / 12), month: (index % 12) + 1};
}

export function compareMonths(a: CalendarMonth, b: CalendarMonth): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

export function daysInMonth(month: CalendarMonth): number {
  return new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();
}

export function addMonthsClamped(iso: string, delta: number): string {
  const target = shiftMonth(monthOf(iso), delta);
  const day = Math.min(Number(iso.slice(8, 10)), daysInMonth(target));
  return isoOf(new Date(Date.UTC(target.year, target.month - 1, day)));
}

export function clampIso(iso: string, min: string, max: string): string {
  if (iso < min) return min;
  if (iso > max) return max;
  return iso;
}

export function monthWeeks(month: CalendarMonth): (string | null)[][] {
  const first = new Date(Date.UTC(month.year, month.month - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({length: lead}, () => null);
  for (let day = 1; day <= daysInMonth(month); day += 1) cells.push(isoOf(new Date(Date.UTC(month.year, month.month - 1, day))));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

export function weekdayInitials(locale?: string): string[] {
  const format = new Intl.DateTimeFormat(locale, {weekday: 'narrow', timeZone: 'UTC'});
  return Array.from({length: 7}, (_, index) => format.format(new Date(MONDAY + index * DAY_MS)));
}

export function weekdayNames(locale?: string): string[] {
  const format = new Intl.DateTimeFormat(locale, {weekday: 'long', timeZone: 'UTC'});
  return Array.from({length: 7}, (_, index) => format.format(new Date(MONDAY + index * DAY_MS)));
}

export function dayName(iso: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'}).format(utc(iso));
}

export function shortDate(iso: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'}).format(utc(iso));
}

export function monthTitle(month: CalendarMonth, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(new Date(Date.UTC(month.year, month.month - 1, 1)));
}

export function dateKeyStep(key: string, iso: string): string | null {
  if (key === 'ArrowLeft') return addDays(iso, -1);
  if (key === 'ArrowRight') return addDays(iso, 1);
  if (key === 'ArrowUp') return addDays(iso, -7);
  if (key === 'ArrowDown') return addDays(iso, 7);
  if (key === 'PageUp') return addMonthsClamped(iso, -1);
  if (key === 'PageDown') return addMonthsClamped(iso, 1);
  return null;
}
