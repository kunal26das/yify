import type {ReactNode} from 'react';
import {View} from 'react-native';
import {APP_NAME} from '@/core/config/app';
import type {Preferences} from '@/core/domain/preferences';
import {STATIC_PAGE_NAMES} from '@/core/config/seo';
import {ListItem} from '@/core/ui/components/ListItem';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useSession} from '@/features/account/public/session';
import {useAlertsSummary} from '@/features/alerts/public/summary';
import {usePlus} from '@/features/monetization/public/plus';
import {versionLine} from '../appVersion';
import {browseSummary} from '../browseDefaults';
import {SHOWS_IN_APP_ADS} from '../platform/capabilities';
import {regionName, servicesCount} from '../regionNames';
import {usePreferences} from './preferences';
import {useEffectiveRegion} from './region';
import {useMyServices, useRegions} from './streaming';

export const SETTINGS_LIST_COPY = {
  settings: 'Settings',
  appearance: STATIC_PAGE_NAMES.appearance,
  browse: STATIC_PAGE_NAMES.browse,
  notifications: STATIC_PAGE_NAMES.notifications,
  streaming: STATIC_PAGE_NAMES.streaming,
  privacy: STATIC_PAGE_NAMES.privacy,
  account: STATIC_PAGE_NAMES.account,
  ads: 'Ads',
  adFree: 'Ad-free with Plus',
  about: 'About',
  aboutApp: `About ${APP_NAME}`,
} as const;

function Group({title, children}: {title: string; children: ReactNode}) {
  const theme = useTheme();
  return (
    <View>
      <View style={{paddingHorizontal: theme.space.lg, paddingTop: theme.space.lg, paddingBottom: theme.space.xs}}>
        <SectionHeader title={title} level={3}/>
      </View>
      {children}
    </View>
  );
}

function selectBrowseSummary(preferences: Preferences): string {
  return browseSummary(preferences.browseDefaults);
}

export function SettingsList() {
  const session = useSession();
  const browse = usePreferences(selectBrowseSummary);
  const alerts = useAlertsSummary();
  const plus = usePlus();
  const region = useEffectiveRegion();
  const {regions} = useRegions();
  const services = useMyServices(region);
  const showAds = SHOWS_IN_APP_ADS && plus.status !== 'plus';
  return (
    <View>
      <Group title={SETTINGS_LIST_COPY.settings}>
        <ListItem headline={SETTINGS_LIST_COPY.appearance} leading={{kind: 'icon', icon: 'palette'}} trailing={{kind: 'chevron'}} href="/settings/appearance"/>
        <ListItem headline={SETTINGS_LIST_COPY.browse} supporting={browse} leading={{kind: 'icon', icon: 'tune'}} trailing={{kind: 'chevron'}} href="/settings/browse"/>
        <ListItem headline={SETTINGS_LIST_COPY.notifications} supporting={alerts} leading={{kind: 'icon', icon: 'notifications'}} trailing={{kind: 'chevron'}} href="/settings/notifications"/>
        <ListItem
          headline={SETTINGS_LIST_COPY.streaming}
          supporting={`${regionName(regions, region)} · ${servicesCount(services.length)}`}
          leading={{kind: 'icon', icon: 'public'}}
          trailing={{kind: 'chevron'}}
          href="/settings/streaming"
        />
        <ListItem headline={SETTINGS_LIST_COPY.privacy} leading={{kind: 'icon', icon: 'policy'}} trailing={{kind: 'chevron'}} href="/settings/privacy"/>
        {session.account !== null ? (
          <ListItem headline={SETTINGS_LIST_COPY.account} leading={{kind: 'icon', icon: 'account_circle'}} trailing={{kind: 'chevron'}} href="/settings/account"/>
        ) : null}
      </Group>
      {showAds ? (
        <Group title={SETTINGS_LIST_COPY.ads}>
          <ListItem
            headline={SETTINGS_LIST_COPY.adFree}
            leading={{kind: 'icon', icon: 'workspace_premium'}}
            trailing={{kind: 'chevron'}}
            onPress={() => plus.openPaywall('ad_free_row')}
          />
        </Group>
      ) : null}
      <Group title={SETTINGS_LIST_COPY.about}>
        <ListItem headline={SETTINGS_LIST_COPY.aboutApp} leading={{kind: 'icon', icon: 'info'}} trailing={{kind: 'chevron'}} href="/settings/about"/>
        <ListItem headline={versionLine()}/>
      </Group>
    </View>
  );
}
