import {useRouter} from 'expo-router';
import {useCallback, useEffect} from 'react';
import {subscribeAlertTaps} from '../platform/notifications';
import {alertHref} from '../target';

export function AlertTapHost(): null {
  const router = useRouter();
  const open = useCallback((data: unknown) => {
    const href = alertHref(data);
    if (href !== null) router.push(href);
  }, [router]);
  useEffect(() => subscribeAlertTaps(open), [open]);
  return null;
}
