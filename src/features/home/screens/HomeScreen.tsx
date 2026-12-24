import {useIsFocused, useScrollToTop} from 'expo-router';
import type {ReactNode} from 'react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance} from 'react-native';
import {ScrollView, View} from 'react-native';
import {useSharedValue} from 'react-native-reanimated';
import {HOME_TITLE} from '@/core/config/seo';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SiteFooter} from '@/core/ui/components/SiteFooter';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useHydrated, useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useAnimeLink} from '@/features/anime/public/animeLink';
import {useDiary} from '@/features/library/public/diary';
import {useWatchlist} from '@/features/library/public/watchlist';
import {TrailerFrame} from '@/features/player/public/TrailerFrame';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import type {HeroTrailer} from '../components/HeroBillboard';
import {HeroBillboard} from '../components/HeroBillboard';
import {HeroSkeleton} from '../components/HeroSkeleton';
import {HomeNotice} from '../components/HomeNotice';
import {ShelfSection} from '../components/ShelfSection';
import {ShowsSection} from '../components/ShowsSection';
import {WatchlistSection} from '../components/WatchlistSection';
import {HOME_COPY} from '../copy';
import type {HomeBlock} from '../homeLayout';
import {homeBlocks} from '../homeLayout';
import {LIBRARY_HREF} from '../homeSections';
import {useHome} from '../hooks/useHome';
import {useLazySections} from '../hooks/useLazySections';
import {useShelves} from '../hooks/useShelves';
import {isSectionMounted} from '../lazySections';
import {libraryEntries, sameEntries, sameKeys, watchedKeys} from '../railItems';

export {LIBRARY_HREF};
export const REFRESH_SNACKBAR_KEY = 'home-refresh';

const SCROLL_THROTTLE_MS = 16;

interface TrailerRequest extends HeroTrailer {
  open: boolean;
}

interface SectionSlotProps {
  id: string;
  first: boolean;
  onHeight: (id: string, height: number) => void;
  children: ReactNode;
}

function SectionSlot({id, first, onHeight, children}: SectionSlotProps) {
  const theme = useTheme();
  const onLayout = useCallback((event: LayoutChangeEvent) => onHeight(id, event.nativeEvent.layout.height), [id, onHeight]);
  return <View onLayout={onLayout} style={first ? null : {paddingTop: theme.space.xl}}>{children}</View>;
}

export function HomeScreen() {
  const hydrated = useHydrated();
  const focused = useIsFocused();
  return hydrated || focused ? <HomeContent/> : null;
}

function HomeContent() {
  const theme = useTheme();
  const windowClass = useWindowClass();
  const focused = useIsFocused();
  const home = useHome();
  const watched = useDiary(watchedKeys, sameKeys);
  const watchlist = useWatchlist(libraryEntries, sameEntries);
  const open = useOpenMedia('home');
  const anime = useAnimeLink();
  const {mounted, heroVisible, setOrder, onOffset, onViewport, onLeadHeight, onSectionHeight} = useLazySections();
  const {shelves, retry} = useShelves(home.data, mounted);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const announced = useRef<number | null>(null);
  const scrollY = useSharedValue(0);
  const [trailer, setTrailer] = useState<TrailerRequest | null>(null);
  useScrollToTop(scrollRef);

  const hasWatchlist = watchlist.length > 0;
  const blocks = useMemo(() => homeBlocks(home.data, shelves, hasWatchlist), [home.data, shelves, hasWatchlist]);

  useEffect(() => {
    setOrder(blocks.map((block) => block.id));
  }, [blocks, setOrder]);

  useEffect(() => {
    if (!focused || home.refreshFailedAt === null || announced.current === home.refreshFailedAt) return;
    announced.current = home.refreshFailedAt;
    showSnackbar({message: HOME_COPY.refreshFailed, duration: 'short', key: REFRESH_SNACKBAR_KEY});
  }, [focused, home.refreshFailedAt]);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = event.nativeEvent.contentOffset.y;
    scrollY.set(offset);
    onOffset(offset);
  }, [scrollY, onOffset]);
  const onLayout = useCallback((event: LayoutChangeEvent) => onViewport(event.nativeEvent.layout.height), [onViewport]);
  const onLeadLayout = useCallback((event: LayoutChangeEvent) => onLeadHeight(event.nativeEvent.layout.height), [onLeadHeight]);
  const playTrailer = useCallback((request: HeroTrailer) => setTrailer({...request, open: true}), []);
  const closeTrailer = useCallback(() => {
    setTrailer((current) => (current === null ? null : {...current, open: false}));
  }, []);

  const renderBlock = (block: HomeBlock, blockMounted: boolean): ReactNode => {
    if (block.kind === 'hero') {
      if (block.heroes === null || windowClass === null) return <HeroSkeleton windowClass={windowClass}/>;
      return <HeroBillboard heroes={block.heroes} windowClass={windowClass} visible={heroVisible} onOpen={open} onPlayTrailer={playTrailer}/>;
    }
    if (block.kind === 'shelf') {
      return (
        <ShelfSection
          shelf={block.shelf}
          movies={block.visible.movies}
          status={block.visible.status}
          watched={watched}
          mounted={blockMounted}
          onOpen={open}
          onRetry={retry}
        />
      );
    }
    if (block.kind === 'shows') {
      return <ShowsSection title={block.title} seeAll={block.seeAll} shows={block.shows} watched={watched} mounted={blockMounted} onOpen={open}/>;
    }
    return <WatchlistSection title={block.title} seeAll={block.seeAll} entries={watchlist} watched={watched} mounted={blockMounted} onOpen={open}/>;
  };

  const pageError = home.page === 'error';
  let body: ReactNode;
  if (pageError) {
    body = <ErrorState size="page" title={HOME_COPY.errorTitle} body={HOME_COPY.errorBody} headingLevel={1} onRetry={home.retry}/>;
  } else if (home.page === 'offline') {
    body = <EmptyState icon="cloud_off" title={HOME_COPY.offlineTitle} body={HOME_COPY.offlineBody} primary={{label: HOME_COPY.openLibrary, href: LIBRARY_HREF}}/>;
  } else {
    body = blocks.map((block, index) => (
      <SectionSlot key={block.id} id={block.id} first={index === 0} onHeight={onSectionHeight}>
        {renderBlock(block, isSectionMounted(block.id, index, mounted))}
      </SectionSlot>
    ));
  }

  return (
    <ScreenScaffold
      title={HOME_COPY.screenTitle}
      documentTitle={HOME_TITLE}
      heading={pageError ? 'screen' : 'scaffold'}
      topBar={<TopAppBar variant="small" wordmark heading={!pageError} scrollY={scrollY} actions={anime === null ? [] : [anime]}/>}
    >
      <ScrollView ref={scrollRef} onScroll={onScroll} onLayout={onLayout} scrollEventThrottle={SCROLL_THROTTLE_MS}>
        <View onLayout={onLeadLayout}>
          <HomeNotice notice={home.notice} onRetry={home.retry}/>
        </View>
        {body}
        <View style={{paddingTop: theme.space.xxl}}>
          <SiteFooter/>
        </View>
      </ScrollView>
      {trailer === null ? null : (
        <TrailerFrame
          open={trailer.open}
          onClose={closeTrailer}
          video={trailer.video}
          title={trailer.hero.title}
          titleKey={trailer.hero.key}
          surface="home"
          backdropPath={trailer.backdropPath}
        />
      )}
    </ScreenScaffold>
  );
}
