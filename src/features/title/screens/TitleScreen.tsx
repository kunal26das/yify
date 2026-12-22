import {useRouter} from 'expo-router';
import type {JSX} from 'react';
import {useEffect, useState} from 'react';
import {StyleSheet, useWindowDimensions, View} from 'react-native';
import Animated, {useAnimatedScrollHandler, useSharedValue} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {pageTitle, titleDocumentTitle} from '@/core/config/seo';
import {localToday} from '@/core/domain/dates';
import type {MediaType, TitleKey} from '@/core/domain/keys';
import {parseTitleKey, personKey} from '@/core/domain/keys';
import type {TitleDetails} from '@/core/domain/title';
import {personHref, shareUrl, titleHref} from '@/core/navigation/hrefs';
import {openUrl} from '@/core/platform/openUrl';
import {shareLink} from '@/core/platform/share';
import {contentId, track} from '@/core/platform/telemetry/events';
import {ActionSheet} from '@/core/ui/components/ActionSheet';
import type {ActionSheetAction} from '@/core/ui/components/ActionSheet';
import {Rail, railGutter} from '@/core/ui/components/Rail';
import type {RailPersonItem} from '@/core/ui/components/Rail';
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
import {CreditLinks} from '../components/CreditLinks';
import {DetailsList} from '../components/DetailsList';
import {ImageViewer} from '../components/ImageViewer';
import {ErrorPage, NotFoundPage, OfflinePage} from '../components/PageStates';
import {SeasonRail} from '../components/SeasonRail';
import {SimilarList} from '../components/SimilarList';
import {TitleActions} from '../components/TitleActions';
import {backdropHeight, TitleHeader} from '../components/TitleHeader';
import {WhereToWatch} from '../components/WhereToWatch';
import {useRecordView} from '../hooks/useRecordView';
import type {TitleView} from '../hooks/useTitle';
import {useTitle} from '../hooks/useTitle';
import {BAR_HIDDEN_WHEN_EXPANDED, CAN_COPY_LINK, copyLink} from '../platform/titlePlatform';
import {ExpandableText} from '../public/ExpandableText';
import {useAvailability} from '../public/useAvailability';
import {useOpenMedia} from '../public/useOpenMedia';
import {isSignInHintShown, markSignInHintShown} from '../stores/titleUi';
import type {PersonLink} from '../titleModel';
import {
  castItems,
  creditLine,
  detailRows,
  OVERVIEW_LINES,
  overviewLimit,
  shareMessage,
  similarItems,
  snapshotOf,
  stillItems,
  TITLE_COPY,
  titleImages,
  tmdbUrl,
} from '../titleModel';

export interface TitleScreenProps {
  titleKey: TitleKey;
  initialData: TitleDetails | null;
}

interface DiaryRequest {
  entryId: string | null;
  startNew: boolean;
}

export const TITLE_BODY_MAX_WIDTH = 1080;
const PERSON_SURFACE = 'other';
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

function Cast({details, windowClass, onOpenPerson}: {details: TitleDetails | null; windowClass: WindowClass; onOpenPerson: (person: PersonLink) => void}) {
  const theme = useTheme();
  const credits = details === null ? null : creditLine(details);
  const items = details === null ? [] : castItems(details);
  if (details !== null && items.length === 0 && credits === null) return null;
  const openRailPerson = (item: RailPersonItem) => {
    if (item.personId !== null) onOpenPerson({key: personKey(item.personId), id: item.personId, slug: item.slug, name: item.name});
  };
  return (
    <View style={[styles.section, {gap: theme.space.xs}]}>
      {credits === null ? null : <CreditLinks label={credits.label} people={credits.people} windowClass={windowClass} onOpenPerson={onOpenPerson}/>}
      <Rail title={TITLE_COPY.cast} variant="person" items={items} status={details === null ? 'loading' : 'ready'} surface="other" onOpenPerson={openRailPerson}/>
    </View>
  );
}

function useRefreshFailedSnackbar(failed: boolean): void {
  useEffect(() => {
    if (failed) showSnackbar({message: TITLE_COPY.refreshFailed, duration: 'short', key: 'title-refresh'});
  }, [failed]);
}

function TitlePage({view}: {view: TitleView}) {
  const {key, details, header} = view;
  const parsed = parseTitleKey(key);
  const type: MediaType = parsed?.type ?? 'movie';
  const id = parsed?.id ?? 0;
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
  const showUndo = useUndoSnackbar();
  useRecordView(key, header);
  useRefreshFailedSnackbar(view.refreshFailed);

  const name = header?.title ?? TITLE_COPY.fallbackTitle;
  const documentTitle = header === null ? pageTitle(name) : titleDocumentTitle({type, title: header.title, year: header.year});
  const slug = header?.slug ?? '';
  const link = shareUrl(titleHref(key, slug));
  const trailer = details?.trailer ?? null;
  const images = header === null ? [] : titleImages(header);
  const target = header === null ? null : {key, snapshot: snapshotOf(header)};
  const showMore = BAR_HIDDEN_WHEN_EXPANDED && expanded;

  const openPerson = (person: PersonLink) => {
    track({name: 'select_content', params: {content_type: 'person', content_id: contentId('person', person.id), surface: PERSON_SURFACE}});
    router.push(personHref(person.key, person.slug));
  };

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

  const overflow: ActionSheetAction[] = [
    {icon: 'open_in_new', label: TITLE_COPY.openOnTmdb, onPress: () => void openUrl(tmdbUrl(type, id))},
    ...(CAN_COPY_LINK ? [{icon: 'link' as const, label: TITLE_COPY.copyLink, onPress: () => void onCopyLink()}] : []),
  ];

  const actions = (
    <TitleActions
      windowClass={windowClass}
      loading={details === null}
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
      onMore={() => setMenuOpen(true)}
    />
  );
  const where = (
    <WhereToWatch type={type} id={id} availability={availability.availability} status={availability.status} onRetry={availability.retry}/>
  );
  const overview = <Overview text={details?.overview ?? header?.overview ?? ''} windowClass={windowClass}/>;
  const cast = <Cast details={details} windowClass={windowClass} onOpenPerson={openPerson}/>;
  const seasons = details?.type === 'tv' ? <SeasonRail titleKey={key} slug={details.slug} seasons={details.seasons} windowClass={windowClass}/> : null;
  const gallery = images.length > 0 ? (
    <Rail title={TITLE_COPY.images} variant="still" items={stillItems(images)} status="ready" surface="other" onOpenStill={setViewer}/>
  ) : null;
  const facts = details === null ? null : <DetailsList rows={detailRows(details)} windowClass={windowClass}/>;

  const body = expanded ? (
    <View style={[styles.columns, {maxWidth: TITLE_BODY_MAX_WIDTH, rowGap: theme.space.xxl}]}>
      <View style={[styles.main, {maxWidth: theme.layout.maxContentWidth.titleMain, gap: theme.space.xxl}]}>
        {actions}
        {where}
        {overview}
        {cast}
        {seasons}
        {gallery}
      </View>
      <View style={[styles.aside, {maxWidth: theme.layout.maxContentWidth.titleAside, gap: theme.space.xxl}]}>
        {facts}
        {details === null ? null : <SimilarList titles={details.recommendations} windowClass={windowClass} onOpen={openMedia}/>}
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
      <Rail title={TITLE_COPY.moreLikeThis} items={details === null ? [] : similarItems(details)} status={details === null ? 'loading' : 'ready'} surface="similar" onOpen={openMedia}/>
      {gallery}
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
        <TitleHeader header={header} details={details} windowClass={windowClass} contentWidth={expanded ? TITLE_BODY_MAX_WIDTH : undefined} onBackdropLayout={setBackdrop}/>
        <View style={{paddingTop: theme.space.md}}>{body}</View>
      </Animated.ScrollView>
      <View style={styles.bar} dataSet={{topAppBar: ''}}>
        <TopAppBar variant="overlay" title={name} back overflow={overflow} scrollY={scrollY} revealAfter={Math.max(0, backdrop - theme.layout.topAppBarHeight)}/>
      </View>
      {showMore ? <ActionSheet open={menuOpen} onClose={() => setMenuOpen(false)} title={name} actions={overflow}/> : null}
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

export function TitleScreen({titleKey, initialData}: TitleScreenProps): JSX.Element {
  const view = useTitle(titleKey, initialData);
  if (view.status === 'not_found') return <NotFoundPage title={TITLE_COPY.notFoundTitle}/>;
  if (view.status === 'error') return <ErrorPage title={TITLE_COPY.pageError} onRetry={view.retry}/>;
  if (view.status === 'offline' && view.header === null) return <OfflinePage/>;
  return <TitlePage view={view}/>;
}

const styles = StyleSheet.create({
  section: {alignSelf: 'stretch'},
  columns: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', alignSelf: 'center', width: '100%'},
  main: {flexBasis: 560, flexGrow: 1, flexShrink: 1, minWidth: 0},
  aside: {flexBasis: 300, flexGrow: 1, flexShrink: 1, minWidth: 0},
  bar: {position: 'absolute', top: 0, left: 0, right: 0},
});
