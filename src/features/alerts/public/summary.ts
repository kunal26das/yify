import type {AlertPreferences} from '@/core/domain/alerts';
import {sameAlertPreferences} from '@/core/domain/alerts';
import type {Preferences} from '@/core/domain/preferences';
import {useStore} from '@/core/store/createStore';
import {usePreferences} from '@/features/settings/public/preferences';
import {alertsSummary} from '../copy';
import {useAlertPermission} from '../hooks/useAlertPermission';
import {alertSwitch} from '../stores/alertSwitch';

function selectAlerts(preferences: Preferences): AlertPreferences {
  return preferences.alerts;
}

function selectEnabled(enabled: boolean): boolean {
  return enabled;
}

export function useAlertsSummary(): string {
  const enabled = useStore(alertSwitch, selectEnabled);
  const alerts = usePreferences(selectAlerts, sameAlertPreferences);
  const {status} = useAlertPermission();
  return alertsSummary(enabled, status === 'denied', alerts);
}
