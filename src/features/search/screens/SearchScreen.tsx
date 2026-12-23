import {useFocusEffect, useScrollToTop} from 'expo-router';
import type {Ref} from 'react';
import {useCallback, useMemo, useRef, useState} from 'react';
import type {FlatList, TextInputInstance} from 'react-native';
import {StyleSheet, View} from 'react-native';
import {normalizeSearchQuery} from '@/core/api/endpoints';
import {staticPageTitle} from '@/core/config/seo';
import type {SearchUrlState} from '@/core/domain/search';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {searchUrlCodec} from '@/core/navigation/searchUrl';
import {useUrlState} from '@/core/navigation/urlState';
import {SEARCH_MIN_LENGTH} from '@/core/query/options';
import {PageTitle} from '@/core/ui/components/PageTitle';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SearchField} from '@/core/ui/components/SearchField';
import {useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useHydrated, useWindowClass} from '@/core/ui/layout/useWindowClass';
import {getPreferences} from '@/features/settings/public/preferences';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {RecentSearches} from '../components/RecentSearches';
import {BrowseResultsView, SearchResultsView} from '../components/ResultsViews';
import {SearchChips} from '../components/SearchChips';
import {SearchSheets} from '../components/SearchSheets';
import {SEARCH_COPY} from '../copy';
import {registerSearchCommit} from '../headerQuery';
import {useEntryFocus} from '../hooks/useEntryFocus';
import {useLiveQuery} from '../hooks/useLiveQuery';
import {clearRecentSearches, forgetSearch, rememberSearch, restoreRecentSearches, useRecentSearches} from '../hooks/useRecentSearches';
import {useWatchedKeys} from '../hooks/useWatchedKeys';
import {focusSearchInput, resultKeyHandlers} from '../platform/keyboard';
import type {SheetName} from '../searchState';
import {
  effectiveFilters, hasFilters, hasQuery, seededState, withGenre, withOrder, withoutFilters, withQuality, withQuery, withRating, withSort,
} from '../searchState';

export function SearchScreen() {
  const url = useUrlState(searchUrlCodec);
  const windowClass = useWindowClass();
  const hydrated = useHydrated();
  const [seeding, setSeeding] = useState(true);
  const defaults = hydrated && seeding ? getPreferences().browseDefaults : null;
  const state = useMemo(() => (defaults === null ? url.state : seededState(url.state, defaults)), [url.state, defaults]);
  const showResults = normalizeSearchQuery(state.q).length >= SEARCH_MIN_LENGTH;
  const recent = useRecentSearches();
  const watched = useWatchedKeys();
  const openMedia = useOpenMedia('search');
  const showUndo = useUndoSnackbar();
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const inputRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<FlatList<MediaCardItem>>(null);
  useScrollToTop(scrollRef);

  const commit = (next: SearchUrlState) => {
    setSeeding(false);
    url.commit(next);
  };
  const live = useLiveQuery(state.q, (q) => commit(withQuery(state, q)));
  const commitFromHeader = useCallback((q: string) => {
    setSeeding(false);
    url.commit(withQuery(state, q));
  }, [url, state]);
  const focusField = useCallback(() => focusSearchInput(inputRef.current, false), []);
  useFocusEffect(useCallback(() => registerSearchCommit(commitFromHeader, {query: state.q, focus: focusField}), [commitFromHeader, state.q, focusField]));
  useEntryFocus(windowClass, !hasQuery(state), focusField);

  const apply = (next: SearchUrlState) => {
    setSheet(null);
    commit(next);
  };
  const clearFilters = () => commit(withoutFilters(state));
  const submit = (text: string) => {
    live.submit(text);
    rememberSearch(text);
  };
  const clearRecent = () => {
    const cleared = clearRecentSearches();
    if (cleared.length > 0) showUndo(SEARCH_COPY.historyCleared, () => restoreRecentSearches(cleared));
  };
  const openTitle = (item: MediaCardItem) => {
    if (showResults) rememberSearch(state.q);
    openMedia(item);
  };

  const filters = effectiveFilters(state);
  const filtered = hasFilters(state);
  const chips = (
    <>
      <PageTitle title={SEARCH_COPY.screen} narrow/>
      <SearchChips state={state} bleed openSheet={sheet} onOpenSheet={setSheet} onClearFilters={clearFilters}/>
    </>
  );
  const field = (
    <View {...resultKeyHandlers()} style={styles.field}>
      <SearchField variant="appBar" value={live.text} onChangeText={live.onChangeText} onSubmit={submit} inputRef={inputRef}/>
    </View>
  );
  const shared = {filters, filtered, watched, onOpenTitle: openTitle, scrollRef: scrollRef as Ref<FlatList<MediaCardItem>>};
  const content = showResults ? (
    <SearchResultsView q={state.q} header={chips} {...shared}/>
  ) : (
    <BrowseResultsView
      header={<>{chips}{hydrated && !hasQuery(state) ? <RecentSearches recent={recent} onSelect={submit} onRemove={forgetSearch} onClear={clearRecent}/> : null}</>}
      onClearFilters={clearFilters}
      {...shared}
    />
  );

  return (
    <ScreenScaffold title={SEARCH_COPY.screen} documentTitle={staticPageTitle('search')} width="grid" topBar={<TopAppBar variant="search" search={field}/>}>
      {content}
      <SearchSheets
        open={sheet}
        onClose={() => setSheet(null)}
        state={state}
        onGenre={(genre) => apply(withGenre(state, genre))}
        onQuality={(quality) => apply(withQuality(state, quality))}
        onRating={(rating) => apply(withRating(state, rating))}
        onSort={(sort) => apply(withSort(state, sort))}
        onOrder={(order) => apply(withOrder(state, order))}
      />
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  field: {flexDirection: 'row', flexGrow: 1, flexShrink: 1, minWidth: 0},
});
