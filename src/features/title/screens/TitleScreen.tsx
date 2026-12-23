import {useRouter} from 'expo-router';
import type {JSX} from 'react';
import {useEffect, useState} from 'react';
import {StyleSheet, useWindowDimensions, View} from 'react-native';
import Animated, {useAnimatedScrollHandler, useSharedValue} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {pageTitle, titleDocumentTitle} from '@/core/config/seo';
import type {MovieGenre, MovieTitle, Release, ShowSeasonSummary} from '@/core/domain/catalog';
import {localToday} from '@/core/domain/dates';
import type {TitleKey} from '@/core/domain/keys';
import {titleKeyId, titleKeyType} from '@/core/domain/keys';
import type {TitleSummary, Video} from '@/core/domain/title';
import {shareUrl, titleHref} from '@/core/navigation/hrefs';
import {shareLink} from '@/core/platform/share';
import {contentId, track} from '@/core/platform/telemetry/events';
import {ActionSheet} from '@/core/ui/components/ActionSheet';
import type {ActionSheetAction} from '@/core/ui/components/ActionSheet';
import {Rail, railGutter} from '@/core/ui/components/Rail';
import type {RailItem, RailPersonItem} from '@/core/ui/components/Rail';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {showSnackbar, useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {getSession} from '@/features/account/public/session';
import {AddToListSheet} from '@/features/library/public/AddToListSheet';
import {logWatch, useWatched} from '@/features/library/public/diary';
import {DiarySheet} from '@/features/library/public/DiarySheet';
import {removeFromWatchlist, restoreWatchlistEntry, toggleWatchlist, useInWatchlist} from '@/features/library/public/watchlist';
import {TrailerFrame} from '@/features/player/public/TrailerFrame';
import {DetailsList} from '../components/DetailsList';
import {DownloadsNoticeSheet} from '../components/DownloadsNoticeSheet';
import {ImageViewer} from '../components/ImageViewer';
import {ErrorPage, MovieNotFoundPage, OfflinePage, ShowNotFoundPage, ShowUnavailablePage} from '../components/PageStates';
import {ReleaseGrid} from '../components/ReleaseGrid';
import {SeasonRail, SeasonsUnavailable} from '../components/SeasonRail';
import {SimilarList} from '../components/SimilarList';
import {TitleActions} from '../components/TitleActions';
import {backdropHeight, TitleHeader} from '../components/TitleHeader';
import {WhereToWatch} from '../components/WhereToWatch';
import {useLibraryBackfill} from '../hooks/useLibraryBackfill';
import {useRecordView} from '../hooks/useRecordView';
import {useReleases} from '../hooks/useReleases';
import type {DetailsView} from '../hooks/useTitle';
import {useMovie, useShow} from '../hooks/useTitle';
import {BAR_HIDDEN_WHEN_EXPANDED, CAN_COPY_LINK, copyLink} from '../platform/titlePlatform';
import {ExpandableText} from '../public/ExpandableText';
import {showTitleSummary, useShowArtwork} from '../public/showArtwork';
import {useAvailability} from '../public/useAvailability';
import {useOpenMedia} from '../public/useOpenMedia';
import {isSignInHintShown, markSignInHintShown} from '../stores/titleUi';
import type {DetailRow, NoticeRelease, TitleImage} from '../titleModel';
import {
  castItems,
  movieDetailRows,
  movieMeta,
  movieNotice,
  OVERVIEW_LINES,
  overviewLimit,
  shareMessage,
  showMeta,
  snapshotOf,
  stillItems,
  TITLE_COPY,
  titleImages,
} from '../titleModel';

export interface TitlePageModel {
  key: TitleKey;
  header: TitleSummary | null;
  loading: boolean;
  meta: string;
  genres: readonly MovieGenre[] | null | undefined;
  trailer: Video | null;
  overview: string;
  cast: RailPersonItem[] | null;
  seasons: readonly ShowSeasonSummary[] | null;
  releasesFailed: boolean;
  images: TitleImage[];
  facts: DetailRow[] | null;
  similar: MovieTitle['recommendations'] | null;
  refreshFailed: boolean;
  retry: () => void;
}

interface DiaryRequest {
  entryId: string | null;
  startNew: boolean;
}

export const TITLE_BODY_MAX_WIDTH = 1080;
const WATCHLIST_SURFACE = 'other';

function Overview({text, windowClass}: {text: string; windowClass: WindowClass}) {
  const theme = useTheme();
  if (text.trim() === '') return null;
  return (
    <View style={[styles.section, {gap: theme.space.sm}, railGutter(theme.layout.gutter[windowClass])]}>
      <SectionHeader title={TITLE_COPY.overview}/>
      <ExpandableText text={text} lines={OVERVIEW_LINES} limit={overviewLimit(windowClass, OVERVIEW_LINES)}/>
    </View>
  );
}

function Cast({items}: {items: RailPersonItem[] | null}) {
  const theme = useTheme();
  if (items !== null && items.length === 0) return null;
  return (
    <View style={[styles.section, {gap: theme.space.xs}]}>
      <Rail title={TITLE_COPY.cast} variant="person" items={items ?? []} status={items === null ? 'loading' : 'ready'} surface="other"/>
    </View>
  );
}

function similarRail(similar: TitlePageModel['similar']): RailItem[] {
  return (similar ?? []).map((title) => ({kind: 'media', media: {kind: 'title', title}}));
}

function useRefreshFailedSnackbar(failed: boolean): void {
  useEffect(() => {
    if (failed) showSnackbar({message: TITLE_COPY.refreshFailed, duration: 'short', key: 'title-refresh'});
  }, [failed]);
}

function TitlePage({model}: {model: TitlePageModel}) {
  const {key, header} = model;
  const type = titleKeyType(key);
  const id = titleKeyId(key);
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {width} = useWindowDimensions();
  const windowClass = useWindowClass() ?? 'compact';
  const expanded = windowClass === 'expanded';
  const openMedia = useOpenMedia('similar');
  const inWatchlist = useInWatchlist(key);
  const watched = useWatched(key);
  const availability = useAvailability(key);
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });
  const [backdrop, setBackdrop] = useState(() => backdropHeight(windowClass, width));
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [diary, setDiary] = useState<DiaryRequest | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState<NoticeRelease | null>(null);
  const releases = useReleases(key);
  const showUndo = useUndoSnackbar();
  useRecordView(key, header);
  useLibraryBackfill(key, header);
  useRefreshFailedSnackbar(model.refreshFailed);

  const name = header?.title ?? TITLE_COPY.fallbackTitle;
  const documentTitle = header === null ? pageTitle(name) : titleDocumentTitle({type, title: header.title, year: header.year});
  const slug = header?.slug ?? '';
  const link = shareUrl(titleHref(key, slug));
  const trailer = model.trailer;
  const images = model.images;
  const target = header === null ? null : {key, snapshot: snapshotOf(header)};

  const onToggleWatchlist = () => {
    if (header === null) return;
    const removed = inWatchlist ? removeFromWatchlist(key) : null;
    if (removed !== null) {
      track({name: 'watchlist_remove', params: {content_type: type, content_id: contentId(type, id)}});
      showUndo(TITLE_COPY.removed, () => restoreWatchlistEntry(removed));
      return;
    }
    const result = toggleWatchlist(key, snapshotOf(header));
    if (result === 'full') {
      showSnackbar({message: TITLE_COPY.watchlistFull, duration: 'long'});
      return;
    }
    if (result === 'removed') {
      track({name: 'watchlist_remove', params: {content_type: type, content_id: contentId(type, id)}});
      showSnackbar({message: TITLE_COPY.removed, duration: 'short'});
      return;
    }
    track({name: 'watchlist_add', params: {content_type: type, content_id: contentId(type, id), surface: WATCHLIST_SURFACE}});
    if (getSession().account === null && !isSignInHintShown()) {
      markSignInHintShown();
      showSnackbar({message: TITLE_COPY.signInHint, action: {label: TITLE_COPY.signIn, onPress: () => router.push('/you')}, duration: 'long'});
      return;
    }
    showSnackbar({message: TITLE_COPY.added, duration: 'short'});
  };

  const onWatched = () => {
    if (header === null) return;
    if (watched.latest !== null) {
      setDiary({entryId: watched.latest.id, startNew: false});
      return;
    }
    const entry = logWatch({key, snapshot: snapshotOf(header), watchedOn: localToday(), rating: null, note: '', rewatch: false});
    if (entry === 'full') {
      showSnackbar({message: TITLE_COPY.diaryFull, duration: 'long'});
      return;
    }
    track({name: 'watched_add', params: {content_type: type, has_rating: 0, has_note: 0, rewatch: 0}});
    showSnackbar({message: TITLE_COPY.markedWatched, action: {label: TITLE_COPY.addDetails, onPress: () => setDiary({entryId: entry.id, startNew: false})}, duration: 'long'});
  };

  const onWatchedDetails = () => setDiary({entryId: null, startNew: watched.watched});

  const onShare = async () => {
    if (header === null) return;
    const outcome = await shareLink({title: header.title, message: shareMessage(header.title, header.year), url: link});
    if (outcome === 'shared') track({name: 'share', params: {method: 'system_sheet', content_type: type, item_id: contentId(type, id)}});
    if (outcome === 'copied') {
      track({name: 'share', params: {method: 'copy_link', content_type: type, item_id: contentId(type, id)}});
      showSnackbar({message: TITLE_COPY.linkCopied, duration: 'short'});
    }
  };

  const onCopyLink = async () => {
    if (!(await copyLink(link))) return;
    track({name: 'share', params: {method: 'copy_link', content_type: type, item_id: contentId(type, id)}});
    showSnackbar({message: TITLE_COPY.linkCopied, duration: 'short'});
  };

  const openRelease = (release: Release) => {
    track({name: 'release_tap', params: {content_id: contentId(type, id), quality: release.quality, release_type: release.type, size: release.size}});
    setNotice(movieNotice(release));
  };
  const closeNotice = () => {
    if (notice !== null) track({name: 'release_notice_dismiss', params: {content_id: contentId(type, id)}});
    setNotice(null);
  };
  const firstRelease = type === 'movie' ? releases.at(0) ?? null : null;
  const onDownload = firstRelease === null ? null : () => openRelease(firstRelease);

  const overflow: ActionSheetAction[] = CAN_COPY_LINK ? [{icon: 'link', label: TITLE_COPY.copyLink, onPress: () => void onCopyLink()}] : [];
  const showMore = BAR_HIDDEN_WHEN_EXPANDED && expanded && overflow.length > 0;

  const actions = (
    <TitleActions
      windowClass={windowClass}
      loading={model.loading}
      hasTrailer={trailer !== null}
      inWatchlist={inWatchlist}
      watched={watched.watched}
      showMore={showMore}
      onPlay={() => setTrailerOpen(true)}
      onToggleWatchlist={onToggleWatchlist}
      onWatched={onWatched}
      onWatchedDetails={onWatchedDetails}
      onAddToList={() => setListOpen(true)}
      onShare={() => void onShare()}
      onDownload={onDownload}
      onMore={() => setMenuOpen(true)}
    />
  );
  const where = (
    <WhereToWatch type={type} id={id} availability={availability.availability} status={availability.status} onRetry={availability.retry}/>
  );
  const overview = <Overview text={model.overview} windowClass={windowClass}/>;
  const cast = type === 'movie' ? <Cast items={model.cast}/> : null;
  const seasons = model.releasesFailed
    ? <SeasonsUnavailable windowClass={windowClass} onRetry={model.retry}/>
    : model.seasons === null ? null : <SeasonRail titleKey={key} seasons={model.seasons} windowClass={windowClass}/>;
  const qualities = type === 'movie' ? <ReleaseGrid releases={releases} windowClass={windowClass} onOpen={openRelease}/> : null;
  const gallery = images.length > 0 ? (
    <Rail title={TITLE_COPY.images} variant="still" items={stillItems(images)} status="ready" surface="other" onOpenStill={setViewer}/>
  ) : null;
  const facts = model.facts === null ? null : <DetailsList rows={model.facts} windowClass={windowClass}/>;
  const similar = type === 'movie' ? (
    <Rail title={TITLE_COPY.moreLikeThis} items={similarRail(model.similar)} status={model.similar === null ? 'loading' : 'ready'} surface="similar" onOpen={openMedia}/>
  ) : null;

  const body = expanded ? (
    <View style={[styles.columns, {maxWidth: TITLE_BODY_MAX_WIDTH, rowGap: theme.space.xxl}]}>
      <View style={[styles.main, {maxWidth: theme.layout.maxContentWidth.titleMain, gap: theme.space.xxl}]}>
        {actions}
        {where}
        {overview}
        {cast}
        {seasons}
        {gallery}
        {qualities}
      </View>
      <View style={[styles.aside, {maxWidth: theme.layout.maxContentWidth.titleAside, gap: theme.space.xxl}]}>
        {facts}
        {model.similar === null ? null : <SimilarList titles={model.similar} windowClass={windowClass} onOpen={openMedia}/>}
      </View>
    </View>
  ) : (
    <View style={{gap: theme.space.xl}}>
      <View style={{gap: theme.space.lg}}>
        {actions}
        {where}
      </View>
      {overview}
      {cast}
      {seasons}
      {similar}
      {gallery}
      {qualities}
      {facts}
    </View>
  );

  return (
    <ScreenScaffold title={name} documentTitle={documentTitle} width="full" heading="screen">
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{paddingTop: insets.top, paddingBottom: theme.space.huge}}
      >
        <TitleHeader header={header} meta={model.meta} genres={model.genres} windowClass={windowClass} contentWidth={expanded ? TITLE_BODY_MAX_WIDTH : undefined} onBackdropLayout={setBackdrop}/>
        <View style={{paddingTop: theme.space.md}}>{body}</View>
      </Animated.ScrollView>
      <View style={styles.bar} dataSet={{topAppBar: ''}}>
        <TopAppBar variant="overlay" title={name} back overflow={overflow} scrollY={scrollY} revealAfter={Math.max(0, backdrop - theme.layout.topAppBarHeight)}/>
      </View>
      {showMore ? <ActionSheet open={menuOpen} onClose={() => setMenuOpen(false)} title={name} actions={overflow}/> : null}
      {type === 'movie' ? <DownloadsNoticeSheet release={notice} onClose={closeNotice}/> : null}
      {trailer !== null && header !== null ? (
        <TrailerFrame open={trailerOpen} onClose={() => setTrailerOpen(false)} video={trailer} title={header.title} titleKey={key} surface="title" backdropPath={header.backdropPath}/>
      ) : null}
      {target !== null ? (
        <>
          <DiarySheet open={diary !== null} onClose={() => setDiary(null)} target={target} entryId={diary?.entryId ?? null} startNew={diary?.startNew ?? false}/>
          <AddToListSheet open={listOpen} onClose={() => setListOpen(false)} target={target}/>
          <ImageViewer open={viewer !== null} onClose={() => setViewer(null)} images={images} initialIndex={viewer ?? 0} title={target.snapshot.title}/>
        </>
      ) : null}
    </ScreenScaffold>
  );
}

function movieModel(view: DetailsView<MovieTitle>): TitlePageModel {
  const movie = view.details;
  const header = movie ?? view.summary;
  return {
    key: view.key,
    header,
    loading: movie === null,
    meta: header === null ? '' : movieMeta(header, movie),
    genres: movie === null ? null : movie.genres,
    trailer: movie?.trailer ?? null,
    overview: movie?.overview ?? header?.overview ?? '',
    cast: movie === null ? null : castItems(movie),
    seasons: null,
    releasesFailed: false,
    images: movie === null ? [] : titleImages(movie),
    facts: movie === null ? null : movieDetailRows(movie),
    similar: movie === null ? null : movie.recommendations,
    refreshFailed: view.refreshFailed,
    retry: view.retry,
  };
}

export interface MovieScreenProps {
  titleKey: TitleKey;
  initialData: MovieTitle | null;
}

export function MovieScreen({titleKey, initialData}: MovieScreenProps): JSX.Element {
  const view = useMovie(titleKey, initialData);
  if (view.status === 'not_found') return <MovieNotFoundPage onRetry={view.retry}/>;
  if (view.status === 'error') return <ErrorPage title={TITLE_COPY.pageError} onRetry={view.retry}/>;
  if (view.status === 'offline' && view.details === null && view.summary === null) return <OfflinePage/>;
  return <TitlePage model={movieModel(view)}/>;
}

export function ShowScreen({titleKey}: {titleKey: TitleKey}): JSX.Element {
  const view = useShow(titleKey);
  const show = view.details;
  const artworks = useShowArtwork(show === null ? [] : [show.imdbId]);
  if (view.status === 'not_found') return <ShowNotFoundPage onRetry={view.retry}/>;
  if (view.status === 'error') return <ShowUnavailablePage onRetry={view.retry}/>;
  if (view.status === 'offline' && show === null && view.summary === null) return <OfflinePage/>;
  const artwork = show === null ? null : artworks.get(show.imdbId) ?? null;
  const header = show === null ? view.summary : showTitleSummary(show, artwork);
  return (
    <TitlePage
      model={{
        key: titleKey,
        header,
        loading: show === null,
        meta: show === null ? '' : showMeta(show),
        genres: undefined,
        trailer: null,
        overview: header?.overview ?? '',
        cast: null,
        seasons: show === null ? null : show.seasons,
        releasesFailed: show?.releaseStatus === 'unavailable',
        images: [],
        facts: null,
        similar: null,
        refreshFailed: view.refreshFailed,
        retry: view.retry,
      }}
    />
  );
}

const styles = StyleSheet.create({
  section: {alignSelf: 'stretch'},
  columns: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', alignSelf: 'center', width: '100%'},
  main: {flexBasis: 560, flexGrow: 1, flexShrink: 1, minWidth: 0},
  aside: {flexBasis: 300, flexGrow: 1, flexShrink: 1, minWidth: 0},
  bar: {position: 'absolute', top: 0, left: 0, right: 0},
});
