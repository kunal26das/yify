import type {JSX} from 'react';
import {useState} from 'react';
import {BackHandler, StyleSheet, View} from 'react-native';
import {APP_NAME} from '@/core/config/app';
import {GUIDE_URL, PRIVACY_URL, TERMS_URL} from '@/core/config/legal';
import {Button} from '@/core/ui/components/Button';
import {ListItem} from '@/core/ui/components/ListItem';
import {Sheet} from '@/core/ui/components/Sheet';
import {Text} from '@/core/ui/components/Text';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {externalLink} from '../platform/links';
import {getConsent} from './consent';
import {CONSENT_COPY} from './ConsentPrompt';
import {confirmWelcome, useWelcomeConfirmed} from './welcome';

export const WELCOME_COPY = {
  title: `Welcome to ${APP_NAME}`,
  body: `${APP_NAME} is for adults aged 18 and over.`,
  adult: 'I am 18 or older',
  analytics: 'Usage analytics',
  analyticsBody: CONSENT_COPY.body,
  privacy: 'Privacy policy',
  terms: 'Terms and conditions',
  about: `About ${APP_NAME}`,
  proceed: 'Continue',
} as const;

export const WELCOME_TEST_ID = 'welcome';

function noop(): void {
  return undefined;
}

function leaveApp(): void {
  BackHandler.exitApp();
}

function WelcomeDialog() {
  const theme = useTheme();
  const [adult, setAdult] = useState(false);
  const [analytics, setAnalytics] = useState(() => getConsent().analytics);
  return (
    <Sheet
      open
      onClose={noop}
      title={WELCOME_COPY.title}
      presentation="dialog"
      dismissible={false}
      onBack={leaveApp}
      testID={WELCOME_TEST_ID}
      footer={<Button label={WELCOME_COPY.proceed} variant="filled" disabled={!adult} onPress={() => confirmWelcome(analytics)}/>}
    >
      <View style={{gap: theme.space.sm}}>
        <Text variant="bodyLarge">{WELCOME_COPY.body}</Text>
        <View style={{marginHorizontal: -theme.space.xl}}>
          <ListItem headline={WELCOME_COPY.adult} trailing={{kind: 'switch', value: adult, onValueChange: setAdult}}/>
          <ListItem
            headline={WELCOME_COPY.analytics}
            supporting={WELCOME_COPY.analyticsBody}
            trailing={{kind: 'switch', value: analytics, onValueChange: setAnalytics}}
          />
        </View>
        <View style={[styles.links, {marginLeft: -theme.space.md}]}>
          <Button variant="text" label={WELCOME_COPY.privacy} {...externalLink(PRIVACY_URL)}/>
          <Button variant="text" label={WELCOME_COPY.terms} {...externalLink(TERMS_URL)}/>
          <Button variant="text" label={WELCOME_COPY.about} {...externalLink(GUIDE_URL)}/>
        </View>
      </View>
    </Sheet>
  );
}

export function WelcomeSheet(): JSX.Element | null {
  const hydrated = useHydrated();
  const confirmed = useWelcomeConfirmed();
  return hydrated && !confirmed ? <WelcomeDialog/> : null;
}

const styles = StyleSheet.create({
  links: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
});
