import {ScrollView} from 'react-native';
import {APP_NAME} from '@/core/config/app';
import {PRIVACY_URL, SUPPORT_EMAIL} from '@/core/config/legal';
import {STATIC_PAGE_NAMES, staticPageTitle} from '@/core/config/seo';
import {mailtoUrl} from '@/core/platform/openUrl';
import {ListItem} from '@/core/ui/components/ListItem';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useAdPrivacyOptions} from '@/features/monetization/public/ads';
import {SHOWS_IN_APP_ADS} from '../platform/capabilities';
import {externalLink} from '../platform/links';
import {setConsent, useConsent} from '../public/consent';

export const PRIVACY_COPY = {
  analytics: 'Usage analytics',
  analyticsBody: `Google Analytics measures how ${APP_NAME} is used with a random app ID, never your name or email.`,
  youtube: 'YouTube trailers',
  youtubeBody: 'Trailers play from YouTube, which receives your IP address and what you watch, and may set cookies.',
  adChoices: 'Ad privacy choices',
  adChoicesBody: `Review how Google uses data for ads in ${APP_NAME}.`,
  dataRequest: 'Request a copy of your data',
  dataSubject: `${APP_NAME} data request`,
  policy: 'Privacy policy',
} as const;

export function PrivacySettingsScreen() {
  const theme = useTheme();
  const title = STATIC_PAGE_NAMES.privacy;
  const consent = useConsent();
  const adPrivacy = useAdPrivacyOptions();
  const dataRequest = mailtoUrl(SUPPORT_EMAIL, PRIVACY_COPY.dataSubject);
  return (
    <ScreenScaffold title={title} documentTitle={staticPageTitle('privacy')} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      <ScrollView contentContainerStyle={{paddingVertical: theme.space.sm}}>
        <ListItem
          headline={PRIVACY_COPY.analytics}
          supporting={PRIVACY_COPY.analyticsBody}
          trailing={{kind: 'switch', value: consent.analytics, onValueChange: (analytics) => setConsent({analytics})}}
        />
        <ListItem
          headline={PRIVACY_COPY.youtube}
          supporting={PRIVACY_COPY.youtubeBody}
          trailing={{kind: 'switch', value: consent.youtube, onValueChange: (youtube) => setConsent({youtube})}}
        />
        {SHOWS_IN_APP_ADS && adPrivacy.required ? (
          <ListItem
            headline={PRIVACY_COPY.adChoices}
            supporting={PRIVACY_COPY.adChoicesBody}
            leading={{kind: 'icon', icon: 'policy'}}
            onPress={() => void adPrivacy.show()}
          />
        ) : null}
        {dataRequest ? (
          <ListItem headline={PRIVACY_COPY.dataRequest} leading={{kind: 'icon', icon: 'open_in_new'}} {...externalLink(dataRequest)}/>
        ) : null}
        <ListItem headline={PRIVACY_COPY.policy} leading={{kind: 'icon', icon: 'open_in_new'}} {...externalLink(PRIVACY_URL)}/>
      </ScrollView>
    </ScreenScaffold>
  );
}
