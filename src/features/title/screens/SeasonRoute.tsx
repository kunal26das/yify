import {useLocalSearchParams, useRouter} from 'expo-router';
import type {JSX} from 'react';
import {useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {pageTitle} from '@/core/config/seo';
import {localToday} from '@/core/domain/dates';
import type {TitleKey} from '@/core/domain/keys';
import {seasonHref, titleHref} from '@/core/navigation/hrefs';
import {Artwork} from '@/core/ui/components/Artwork';
import {Chip} from '@/core/ui/components/Chip';
import {railGutter} from '@/core/ui/components/Rail';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {Touchable} from '@/core/ui/components/Touchable';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {EPISODE_STILL_WIDTH, EpisodeRow} from '../components/EpisodeRow';
import {ErrorPage, NotFoundPage, OfflinePage} from '../components/PageStates';
import {SeasonPickerSheet} from '../components/SeasonPickerSheet';
import {useSeason} from '../hooks/useSeason';
import {useTitle} from '../hooks/useTitle';
import {ExpandableText} from '../public/ExpandableText';
import {
  OVERVIEW_LINES,
  overviewLimit,
  parseSeasonNumber,
  routeTitleKey,
  SEASON_COPY,
  seasonLabel,
  seasonSummaryLine,
  slugFromRouteId,
} from '../titleModel';

export const SEASON_POSTER_WIDTH = 96;
const SKELETON_EPISODES = 4;

interface SeasonScreenProps {
  titleKey: TitleKey;
  seasonNumber: number;
  routeSlug: string;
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
          <Skeleton shape="rect" width={EPISODE_STILL_WIDTH} aspectRatio={16 / 9} radius="small"/>
          <View style={[styles.grow, {gap: theme.space.xs}]}>
            <Skeleton shape="text" width="70%" height={18}/>
            <Skeleton shape="text" width="45%" height={14}/>
            <Skeleton shape="text" width="100%" lines={2}/>
          </View>
        </View>
      ))}
    </View>
  );
}

function SeasonScreen({titleKey, seasonNumber, routeSlug}: SeasonScreenProps) {
  const theme = useTheme();
  const router = useRouter();
  const windowClass = useWindowClass() ?? 'compact';
  const show = useTitle(titleKey);
  const view = useSeason(titleKey, seasonNumber);
  const [pickerOpen, setPickerOpen] = useState(false);
  const label = seasonLabel(seasonNumber);

  if (view.status === 'not_found') return <NotFoundPage title={SEASON_COPY.notFound}/>;
  if (view.status === 'error') return <ErrorPage title={SEASON_COPY.error} onRetry={view.retry}/>;
  if (view.status === 'offline') return <OfflinePage/>;

  const showName = show.header?.title ?? null;
  const slug = show.header?.slug ?? routeSlug;
  const seasons = show.details?.type === 'tv' ? show.details.seasons : [];
  const season = view.season;
  const today = localToday();
  const gutter = railGutter(theme.layout.gutter[windowClass]);

  const choose = (next: number) => {
    setPickerOpen(false);
    if (next !== seasonNumber) router.replace(seasonHref(titleKey, slug, next));
  };

  return (
    <ScreenScaffold
      title={label}
      documentTitle={pageTitle(showName === null ? label : `${label} — ${showName}`)}
      width="reading"
      topBar={<TopAppBar variant="small" title={label} back/>}
    >
      <ScrollView contentContainerStyle={{paddingBottom: theme.space.huge}}>
        <View style={[gutter, {gap: theme.space.md, paddingTop: theme.space.xs}]}>
          {showName === null ? (
            <Skeleton shape="text" width={160} height={20}/>
          ) : (
            <Touchable href={titleHref(titleKey, slug)} role="link" shape="extraSmall" contentColor="primary" style={[styles.showLink, {minHeight: theme.layout.minTouchTarget}]}>
              <Text variant="bodyMedium" color="primary" style={styles.underline}>{showName}</Text>
            </Touchable>
          )}
          <View style={[styles.row, {gap: theme.space.lg}]}>
            {season === null ? (
              <Skeleton shape="rect" width={SEASON_POSTER_WIDTH} aspectRatio={2 / 3}/>
            ) : (
              <Artwork kind="poster" path={season.posterPath} size="w185" width={SEASON_POSTER_WIDTH} alt={`Poster for ${label}`} fallbackLabel={label}/>
            )}
            <View style={[styles.grow, styles.start, {gap: theme.space.sm}]}>
              {season === null ? (
                <Skeleton shape="text" width="60%" height={16}/>
              ) : (
                <Text variant="bodyMedium" color="onSurfaceVariant">{seasonSummaryLine(season)}</Text>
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
          {season !== null && season.overview.trim() !== '' ? (
            <ExpandableText text={season.overview} lines={OVERVIEW_LINES} limit={overviewLimit(windowClass, OVERVIEW_LINES)} variant="bodyMedium"/>
          ) : null}
        </View>
        <View style={[gutter, {paddingTop: theme.space.md}]}>
          {season === null ? (
            <EpisodeSkeletons/>
          ) : season.episodes.length === 0 ? (
            <Text variant="bodyMedium" color="onSurfaceVariant">{SEASON_COPY.empty}</Text>
          ) : (
            <View role="list">
              {season.episodes.map((episode) => (
                <View role="listitem" key={episode.id}>
                  <EpisodeRow episode={episode} today={today}/>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
      <SeasonPickerSheet open={pickerOpen} onClose={() => setPickerOpen(false)} seasons={seasons} current={seasonNumber} onSelect={choose}/>
    </ScreenScaffold>
  );
}

export function SeasonRoute(): JSX.Element {
  const params = useLocalSearchParams<{id?: string; season?: string}>();
  const key = routeTitleKey('tv', params.id);
  const seasonNumber = parseSeasonNumber(params.season);
  if (key === null || seasonNumber === null) return <NotFoundPage title={SEASON_COPY.notFound}/>;
  return <SeasonScreen key={`${key}:${seasonNumber}`} titleKey={key} seasonNumber={seasonNumber} routeSlug={slugFromRouteId(params.id)}/>;
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'flex-start'},
  grow: {flex: 1, minWidth: 0},
  start: {alignItems: 'flex-start'},
  showLink: {justifyContent: 'center', alignSelf: 'flex-start'},
  underline: {textDecorationLine: 'underline'},
});
