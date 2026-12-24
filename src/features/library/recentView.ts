import type {KeyedRecentEntry} from '@/core/domain/sync/recent';
import {matchesQuery} from './textSearch';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface RecentGroup {
  label: string;
  entries: KeyedRecentEntry[];
}

function startOfDay(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function recentGroupLabel(viewedAt: number, now: number): string {
  const today = startOfDay(now);
  const day = startOfDay(viewedAt);
  const daysApart = Math.round((today - day) / DAY_MS);
  if (!(daysApart > 0)) return 'Today';
  if (daysApart === 1) return 'Yesterday';
  const date = new Date(day);
  const label = `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === new Date(today).getFullYear() ? label : `${label} ${date.getFullYear()}`;
}

export function groupRecent(entries: readonly KeyedRecentEntry[], now: number): RecentGroup[] {
  const groups: RecentGroup[] = [];
  for (const entry of entries) {
    const label = recentGroupLabel(entry.viewedAt, now);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.label === label) last.entries.push(entry);
    else groups.push({label, entries: [entry]});
  }
  return groups;
}

export function filterRecent(entries: readonly KeyedRecentEntry[], query: string): KeyedRecentEntry[] {
  return entries.filter((entry) => matchesQuery(entry.snapshot.title, query));
}
