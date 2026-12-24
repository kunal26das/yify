import {useRouter} from 'expo-router';
import {useCallback, useEffect} from 'react';
import {track} from '@/core/platform/telemetry/events';
import {alertOpenEvent} from '../analytics';
import {subscribeAlertTaps} from '../platform/notifications';
import {alertTargetHref, movieNotificationTarget} from '../target';

export function AlertTapHost(): null {
  const router = useRouter();
  const open = useCallback((data: unknown) => {
    const target = movieNotificationTarget(data);
    if (target === null) return;
    track(alertOpenEvent(target));
    router.push(alertTargetHref(target));
  }, [router]);
  useEffect(() => subscribeAlertTaps(open), [open]);
  return null;
}
