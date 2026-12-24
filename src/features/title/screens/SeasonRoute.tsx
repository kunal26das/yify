import {useLocalSearchParams, useRouter} from 'expo-router';
import type {JSX} from 'react';
import {useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {pageTitle} from '@/core/config/seo';
import type {TitleKey} from '@/core/domain/keys';
import {seasonHref, titleHref} from '@/core/navigation/hrefs';
import {Chip} from '@/core/ui/components/Chip';
import {railGutter} from '@/core/ui/components/Rail';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {Touchable} from '@/core/ui/components/Touchable';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useHydrated, useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {DownloadsNoticeSheet} from '../components/DownloadsNoticeSheet';
import {EpisodeRow} from '../components/EpisodeRow';
import {ErrorPage, NotFoundPage, OfflinePage, TitleTemplatePage} from '../components/PageStates';
import {SeasonPickerSheet} from '../components/SeasonPickerSheet';
import {useSeason} from '../hooks/useSeason';
import {useShow} from '../hooks/useTitle';
import {showName, useShowArtwork} from '../public/showArtwork';
import type {NoticeRelease} from '../titleModel';
import {parseSeasonNumber, routeTitleKey, SEASON_COPY, seasonLabel, seasonSummaryLine} from '../titleModel';

const SKELETON_EPISODES = 4;

interface SeasonScreenProps {
  titleKey: TitleKey;
  seasonNumber: number;
}

export function seasonChipLabel(label: string): string {
  return `${label}. Change season`;
}

function EpisodeSkeletons() {
  const theme = useTheme();
  return (
    <View aria-busy style={{gap: theme.space.md, paddingVertical: theme.space.sm}}>
      <VisuallyHidden>{SEASON_COPY.loading}</VisuallyHidden>
      {Array.from({length: SKELETON_EPISODES}, (_, index) => (
        <View key={index} style={[styles.row, {gap: theme.space.lg}]}>
          <Skeleton shape="rect" width={72} height={28} radius="small"/>
          <View style={[styles.grow, {gap: theme.space.xs}]}>
            <Skeleton shape="text" width="80%" height={16}/>
            <Skeleton shape="text" width="50%" height={14}/>
          </View>
        </View>
      ))}
    </View>
  );
}

function SeasonScreen({titleKey, seasonNumber}: SeasonScreenProps) {
  const theme = useTheme();
  const router = useRouter();
  const windowClass = useWindowClass() ?? 'compact';
  const show = useShow(titleKey);
  const view = useSeason(titleKey, seasonNumber);
  const artwork = useShowArtwork(show.details === null ? [] : [show.details.imdbId]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notice, setNotice] = useState<NoticeRelease | null>(null);
  const label = seasonLabel(seasonNumber);

  if (view.status === 'not_found') return <NotFoundPage title={SEASON_COPY.notFound} body={SEASON_COPY.notFoundBody}/>;
  if (view.status === 'error') return <ErrorPage title={SEASON_COPY.error} onRetry={view.retry}/>;
  if (view.status === 'offline') return <OfflinePage/>;

  const details = show.details;
  const name = details === null ? null : showName(details, artwork.get(details.imdbId) ?? null);
  const showHref = titleHref(titleKey, details?.slug ?? '');
  const seasons = details?.seasons ?? [];
  const episodes = view.episodes;
  const gutter = railGutter(theme.layout.gutter[windowClass]);

  const choose = (next: number) => {
    setPickerOpen(false);
    if (next !== seasonNumber) router.replace(seasonHref(titleKey, next));
  };

  return (
    <ScreenScaffold
      title={label}
      documentTitle={pageTitle(name === null ? label : `${label} — ${name}`)}
      width="reading"
      topBar={<TopAppBar variant="small" title={label} back parentHref={showHref}/>}
    >
      <ScrollView contentContainerStyle={{paddingBottom: theme.space.huge}}>
        <View style={[gutter, {gap: theme.space.md, paddingTop: theme.space.xs}]}>
          {name === null ? (
            <Skeleton shape="text" width={160} height={20}/>
          ) : (
            <Touchable href={showHref} role="link" shape="extraSmall" contentColor="primary" style={[styles.showLink, {minHeight: theme.layout.minTouchTarget}]}>
              <Text variant="bodyMedium" color="primary" style={styles.underline}>{name}</Text>
            </Touchable>
          )}
          <View style={[styles.row, styles.center, {gap: theme.space.lg}]}>
            {episodes === null ? (
              <Skeleton shape="text" width={120} height={16}/>
            ) : (
              <Text variant="bodyMedium" color="onSurfaceVariant">{seasonSummaryLine(episodes)}</Text>
            )}
            <Chip
              kind="dropdown"
              label={label}
              expanded={pickerOpen}
              disabled={seasons.length === 0}
              accessibilityLabel={seasonChipLabel(label)}
              onPress={() => setPickerOpen(true)}
            />
          </View>
        </View>
        <View style={[gutter, {paddingTop: theme.space.md}]}>
          {episodes === null ? (
            <EpisodeSkeletons/>
          ) : episodes.length === 0 ? (
            <Text variant="bodyMedium" color="onSurfaceVariant">{SEASON_COPY.empty}</Text>
          ) : (
            <View role="list">
              {episodes.map((episode) => (
                <View role="listitem" key={episode.id}>
                  <EpisodeRow episode={episode} onOpen={setNotice}/>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
      <SeasonPickerSheet open={pickerOpen} onClose={() => setPickerOpen(false)} seasons={seasons} current={seasonNumber} onSelect={choose}/>
      <DownloadsNoticeSheet release={notice} onClose={() => setNotice(null)}/>
    </ScreenScaffold>
  );
}

export function SeasonRoute(): JSX.Element {
  const params = useLocalSearchParams<{id?: string; season?: string}>();
  const hydrated = useHydrated();
  if (!hydrated) return <TitleTemplatePage/>;
  const key = routeTitleKey('tv', params.id);
  const seasonNumber = parseSeasonNumber(params.season);
  if (key === null || seasonNumber === null) return <NotFoundPage title={SEASON_COPY.notFound} body={SEASON_COPY.notFoundBody}/>;
  return <SeasonScreen key={`${key}:${seasonNumber}`} titleKey={key} seasonNumber={seasonNumber}/>;
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'flex-start'},
  center: {alignItems: 'center', flexWrap: 'wrap'},
  grow: {flex: 1, minWidth: 0},
  showLink: {justifyContent: 'center', alignSelf: 'flex-start'},
  underline: {textDecorationLine: 'underline'},
});
