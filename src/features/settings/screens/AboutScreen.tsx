import {Image} from 'expo-image';
import {useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {APP_NAME, SITE_ORIGIN} from '@/core/config/app';
import {GUIDE_URL, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL} from '@/core/config/legal';
import {STATIC_PAGE_NAMES, staticPageTitle} from '@/core/config/seo';
import {mailtoUrl} from '@/core/platform/openUrl';
import type {DiagnosticKind} from '@/core/platform/telemetry/diagnostics';
import {DIAGNOSTICS_ENABLED, triggerDiagnostic} from '@/core/platform/telemetry/diagnostics';
import {Button} from '@/core/ui/components/Button';
import {ListItem} from '@/core/ui/components/ListItem';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {Touchable} from '@/core/ui/components/Touchable';
import {useTheme} from '@/core/ui/theme/useTheme';
import {versionLine} from '../appVersion';
import type {LinkProps} from '../platform/links';
import {externalLink} from '../platform/links';

const TMDB_LOGO = require('@assets/attribution/tmdb.svg');

export const ABOUT_COPY = {
  tagline: 'Find what to watch and where to stream it.',
  dataSources: 'Data sources',
  tmdbLabel: 'TMDB',
  tmdbNotice: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
  justWatch: 'Streaming availability data by JustWatch.',
  justWatchLink: 'JustWatch',
  youtube: "Trailers play in the YouTube player. YouTube's Terms of Service and Google's Privacy Policy apply.",
  youtubeTerms: 'YouTube Terms of Service',
  googlePrivacy: 'Google Privacy Policy',
  disclaimer: `${APP_NAME} does not host, stream or sell movies or TV shows. To watch a title, use one of the services listed under Where to watch.`,
  guide: `How ${APP_NAME} works`,
  privacy: 'Privacy policy',
  terms: 'Terms of use',
  licenses: 'Open-source licenses',
  report: 'Report a problem',
  reportSubject: `${APP_NAME} problem report`,
  copyright: 'Copyright concerns',
  copyrightSubject: `${APP_NAME} copyright concern`,
} as const;

export const ABOUT_LINKS = {
  tmdb: 'https://www.themoviedb.org',
  justWatch: 'https://www.justwatch.com',
  youtubeTerms: 'https://www.youtube.com/t/terms',
  googlePrivacy: 'https://policies.google.com/privacy',
  licenses: `${SITE_ORIGIN}/licenses.html`,
} as const;

export const DIAGNOSTIC_TAPS = 7;

export const DIAGNOSTIC_BUTTONS: readonly {kind: DiagnosticKind; label: string}[] = [
  {kind: 'js_fatal', label: 'JS crash'},
  {kind: 'native_java', label: 'Native crash'},
  {kind: 'native_ndk', label: 'NDK crash'},
];

const LOGO = {width: 154, height: 20};

function mailLink(subject: string): LinkProps | null {
  const url = mailtoUrl(SUPPORT_EMAIL, subject);
  return url === undefined ? null : externalLink(url);
}

function VersionLine() {
  const [taps, setTaps] = useState(0);
  const line = versionLine();
  if (!DIAGNOSTICS_ENABLED) return <Text variant="bodyMedium" color="onSurfaceVariant">{line}</Text>;
  return (
    <View>
      <Touchable onPress={() => setTaps((count) => count + 1)} style={styles.start}>
        <Text variant="bodyMedium" color="onSurfaceVariant">{line}</Text>
      </Touchable>
      {taps >= DIAGNOSTIC_TAPS ? (
        <View style={styles.wrap}>
          {DIAGNOSTIC_BUTTONS.map((button) => (
            <Button key={button.kind} variant="outlined" label={button.label} onPress={() => triggerDiagnostic(button.kind)}/>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function AboutScreen() {
  const theme = useTheme();
  const title = STATIC_PAGE_NAMES.about;
  const report = mailLink(ABOUT_COPY.reportSubject);
  const copyright = mailLink(ABOUT_COPY.copyrightSubject);
  const section = {paddingHorizontal: theme.space.lg, gap: theme.space.sm};
  return (
    <ScreenScaffold title={title} documentTitle={staticPageTitle('about')} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      <ScrollView contentContainerStyle={{paddingVertical: theme.space.lg, gap: theme.space.xl}}>
        <View style={section}>
          <Text variant="headlineMedium">{APP_NAME}</Text>
          <VersionLine/>
          <Text variant="bodyMedium">{ABOUT_COPY.tagline}</Text>
        </View>
        <View style={section}>
          <SectionHeader title={ABOUT_COPY.dataSources}/>
          <Touchable {...externalLink(ABOUT_LINKS.tmdb)} aria-label={ABOUT_COPY.tmdbLabel} style={[styles.start, {paddingVertical: theme.space.sm}]}>
            <View role="img" aria-label={ABOUT_COPY.tmdbLabel} style={{width: LOGO.width, height: LOGO.height}}>
              <Image source={TMDB_LOGO} contentFit="contain" accessible={false} alt="" style={StyleSheet.absoluteFill}/>
            </View>
          </Touchable>
          <Text variant="bodyMedium">{ABOUT_COPY.tmdbNotice}</Text>
          <Text variant="bodyMedium">{ABOUT_COPY.justWatch}</Text>
          <View style={[styles.wrap, {marginLeft: -theme.space.md}]}>
            <Button variant="text" label={ABOUT_COPY.justWatchLink} trailingIcon="open_in_new" {...externalLink(ABOUT_LINKS.justWatch)}/>
          </View>
          <Text variant="bodyMedium">{ABOUT_COPY.youtube}</Text>
          <View style={[styles.wrap, {marginLeft: -theme.space.md}]}>
            <Button variant="text" label={ABOUT_COPY.youtubeTerms} trailingIcon="open_in_new" {...externalLink(ABOUT_LINKS.youtubeTerms)}/>
            <Button variant="text" label={ABOUT_COPY.googlePrivacy} trailingIcon="open_in_new" {...externalLink(ABOUT_LINKS.googlePrivacy)}/>
          </View>
        </View>
        <View style={section}>
          <Text variant="bodyMedium">{ABOUT_COPY.disclaimer}</Text>
        </View>
        <View>
          <ListItem headline={ABOUT_COPY.guide} leading={{kind: 'icon', icon: 'open_in_new'}} {...externalLink(GUIDE_URL)}/>
          <ListItem headline={ABOUT_COPY.privacy} leading={{kind: 'icon', icon: 'open_in_new'}} {...externalLink(PRIVACY_URL)}/>
          <ListItem headline={ABOUT_COPY.terms} leading={{kind: 'icon', icon: 'open_in_new'}} {...externalLink(TERMS_URL)}/>
          <ListItem headline={ABOUT_COPY.licenses} leading={{kind: 'icon', icon: 'open_in_new'}} {...externalLink(ABOUT_LINKS.licenses)}/>
          {report ? <ListItem headline={ABOUT_COPY.report} leading={{kind: 'icon', icon: 'open_in_new'}} {...report}/> : null}
          {copyright ? <ListItem headline={ABOUT_COPY.copyright} leading={{kind: 'icon', icon: 'open_in_new'}} {...copyright}/> : null}
        </View>
      </ScrollView>
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  start: {alignSelf: 'flex-start'},
  wrap: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
});
