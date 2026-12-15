import {useIsFocused, useScrollToTop} from 'expo-router';
import type {ReactNode} from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';
import type {LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance} from 'react-native';
import {ScrollView, View} from 'react-native';
import {useSharedValue} from 'react-native-reanimated';
import {HOME_TITLE} from '@/core/config/seo';
import type {HeroItem} from '@/core/domain/api';
import type {Video} from '@/core/domain/title';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SiteFooter} from '@/core/ui/components/SiteFooter';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useHydrated, useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useDiary} from '@/features/library/public/diary';
import {TrailerFrame} from '@/features/player/public/TrailerFrame';
import {useGenres} from '@/features/search/public/useGenres';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {FeaturedSkeleton, FeaturedTitle} from '../components/FeaturedTitle';
import {GenresSection} from '../components/GenresSection';
import {HomeNotice} from '../components/HomeNotice';
import {PopularSection} from '../components/PopularSection';
import {RailSection} from '../components/RailSection';
import {ServicesSection} from '../components/ServicesSection';
import {HOME_COPY} from '../copy';
import type {HomeSection} from '../homeSections';
import {buildHomeSections} from '../homeSections';
import {useFeaturedDetails} from '../hooks/useFeaturedDetails';
import {useHome} from '../hooks/useHome';
import {useLazySections} from '../hooks/useLazySections';
import {useServicesRail} from '../hooks/useServicesRail';
import {isSectionMounted} from '../lazySections';
import {sameKeys, watchedKeys} from '../railItems';
import {usePopularType} from '../stores/homeUi';

export const LIBRARY_HREF = '/library';
export const REFRESH_SNACKBAR_KEY = 'home-refresh';

const SCROLL_THROTTLE_MS = 16;

interface TrailerRequest {
  hero: HeroItem;
  video: Video;
  open: boolean;
}

interface SectionSlotProps {
  id: string;
  first: boolean;
  onTop: (id: string, top: number) => void;
  children: ReactNode;
}

function SectionSlot({id, first, onTop, children}: SectionSlotProps) {
  const theme = useTheme();
  const onLayout = useCallback((event: LayoutChangeEvent) => onTop(id, event.nativeEvent.layout.y), [id, onTop]);
  return <View onLayout={onLayout} style={first ? null : {marginTop: theme.space.xl}}>{children}</View>;
}

export function HomeScreen() {
  const theme = useTheme();
  const hydrated = useHydrated();
  const windowClass = useWindowClass();
  const focused = useIsFocused();
  const home = useHome();
  const popular = usePopularType();
  const services = useServicesRail();
  const genres = useGenres();
  const watched = useDiary(watchedKeys, sameKeys);
  const open = useOpenMedia('home');
  const {mounted, onOffset, onViewport, onSectionTop} = useLazySections();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const announced = useRef<number | null>(null);
  const scrollY = useSharedValue(0);
  const [trailer, setTrailer] = useState<TrailerRequest | null>(null);
  useScrollToTop(scrollRef);

  const hero = home.data?.hero[0] ?? null;
  const details = useFeaturedDetails(hero?.key ?? null, home.region);
  const genresStatus = hydrated ? genres.status : 'loading';
  const sections = buildHomeSections({
    home: home.data,
    services: {ids: services.services, status: services.status, count: services.items.length},
    genres: {status: genresStatus, count: genres.genres.length},
    popular,
  });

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
  const playTrailer = useCallback((item: HeroItem) => {
    if (item.trailer !== null) setTrailer({hero: item, video: item.trailer, open: true});
  }, []);
  const closeTrailer = useCallback(() => {
    setTrailer((current) => (current === null ? null : {...current, open: false}));
  }, []);

  const renderSection = (section: HomeSection, sectionMounted: boolean): ReactNode => {
    if (section.kind === 'featured') {
      if (section.hero === null || windowClass === null) return <FeaturedSkeleton windowClass={windowClass}/>;
      return <FeaturedTitle hero={section.hero} details={details} windowClass={windowClass} onOpen={open} onPlayTrailer={playTrailer}/>;
    }
    if (section.kind === 'services') {
      return <ServicesSection section={section} rail={services} watched={watched} mounted={sectionMounted} onOpen={open}/>;
    }
    if (section.kind === 'rail') return <RailSection section={section} watched={watched} mounted={sectionMounted} onOpen={open}/>;
    if (section.kind === 'popular') return <PopularSection section={section} watched={watched} mounted={sectionMounted} onOpen={open}/>;
    return <GenresSection title={section.title} genres={genres.genres} status={genresStatus} onRetry={genres.retry}/>;
  };

  let body: ReactNode;
  if (home.page === 'error') {
    body = <ErrorState size="page" title={HOME_COPY.errorTitle} body={HOME_COPY.errorBody} onRetry={home.retry}/>;
  } else if (home.page === 'offline') {
    body = <EmptyState icon="cloud_off" title={HOME_COPY.offlineTitle} body={HOME_COPY.offlineBody} primary={{label: HOME_COPY.openLibrary, href: LIBRARY_HREF}}/>;
  } else {
    body = sections.map((section, index) => (
      <SectionSlot key={section.id} id={section.id} first={index === 0} onTop={onSectionTop}>
        {renderSection(section, isSectionMounted(section.id, index, mounted))}
      </SectionSlot>
    ));
  }

  return (
    <ScreenScaffold title={HOME_COPY.screenTitle} documentTitle={HOME_TITLE} topBar={<TopAppBar variant="small" wordmark scrollY={scrollY}/>}>
      <ScrollView ref={scrollRef} onScroll={onScroll} onLayout={onLayout} scrollEventThrottle={SCROLL_THROTTLE_MS}>
        <HomeNotice notice={home.notice} onRetry={home.retry}/>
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
          backdropPath={trailer.hero.backdropPath}
        />
      )}
    </ScreenScaffold>
  );
}
