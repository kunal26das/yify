import type {DiaryEntry, HalfStars} from '@/core/domain/library';
import {matchesQuery} from './textSearch';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const UNKNOWN_DATE_HEADER = 'Date unknown';

export interface DiaryGroup {
  label: string;
  entries: DiaryEntry[];
}

export function monthName(month: number): string {
  return MONTH_NAMES[month - 1] ?? '';
}

export function monthHeader(watchedOn: string | null): string {
  if (watchedOn === null) return UNKNOWN_DATE_HEADER;
  return `${monthName(Number(watchedOn.slice(5, 7)))} ${watchedOn.slice(0, 4)}`;
}

export function watchedLabel(watchedOn: string | null): string {
  if (watchedOn === null) return 'Watched, date unknown';
  return `Watched ${Number(watchedOn.slice(8, 10))} ${MONTH_SHORT[Number(watchedOn.slice(5, 7)) - 1]}`;
}

export function starValue(rating: HalfStars): string {
  const whole = Math.floor(rating / 2);
  if (rating % 2 === 0) return String(whole);
  return whole === 0 ? '½' : `${whole}½`;
}

export function ratingLabel(rating: HalfStars): string {
  return `Rated ${starValue(rating)} out of 5`;
}

export function ratingAnnouncement(rating: HalfStars | null): string {
  if (rating === null) return 'No rating';
  return `${starValue(rating)} ${rating <= 2 ? 'star' : 'stars'}`;
}

export function firstLine(note: string): string {
  return note.split(/\r?\n/, 1)[0]?.trim() ?? '';
}

export function groupDiary(entries: readonly DiaryEntry[]): DiaryGroup[] {
  const groups: DiaryGroup[] = [];
  for (const entry of entries) {
    const label = monthHeader(entry.watchedOn);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.label === label) last.entries.push(entry);
    else groups.push({label, entries: [entry]});
  }
  return groups;
}

export function filterDiary(entries: readonly DiaryEntry[], query: string): DiaryEntry[] {
  return entries.filter((entry) => matchesQuery(entry.snapshot.title, query));
}
