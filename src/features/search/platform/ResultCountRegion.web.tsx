import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import type {Announcement} from '../results';

export function ResultCountRegion({announcement}: {announcement: Announcement}) {
  return <VisuallyHidden live="polite">{announcement.text}</VisuallyHidden>;
}
