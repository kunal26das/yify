import {useFocusEffect, useRouter, useScrollToTop} from 'expo-router';
import type {Ref} from 'react';
import {useCallback, useRef, useState} from 'react';
import type {FlatList, ScrollViewInstance, TextInputInstance} from 'react-native';
import {StyleSheet, View} from 'react-native';
import {normalizeSearchQuery} from '@/core/api/endpoints';
import {staticPageTitle} from '@/core/config/seo';
import type {PersonSummary} from '@/core/domain/person';
import type {DiscoverSort, SearchResult, SearchType, SearchUrlState} from '@/core/domain/search';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {searchUrlCodec} from '@/core/navigation/searchUrl';
import {useUrlState} from '@/core/navigation/urlState';
import {contentId, track} from '@/core/platform/telemetry/events';
import {SEARCH_MIN_LENGTH} from '@/core/query/options';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SearchField} from '@/core/ui/components/SearchField';
import {showSnackbar, useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useHydrated, useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useEffectiveRegion} from '@/features/settings/public/region';
import {ServicesPickerSheet} from '@/features/settings/public/ServicesPickerSheet';
import {useMyServices} from '@/features/settings/public/streaming';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {BrowseResultsView, SearchResultsView} from '../components/ResultsViews';
import {SearchChips} from '../components/SearchChips';
import {SearchSheets} from '../components/SearchSheets';
import {StartContent} from '../components/StartContent';
import {SEARCH_COPY, sortAccessibleName} from '../copy';
import {registerSearchCommit} from '../headerQuery';
import {useEntryFocus} from '../hooks/useEntryFocus';
import {useLiveQuery} from '../hooks/useLiveQuery';
import {clearRecentSearches, forgetSearch, rememberSearch, restoreRecentSearches, useRecentSearches} from '../hooks/useRecentSearches';
import {useTrending} from '../hooks/useTrending';
import {useWatchedKeys} from '../hooks/useWatchedKeys';
import {focusSearchInput, resultKeyHandlers} from '../platform/keyboard';
import {useGenres} from '../public/useGenres';
import type {SheetName} from '../searchState';
import {
  discoverParamsFor, genreLabel, searchMode, servicesActive, sortLabel, withGenre, withoutFilters, withoutServices, withQuery,
  withRating, withServices, withSort, withType, withYears,
} from '../searchState';

type ScrollTarget = ScrollViewInstance | FlatList<SearchResult> | FlatList<MediaCardItem>;

export function SearchScreen() {
  const url = useUrlState(searchUrlCodec);
  const {state} = url;
  const mode = searchMode(state);
  const showResults = mode === 'search' && normalizeSearchQuery(state.q).length >= SEARCH_MIN_LENGTH;
  const router = useRouter();
  const windowClass = useWindowClass();
  const hydrated = useHydrated();
  const region = useEffectiveRegion();
  const myServices = useMyServices(region);
  const genres = useGenres();
  const recent = useRecentSearches();
  const trending = useTrending();
  const watched = useWatchedKeys();
  const openMedia = useOpenMedia('search');
  const showUndo = useUndoSnackbar();
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [pickingServices, setPickingServices] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ScrollTarget>(null);
  useScrollToTop(scrollRef);

  const live = useLiveQuery(state.q, (q) => url.commit(withQuery(state, q)));
  const commitFromHeader = useCallback((q: string) => url.commit(withQuery(url.state, q)), [url]);
  const focusField = useCallback(() => focusSearchInput(inputRef.current, false), []);
  useFocusEffect(useCallback(() => registerSearchCommit(commitFromHeader, {query: state.q, focus: focusField}), [commitFromHeader, state.q, focusField]));
  useEntryFocus(windowClass, mode === 'start', focusField);

  const apply = (next: SearchUrlState) => {
    setSheet(null);
    url.commit(next);
  };
  const chooseType = (type: SearchType) => {
    const change = withType(state, type, genres.genres);
    apply(change.state);
    if (change.clearedFilters) showSnackbar({message: SEARCH_COPY.peopleCleared, duration: 'short'});
  };
  const toggleServices = () => {
    if (servicesActive(state)) url.commit(withoutServices(state));
    else if (myServices.length > 0) url.commit(withServices(state, myServices));
    else setPickingServices(true);
  };
  const closeServicesPicker = () => {
    setPickingServices(false);
    if (myServices.length > 0 && !servicesActive(state)) url.commit(withServices(state, myServices));
  };
  const clearFilters = () => url.commit(withoutFilters(state));
  const submit = (text: string) => {
    live.submit(text);
    rememberSearch(text);
  };
  const selectRecent = (term: string) => {
    rememberSearch(term);
    url.commit(withQuery(state, term));
  };
  const clearRecent = () => {
    const cleared = clearRecentSearches();
    if (cleared.length > 0) showUndo(SEARCH_COPY.historyCleared, () => restoreRecentSearches(cleared));
  };
  const openTitle = (item: MediaCardItem) => {
    if (showResults) rememberSearch(state.q);
    openMedia(item);
  };
  const openPerson = (person: PersonSummary, href: string) => {
    rememberSearch(state.q);
    track({name: 'select_content', params: {content_type: 'person', content_id: contentId('person', person.id), surface: 'search'}});
    router.push(href);
  };

  const sortName = sortAccessibleName(sortLabel(state.sort));
  const browse = mode === 'browse';
  const expanded = windowClass === 'expanded';
  const grid = browse || (showResults && (state.type === 'movie' || state.type === 'tv'));
  const chips = mode === 'start' && state.type !== 'person' ? null : (
    <SearchChips
      mode={mode}
      state={state}
      bleed={grid}
      genreValue={genreLabel(state.genres, hydrated ? genres.genres : [])}
      sortChip={browse && expanded}
      openSheet={sheet}
      onOpenSheet={setSheet}
      onToggleServices={toggleServices}
      onClearFilters={clearFilters}
    />
  );
  const field = (
    <View {...resultKeyHandlers()} style={styles.field}>
      <SearchField variant="appBar" value={live.text} onChangeText={live.onChangeText} onSubmit={submit} inputRef={inputRef}/>
    </View>
  );
  let content;
  if (showResults) {
    content = (
      <SearchResultsView
        q={state.q}
        type={state.type}
        chips={chips}
        watched={watched}
        onOpenTitle={openTitle}
        onOpenPerson={openPerson}
        scrollRef={scrollRef as Ref<FlatList<MediaCardItem>>}
        rowsRef={scrollRef as Ref<FlatList<SearchResult>>}
      />
    );
  } else if (browse) {
    content = (
      <BrowseResultsView
        state={state}
        params={discoverParamsFor(state, region)}
        chips={chips}
        watched={watched}
        onOpenTitle={openTitle}
        onClearFilters={clearFilters}
        scrollRef={scrollRef as Ref<FlatList<MediaCardItem>>}
      />
    );
  } else {
    content = (
      <StartContent
        chips={chips}
        recent={recent}
        trending={trending}
        hydrated={hydrated}
        watched={watched}
        onSelectRecent={selectRecent}
        onRemoveRecent={forgetSearch}
        onClearRecent={clearRecent}
        onOpenTitle={openTitle}
        scrollRef={scrollRef as Ref<ScrollViewInstance>}
      />
    );
  }

  return (
    <ScreenScaffold
      title={SEARCH_COPY.screen}
      documentTitle={staticPageTitle('search')}
      width={grid ? 'grid' : 'reading'}
      topBar={<TopAppBar variant="search" search={field} actions={browse && !expanded ? [{icon: 'sort', label: sortName, onPress: () => setSheet('sort')}] : []}/>}
    >
      {content}
      <SearchSheets
        open={sheet}
        onClose={() => setSheet(null)}
        mode={mode}
        state={state}
        genres={genres}
        onType={chooseType}
        onGenre={(id) => apply(withGenre(state, id))}
        onYears={(from, to) => apply(withYears(state, from, to))}
        onRating={(min) => apply(withRating(state, min))}
        onSort={(sort: DiscoverSort) => apply(withSort(state, sort))}
      />
      <ServicesPickerSheet open={pickingServices} onClose={closeServicesPicker} region={region}/>
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  field: {flexDirection: 'row', flexGrow: 1, flexShrink: 1, minWidth: 0},
});
