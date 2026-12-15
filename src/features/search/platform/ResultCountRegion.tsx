import {useEffect} from 'react';
import {AccessibilityInfo} from 'react-native';
import type {Announcement} from '../results';

export function ResultCountRegion({announcement}: {announcement: Announcement}) {
  useEffect(() => {
    if (announcement.key !== null && announcement.text.length > 0) AccessibilityInfo.announceForAccessibility(announcement.text);
  }, [announcement]);
  return null;
}
