import {diarySyncAccess, watchlistSyncAccess} from '@/features/library/public/syncAccess';
import {preferencesSyncAccess} from '@/features/settings/public/preferences';
import {publishAlertSettings, refreshAlertContent, registerAlerts, reportAlertFailure} from '../runtime';
import {alertSwitch} from '../stores/alertSwitch';

let started = false;

function publish(): void {
  publishAlertSettings();
}

export function startAlerts(): void {
  if (started) return;
  started = true;
  preferencesSyncAccess.subscribe(publish);
  alertSwitch.subscribe(publish);
  watchlistSyncAccess.access.subscribe(refreshAlertContent);
  diarySyncAccess.access.subscribe(refreshAlertContent);
  void registerAlerts().catch(reportAlertFailure);
}
