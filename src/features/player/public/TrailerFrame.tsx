import type {JSX, ReactNode} from 'react';
import {useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, StatusBar, StyleSheet, useWindowDimensions, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {APP_NAME} from '@/core/config/app';
import {PRIVACY_URL} from '@/core/config/legal';
import type {TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {Preferences} from '@/core/domain/preferences';
import type {Video} from '@/core/domain/title';
import {contentId, track} from '@/core/platform/telemetry/events';
import {reportOperation} from '@/core/platform/telemetry/operations';
import {Artwork, ARTWORK_ASPECT} from '@/core/ui/components/Artwork';
import {Button} from '@/core/ui/components/Button';
import {Scrim} from '@/core/ui/components/Scrim';
import {DIALOG_MAX_HEIGHT, DIALOG_WIDTH, Sheet} from '@/core/ui/components/Sheet';
import {Heading, Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import type {ImageSize} from '@/core/ui/images';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {setPlayerOpen} from '@/core/ui/overlays';
import {tokens} from '@/core/ui/theme/tokens';
import {useTheme} from '@/core/ui/theme/useTheme';
import {reportTrailerState} from '@/features/monetization/public/ads';
import {setConsent, useConsent} from '@/features/settings/public/consent';
import {usePreferences} from '@/features/settings/public/preferences';
import type {PlayerStart} from '../playerStart';
import {AUTOPLAY_BLOCKED_MS, PLAYER_START_OPERATION, playerStartOutcome, playerStartResult} from '../playerStart';
import {externalLinkProps} from '../platform/externalLink';
import {TrailerPlayer} from '../platform/TrailerPlayer';
import type {YouTubeErrorCode} from '../youtubeErrors';

export interface TrailerFrameProps {
  open: boolean;
  onClose: () => void;
  video: Video;
  title: string;
  titleKey: TitleKey;
  surface: 'title' | 'home';
  backdropPath?: string | null;
}

export type TrailerPresentation = 'fullscreen' | 'dialog';

export const TRAILER_COPY = {
  consentTitle: 'Trailers play from YouTube',
  consentBody: `YouTube receives your IP address and what you watch, and may set cookies. By playing, you agree to the ${APP_NAME} Privacy Policy and the YouTube Terms of Service.`,
  play: 'Play trailer',
  notNow: 'Not now',
  privacyPolicy: `${APP_NAME} Privacy Policy`,
  youtubeTerms: 'YouTube Terms of Service',
  googlePrivacy: 'Google Privacy Policy',
  cantPlay: "This trailer can't play here.",
  couldntLoad: "Couldn't load the trailer.",
  watchOnYouTube: 'Watch on YouTube',
  close: 'Close',
  tryAgain: 'Try again',
} as const;

export const YOUTUBE_TERMS_URL = 'https://www.youtube.com/t/terms';
export const GOOGLE_PRIVACY_URL = 'https://policies.google.com/privacy';
export const MIN_PLAYER_SIZE = 200;
export const DIALOG_MIN_WINDOW_HEIGHT = 480;

export const TRAILER_MEDIA_ID = 'trailer-media';

const MEDIA_BLACK = tokens.colors.dark.surfaceContainerLowest;
const PANEL_MAX_WIDTH = 560;
const LINK_MIN_HEIGHT = 48;

type Failure = 'error' | 'timeout';

interface Box {
  width: number;
  height: number;
}

interface Stage extends Box {
  left: number;
  right: number;
}

export function youtubeWatchUrl(key: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(key)}`;
}

export function trailerPresentation(windowClass: WindowClass | null, windowHeight: number): TrailerPresentation {
  return windowClass === null || windowClass === 'compact' || windowHeight < DIALOG_MIN_WINDOW_HEIGHT ? 'fullscreen' : 'dialog';
}

export function playerSize(availableWidth: number, availableHeight: number): {width: number; height: number} {
  const width = Math.floor(Math.max(MIN_PLAYER_SIZE, Math.min(availableWidth, (availableHeight * 16) / 9)));
  return {width, height: Math.floor(Math.max(MIN_PLAYER_SIZE, (width * 9) / 16))};
}

function coverWidth(box: Box): number {
  return Math.ceil(Math.max(box.width, box.height * ARTWORK_ASPECT.backdrop));
}

function selectCaptions(preferences: Preferences): boolean {
  return preferences.trailerCaptions;
}

function Panel({children}: {children: ReactNode}) {
  const theme = useTheme();
  return (
    <View style={[styles.panelRow, {padding: theme.space.lg}]}>
      <View
        style={[
          styles.panel,
          {
            gap: theme.space.md,
            padding: theme.space.xl,
            borderRadius: theme.shape.extraLarge,
            backgroundColor: theme.colors.surfaceContainerHigh,
          },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

function PolicyLink({label, url}: {label: string; url: string}) {
  const theme = useTheme();
  return (
    <Touchable
      {...externalLinkProps(url)}
      accessibilityRole="link"
      contentColor="primary"
      shape="extraSmall"
      style={[styles.link, {minHeight: LINK_MIN_HEIGHT, paddingHorizontal: theme.space.xs}]}
    >
      <Text variant="bodyMedium" color="primary" style={styles.underline}>{label}</Text>
    </Touchable>
  );
}

function ConsentPanel({onPlay, onNotNow}: {onPlay: () => void; onNotNow: () => void}) {
  const theme = useTheme();
  return (
    <Panel>
      <Heading level={3} variant="titleLarge">{TRAILER_COPY.consentTitle}</Heading>
      <Text variant="bodyMedium" color="onSurfaceVariant">{TRAILER_COPY.consentBody}</Text>
      <View style={[styles.links, {columnGap: theme.space.sm, marginHorizontal: -theme.space.xs}]}>
        <PolicyLink label={TRAILER_COPY.privacyPolicy} url={PRIVACY_URL}/>
        <PolicyLink label={TRAILER_COPY.youtubeTerms} url={YOUTUBE_TERMS_URL}/>
        <PolicyLink label={TRAILER_COPY.googlePrivacy} url={GOOGLE_PRIVACY_URL}/>
      </View>
      <View style={[styles.actions, {gap: theme.space.sm}]}>
        <Button label={TRAILER_COPY.notNow} variant="text" onPress={onNotNow}/>
        <Button label={TRAILER_COPY.play} icon="play_arrow" onPress={onPlay}/>
      </View>
    </Panel>
  );
}

function FailurePanel({message, children}: {message: string; children: ReactNode}) {
  const theme = useTheme();
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return (
    <Panel>
      <View role="alert">
        <Text variant="titleMedium">{message}</Text>
      </View>
      <View style={[styles.actions, {gap: theme.space.sm}]}>{children}</View>
    </Panel>
  );
}

interface SessionProps {
  video: Video;
  titleKey: TitleKey;
  surface: 'title' | 'home';
  backdropPath: string | null;
  backdropSize: ImageSize;
  onClose: () => void;
  size: Box;
  stage: Stage | null;
}

function TrailerSession({video, titleKey, surface, backdropPath, backdropSize, onClose, size, stage}: SessionProps) {
  const theme = useTheme();
  const consent = useConsent();
  const captions = usePreferences(selectCaptions);
  const [agreed, setAgreed] = useState(consent.youtube);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reported = useRef(false);
  const playing = useRef(false);
  const blockedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setPlayerOpen(true);
    reportTrailerState('requested');
    return () => {
      if (blockedTimer.current !== null) clearTimeout(blockedTimer.current);
      reportTrailerState('stopped');
      setPlayerOpen(false);
    };
  }, []);

  const clearBlocked = () => {
    if (blockedTimer.current === null) return;
    clearTimeout(blockedTimer.current);
    blockedTimer.current = null;
  };
  const report = (start: PlayerStart) => {
    if (reported.current) return;
    reported.current = true;
    reportOperation(PLAYER_START_OPERATION, playerStartOutcome(start), {attributes: {result: playerStartResult(start), surface}});
  };
  const onReady = () => {
    clearBlocked();
    blockedTimer.current = setTimeout(() => {
      blockedTimer.current = null;
      if (!playing.current) report({kind: 'blocked'});
    }, AUTOPLAY_BLOCKED_MS);
  };
  const onPlaying = () => {
    clearBlocked();
    report({kind: 'playing'});
    if (playing.current) return;
    playing.current = true;
    reportTrailerState('playing');
    const parsed = parseTitleKey(titleKey);
    if (parsed !== null) track({name: 'trailer_start', params: {content_type: parsed.type, content_id: contentId(parsed.type, parsed.id), surface}});
  };
  const onError = (code: YouTubeErrorCode) => {
    clearBlocked();
    report({kind: 'error', code});
    setFailure('error');
  };
  const onLoadTimeout = () => {
    clearBlocked();
    report({kind: 'api_timeout'});
    setFailure('timeout');
  };
  const accept = () => {
    setConsent({youtube: true});
    setAgreed(true);
  };
  const retry = () => {
    reported.current = false;
    setFailure(null);
    setAttempt((value) => value + 1);
  };

  const phase = failure ?? (agreed || consent.youtube ? 'player' : 'consent');
  const watch = externalLinkProps(youtubeWatchUrl(video.key), {external: true});
  const live = phase === 'player';
  const frame = stage ?? size;
  const media = live
    ? {width: size.width, height: size.height}
    : stage !== null ? {alignSelf: 'stretch' as const, minHeight: stage.height} : {width: size.width, minHeight: size.height};

  return (
    <View
      style={stage !== null
        ? [styles.stage, {minHeight: stage.height}, live ? {paddingVertical: theme.space.lg, paddingLeft: stage.left, paddingRight: stage.right} : null]
        : {marginHorizontal: -theme.space.xl, marginBottom: theme.shape.extraLarge - theme.space.lg}}
    >
      {stage !== null ? <StatusBar hidden animated={false}/> : null}
      <View testID={TRAILER_MEDIA_ID} style={[styles.media, media, {backgroundColor: MEDIA_BLACK}]}>
        {live ? (
          <TrailerPlayer
            key={attempt}
            videoId={video.key}
            width={size.width}
            height={size.height}
            captions={captions}
            onReady={onReady}
            onPlaying={onPlaying}
            onError={onError}
            onLoadTimeout={onLoadTimeout}
          />
        ) : (
          <>
            {backdropPath !== null ? (
              <View style={[StyleSheet.absoluteFill, styles.cover]}>
                <Artwork kind="backdrop" path={backdropPath} size={backdropSize} width={coverWidth(frame)} alt="" decorative rounded="none"/>
              </View>
            ) : null}
            <Scrim tone="mediaScrim"/>
            <View style={stage === null ? null : {paddingLeft: stage.left, paddingRight: stage.right}}>
              {phase === 'consent' ? <ConsentPanel onPlay={accept} onNotNow={onClose}/> : null}
              {phase === 'error' ? (
                <FailurePanel message={TRAILER_COPY.cantPlay}>
                  <Button label={TRAILER_COPY.close} variant="text" onPress={onClose}/>
                  <Button label={TRAILER_COPY.watchOnYouTube} icon="open_in_new" variant="tonal" {...watch}/>
                </FailurePanel>
              ) : null}
              {phase === 'timeout' ? (
                <FailurePanel message={TRAILER_COPY.couldntLoad}>
                  <Button label={TRAILER_COPY.watchOnYouTube} icon="open_in_new" variant="text" {...watch}/>
                  <Button label={TRAILER_COPY.tryAgain} icon="refresh" variant="tonal" onPress={retry}/>
                </FailurePanel>
              ) : null}
            </View>
          </>
        )}
      </View>
    </View>
  );
}

export function TrailerFrame({open, onClose, video, title, titleKey, surface, backdropPath = null}: TrailerFrameProps): JSX.Element | null {
  const theme = useTheme();
  const windowClass = useWindowClass();
  const viewport = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const presentation = trailerPresentation(windowClass, viewport.height);
  const header = theme.layout.topAppBarHeight;
  const stage = presentation === 'fullscreen'
    ? {width: viewport.width, height: viewport.height - insets.top - insets.bottom - header, left: insets.left, right: insets.right}
    : null;
  const size = stage !== null
    ? playerSize(stage.width - stage.left - stage.right, stage.height - 2 * theme.space.lg)
    : playerSize(Math.min(DIALOG_WIDTH.wide, viewport.width - theme.space.xxl), viewport.height * DIALOG_MAX_HEIGHT - header - theme.shape.extraLarge);
  return (
    <Sheet open={open} onClose={onClose} title={`Trailer: ${title}`} presentation={presentation} width="wide">
      {open ? (
        <TrailerSession
          video={video}
          titleKey={titleKey}
          surface={surface}
          backdropPath={backdropPath}
          backdropSize={windowClass === 'expanded' ? 'w1280' : 'w780'}
          onClose={onClose}
          size={size}
          stage={stage}
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stage: {flexGrow: 1, justifyContent: 'center', alignItems: 'center'},
  media: {alignSelf: 'center', justifyContent: 'center', overflow: 'hidden'},
  cover: {alignItems: 'center', justifyContent: 'center'},
  panelRow: {alignSelf: 'stretch', alignItems: 'center'},
  panel: {width: '100%', maxWidth: PANEL_MAX_WIDTH},
  links: {flexDirection: 'row', flexWrap: 'wrap'},
  link: {justifyContent: 'center'},
  underline: {textDecorationLine: 'underline'},
  actions: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center'},
});
