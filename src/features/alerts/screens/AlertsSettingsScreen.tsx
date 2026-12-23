import {useState} from 'react';
import {ScrollView, View} from 'react-native';
import {STATIC_PAGE_NAMES, staticPageTitle} from '@/core/config/seo';
import type {AlertPreferences} from '@/core/domain/alerts';
import {sameAlertPreferences} from '@/core/domain/alerts';
import type {Preferences} from '@/core/domain/preferences';
import {useStore} from '@/core/store/createStore';
import {Button} from '@/core/ui/components/Button';
import {ListItem} from '@/core/ui/components/ListItem';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {Sheet} from '@/core/ui/components/Sheet';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useTheme} from '@/core/ui/theme/useTheme';
import {getPreferences, savePreference, usePreferences} from '@/features/settings/public/preferences';
import {trackAlertPreference, trackAlertsSwitch} from '../analytics';
import type {AlertChoice, AlertChoiceField} from '../copy';
import {
  ALERT_COPY, CHOICE_FIELDS, choiceLabel, FILTER_FIELDS, GENRE_CHOICES, HOUR_CHOICES, QUALITY_CHOICES, QUIET_FIELDS, RATING_CHOICES,
} from '../copy';
import {useAlertPermission} from '../hooks/useAlertPermission';
import {ALERT_PLATFORM_COPY} from '../platform/copy';
import {alertSwitch} from '../stores/alertSwitch';

function selectAlerts(preferences: Preferences): AlertPreferences {
  return preferences.alerts;
}

function selectEnabled(enabled: boolean): boolean {
  return enabled;
}

function saveAlertPreference<K extends keyof AlertPreferences>(key: K, value: AlertPreferences[K]): void {
  const next: AlertPreferences = {...getPreferences().alerts};
  next[key] = value;
  if (savePreference('alerts', next)) trackAlertPreference(key, value);
}

function Choices<T>({options, value, onSelect}: {options: readonly AlertChoice<T>[]; value: T; onSelect: (value: T) => void}) {
  const theme = useTheme();
  return (
    <View style={{marginHorizontal: -theme.space.xl}}>
      {options.map((option) => (
        <ListItem key={option.label} headline={option.label} trailing={{kind: 'check', checked: Object.is(option.value, value)}} onPress={() => onSelect(option.value)}/>
      ))}
    </View>
  );
}

function FieldChoices({field, alerts, onDone}: {field: AlertChoiceField; alerts: AlertPreferences; onDone: () => void}) {
  if (field === 'quality') {
    return <Choices options={QUALITY_CHOICES} value={alerts.quality} onSelect={(quality) => { onDone(); saveAlertPreference('quality', quality); }}/>;
  }
  if (field === 'genre') {
    return <Choices options={GENRE_CHOICES} value={alerts.genre} onSelect={(genre) => { onDone(); saveAlertPreference('genre', genre); }}/>;
  }
  if (field === 'minimumRating') {
    return <Choices options={RATING_CHOICES} value={alerts.minimumRating} onSelect={(rating) => { onDone(); saveAlertPreference('minimumRating', rating); }}/>;
  }
  return <Choices options={HOUR_CHOICES} value={alerts[field]} onSelect={(hour) => { onDone(); saveAlertPreference(field, hour); }}/>;
}

export function AlertsSettingsScreen() {
  const theme = useTheme();
  const title = STATIC_PAGE_NAMES.notifications;
  const enabled = useStore(alertSwitch, selectEnabled);
  const alerts = usePreferences(selectAlerts, sameAlertPreferences);
  const permission = useAlertPermission();
  const [open, setOpen] = useState<AlertChoiceField | null>(null);
  const close = () => setOpen(null);
  const failed = permission.error !== null;
  const notice = enabled && (permission.status === 'denied' || permission.status === 'unavailable' || failed)
    ? permission.error ?? (permission.status === 'unavailable' ? ALERT_PLATFORM_COPY.unavailable : ALERT_PLATFORM_COPY.blocked)
    : null;
  const askable = enabled && (permission.status === 'undetermined' || failed);
  const choiceRow = (field: AlertChoiceField) => (
    <ListItem key={field} headline={ALERT_COPY[field]} supporting={choiceLabel(field, alerts)} trailing={{kind: 'chevron'}} onPress={() => setOpen(field)}/>
  );
  return (
    <ScreenScaffold title={title} documentTitle={staticPageTitle('notifications')} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      <ScrollView contentContainerStyle={{paddingBottom: theme.space.xl}}>
        <ListItem
          headline={ALERT_COPY.master}
          supporting={ALERT_PLATFORM_COPY.masterNote ?? undefined}
          trailing={{kind: 'switch', value: enabled, onValueChange: (next) => {
            if (!next) close();
            trackAlertsSwitch(next);
            void permission.toggle(next);
          }}}
        />
        {notice !== null ? (
          <View style={{paddingHorizontal: theme.space.lg, paddingVertical: theme.space.sm}}>
            <Text variant="bodyMedium" color="onSurfaceVariant">{notice}</Text>
          </View>
        ) : null}
        {askable ? (
          <View style={{paddingHorizontal: theme.space.lg, paddingBottom: theme.space.md, alignItems: 'flex-start'}}>
            <Button variant="outlined" label={failed ? ALERT_COPY.retry : ALERT_COPY.allow} onPress={() => void permission.toggle(true)}/>
          </View>
        ) : null}
        {enabled ? (
          <View>
            <ListItem
              headline={ALERT_COPY.dailyPicks}
              supporting={ALERT_COPY.dailyPicksBody}
              trailing={{kind: 'switch', value: alerts.dailyPicks, onValueChange: (next) => {
                if (!next) close();
                saveAlertPreference('dailyPicks', next);
              }}}
            />
            {alerts.dailyPicks ? choiceRow('dailyHour') : null}
            {FILTER_FIELDS.map(choiceRow)}
            <ListItem
              headline={ALERT_COPY.quietHours}
              supporting={ALERT_COPY.quietHoursBody}
              trailing={{kind: 'switch', value: alerts.quietHours, onValueChange: (next) => {
                if (!next) close();
                saveAlertPreference('quietHours', next);
              }}}
            />
            {alerts.quietHours ? QUIET_FIELDS.map(choiceRow) : null}
            {!alerts.dailyPicks ? (
              <ListItem
                headline={ALERT_COPY.perTitle}
                supporting={ALERT_COPY.perTitleBody}
                trailing={{kind: 'switch', value: alerts.perTitle, onValueChange: (next) => saveAlertPreference('perTitle', next)}}
              />
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      {CHOICE_FIELDS.map((field) => (
        <Sheet key={field} open={open === field} onClose={close} title={ALERT_COPY[field]}>
          <FieldChoices field={field} alerts={alerts} onDone={close}/>
        </Sheet>
      ))}
    </ScreenScaffold>
  );
}
