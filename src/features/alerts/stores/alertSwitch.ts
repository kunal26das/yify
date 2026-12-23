import {writeValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import {createStore} from '@/core/store/createStore';
import {ALERTS_ENABLED_BY_DEFAULT, readAlertsEnabled} from '../settings';

export const alertSwitch = createStore<boolean>({
  load: () => readAlertsEnabled(kv),
  save: (enabled) => {
    writeValue(kv, KEYS.alerts, CODECS.alerts, {enabled});
  },
  serverState: ALERTS_ENABLED_BY_DEFAULT,
});

export function setAlertsEnabled(enabled: boolean): void {
  alertSwitch.set(() => enabled);
}
