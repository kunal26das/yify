import {useCallback, useEffect, useRef, useState} from 'react';
import {subscribeForeground} from '@/core/platform/appState';
import {ALERT_COPY} from '../copy';
import type {AlertPermission} from '../platform/notifications';
import {alertPermissionStatus, requestAlertPermission} from '../platform/notifications';
import {registerAlerts} from '../runtime';
import {alertSwitch, setAlertsEnabled} from '../stores/alertSwitch';

export interface AlertPermissionState {
  status: AlertPermission | null;
  error: string | null;
  toggle(next: boolean): Promise<void>;
}

export function useAlertPermission(): AlertPermissionState {
  const [status, setStatus] = useState<AlertPermission | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reads = useRef(0);

  useEffect(() => {
    let active = true;
    const read = async () => {
      const ticket = ++reads.current;
      const next = await alertPermissionStatus();
      if (active && ticket === reads.current) setStatus(next);
    };
    void read();
    const stop = subscribeForeground((foreground) => {
      if (foreground) void read();
    });
    return () => {
      active = false;
      reads.current += 1;
      stop();
    };
  }, []);

  const toggle = useCallback(async (next: boolean) => {
    setAlertsEnabled(next);
    setError(null);
    const ticket = ++reads.current;
    if (!next) return;
    try {
      const granted = await requestAlertPermission();
      const permission = granted ? 'granted' : await alertPermissionStatus();
      if (ticket === reads.current) setStatus(permission);
      if (granted && alertSwitch.get()) await registerAlerts();
    } catch {
      if (ticket === reads.current) setError(ALERT_COPY.enableFailed);
    }
  }, []);

  return {status, error, toggle};
}
