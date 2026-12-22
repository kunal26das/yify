import {useState} from 'react';
import {resultCountText} from '../copy';
import type {Announcement} from '../results';
import {nextAnnouncement, NO_ANNOUNCEMENT} from '../results';

export function useAnnouncement(settledKey: string | null, count: number): Announcement {
  const [announcement, setAnnouncement] = useState<Announcement>(NO_ANNOUNCEMENT);
  const next = nextAnnouncement(announcement, settledKey, resultCountText(count), count);
  if (next !== announcement) setAnnouncement(next);
  return next;
}
