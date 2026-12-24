import {usePathname} from 'expo-router';
import type {JSX} from 'react';
import {useEffect} from 'react';
import type {LayoutChangeEvent} from 'react-native';
import {StyleSheet, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {APP_NAME} from '@/core/config/app';
import {PRIVACY_URL} from '@/core/config/legal';
import {consentPromptDue} from '@/core/domain/preferences';
import {Button} from '@/core/ui/components/Button';
import {IconButton} from '@/core/ui/components/IconButton';
import {Text} from '@/core/ui/components/Text';
import {IS_WEB} from '@/core/ui/environment';
import {useHydrated, useWindowClass} from '@/core/ui/layout/useWindowClass';
import {setOverlayHeight} from '@/core/ui/overlayInset';
import {usePlayerOpen} from '@/core/ui/overlays';
import {elevation} from '@/core/ui/theme/elevation';
import {useTheme} from '@/core/ui/theme/useTheme';
import {usePlusSheetOpen} from '@/features/monetization/public/plus';
import {externalLink} from '../platform/links';
import {answerConsentPrompt, observeConsentPath, useConsent, useConsentPromptDeferred, watchConsentPromptTime} from './consent';
import {useWelcomeConfirmed} from './welcome';

export const CONSENT_COPY = {
  label: 'Privacy choice',
  title: 'Allow usage analytics?',
  body: `Google Analytics measures how ${APP_NAME} is used with a random app ID, never your name or email. You can change this anytime in You › Privacy.`,
  policy: 'Privacy policy',
  notNow: 'Not now',
  allow: 'Allow',
  close: 'Close',
} as const;

export const CONSENT_OVERLAY_SOURCE = 'consent';
export const CONSENT_WIDE_WIDTH = 400;
const GAP_ABOVE_BAR = 8;

function ConsentCard() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const windowClass = useWindowClass() ?? 'compact';
  const compact = windowClass === 'compact';
  const bottom = compact ? theme.layout.navigationBarHeight + insets.bottom + GAP_ABOVE_BAR : insets.bottom + theme.space.xl;
  const left = compact ? theme.space.sm : (IS_WEB && windowClass === 'expanded' ? 0 : theme.layout.navigationRailWidth) + theme.space.xl;
  const onLayout = (event: LayoutChangeEvent) => setOverlayHeight(CONSENT_OVERLAY_SOURCE, event.nativeEvent.layout.height + bottom);

  return (
    <View style={[styles.anchor, {bottom, left, right: compact ? theme.space.sm : undefined}]}>
      <View
        role="region"
        aria-label={CONSENT_COPY.label}
        onLayout={onLayout}
        style={[
          elevation.level2,
          {
            width: compact ? undefined : CONSENT_WIDE_WIDTH,
            backgroundColor: theme.colors.surfaceContainerHigh,
            borderRadius: theme.shape.medium,
            paddingLeft: theme.space.lg,
            paddingRight: theme.space.xs,
            paddingTop: theme.space.xs,
            paddingBottom: theme.space.sm,
          },
        ]}
      >
        <View style={[styles.header, {gap: theme.space.sm}]}>
          <Text variant="titleMedium" style={styles.title}>{CONSENT_COPY.title}</Text>
          <IconButton icon="close" label={CONSENT_COPY.close} onPress={() => answerConsentPrompt(false)}/>
        </View>
        <View style={{paddingRight: theme.space.md, gap: theme.space.xs}}>
          <Text variant="bodyMedium" color="onSurfaceVariant">{CONSENT_COPY.body}</Text>
          <View style={[styles.policy, {marginLeft: -theme.space.md}]}>
            <Button variant="text" label={CONSENT_COPY.policy} {...externalLink(PRIVACY_URL)}/>
          </View>
        </View>
        <View style={[styles.actions, {gap: theme.space.sm, paddingRight: theme.space.sm}]}>
          <Button variant="text" label={CONSENT_COPY.notNow} onPress={() => answerConsentPrompt(false)}/>
          <Button variant="tonal" label={CONSENT_COPY.allow} onPress={() => answerConsentPrompt(true)}/>
        </View>
      </View>
    </View>
  );
}

export function ConsentPrompt(): JSX.Element | null {
  const consent = useConsent();
  const welcomed = useWelcomeConfirmed();
  const deferred = useConsentPromptDeferred();
  const playerOpen = usePlayerOpen();
  const plusSheetOpen = usePlusSheetOpen();
  const hydrated = useHydrated();
  const pathname = usePathname();
  const due = welcomed && consentPromptDue(consent) && !deferred;
  const visible = hydrated && due && !playerOpen && !plusSheetOpen;

  useEffect(() => {
    if (due) observeConsentPath(pathname, visible);
  }, [due, pathname, visible]);

  useEffect(() => (visible ? watchConsentPromptTime() : undefined), [visible]);

  useEffect(() => {
    if (!visible) setOverlayHeight(CONSENT_OVERLAY_SOURCE, null);
    return () => setOverlayHeight(CONSENT_OVERLAY_SOURCE, null);
  }, [visible]);

  return visible ? <ConsentCard/> : null;
}

const styles = StyleSheet.create({
  anchor: {position: 'absolute', pointerEvents: 'box-none'},
  header: {flexDirection: 'row', alignItems: 'center'},
  title: {flex: 1},
  policy: {alignItems: 'flex-start'},
  actions: {flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center'},
});
