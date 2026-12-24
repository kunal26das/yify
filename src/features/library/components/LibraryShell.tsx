import {usePathname, useRouter} from 'expo-router';
import {TabList, TabSlot, TabTrigger, Tabs} from 'expo-router/ui';
import type {ReactNode} from 'react';
import type {StyleProp, ViewStyle} from 'react-native';
import {ScrollView, StyleSheet, View} from 'react-native';
import type {StaticPage} from '@/core/config/seo';
import {staticPageTitle} from '@/core/config/seo';
import {useStore} from '@/core/store/createStore';
import {currentPageProps} from '@/core/ui/a11y';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SearchField} from '@/core/ui/components/SearchField';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {IS_WEB} from '@/core/ui/environment';
import {Touchable} from '@/core/ui/components/Touchable';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {TopAppBarOverflowAction} from '@/core/ui/components/TopAppBar';
import {useUndoSnackbar} from '@/core/ui/components/SnackbarHost';
import {setPreference, usePreferences} from '@/features/settings/public/preferences';
import {clearRecent, restoreRecentState} from '../public/recent';
import type {LibrarySearchState} from '../stores/uiStore';
import {librarySearchStore, setLibraryQuery, toggleLibrarySearch} from '../stores/uiStore';

export interface LibrarySection {
  name: 'watchlist' | 'watched' | 'lists' | 'recent';
  href: '/library' | '/library/watched' | '/library/lists' | '/library/recent';
  label: string;
  page: StaticPage;
}

export const LIBRARY_SECTIONS: readonly LibrarySection[] = [
  {name: 'watchlist', href: '/library', label: 'Watchlist', page: 'watchlist'},
  {name: 'watched', href: '/library/watched', label: 'Watched', page: 'watched'},
  {name: 'lists', href: '/library/lists', label: 'Lists', page: 'lists'},
  {name: 'recent', href: '/library/recent', label: 'Recent', page: 'recent'},
];

export const LIBRARY_SECTIONS_LABEL = 'Library sections';
export const SEARCH_LIBRARY = 'Search your library';
export const HISTORY_CLEARED = 'History cleared';
export const TAB_HEIGHT = 48;
export const UNDERLINE_HEIGHT = 3;

export function sectionFor(pathname: string): LibrarySection {
  const path = pathname.replace(/\/+$/, '') || '/library';
  return LIBRARY_SECTIONS.find((section) => section.href === path) ?? LIBRARY_SECTIONS[0];
}

function selectSearch(state: LibrarySearchState): LibrarySearchState {
  return state;
}

function selectPaused(preferences: {recentPaused: boolean}): boolean {
  return preferences.recentPaused;
}

function useRecentOverflow(active: boolean): TopAppBarOverflowAction[] {
  const paused = usePreferences(selectPaused);
  const undo = useUndoSnackbar();
  if (!active) return [];
  return [
    {icon: 'history', label: paused ? 'Resume history' : 'Pause history', onPress: () => setPreference('recentPaused', !paused)},
    {
      icon: 'delete',
      label: 'Clear history',
      onPress: () => {
        const previous = clearRecent();
        if (Object.keys(previous.entries).length > 0) undo(HISTORY_CLEARED, () => restoreRecentState(previous));
      },
    },
  ];
}

function SectionTab({label, isFocused = false, href}: {label: string; isFocused?: boolean; href?: string}) {
  const router = useRouter();
  const theme = useTheme();
  return (
    <Touchable
      {...currentPageProps(isFocused)}
      href={href}
      onPress={() => {
        if (href !== undefined && !isFocused) router.navigate(href);
      }}
      style={[styles.tab, {minHeight: TAB_HEIGHT, paddingHorizontal: theme.space.lg}]}
    >
      <Text variant="titleSmall" color={isFocused ? 'primary' : 'onSurfaceVariant'} numberOfLines={1}>{label}</Text>
      <View
        aria-hidden
        style={[
          styles.underline,
          {
            height: UNDERLINE_HEIGHT,
            left: theme.space.sm,
            right: theme.space.sm,
            borderTopLeftRadius: theme.shape.extraSmall,
            borderTopRightRadius: theme.shape.extraSmall,
            backgroundColor: isFocused ? theme.colors.primary : undefined,
          },
        ]}
      />
    </Touchable>
  );
}

function TabScroller({style, inset, children}: {style?: StyleProp<ViewStyle>; inset: number; children: ReactNode}) {
  const theme = useTheme();
  return (
    <ScrollView
      horizontal
      role={IS_WEB ? 'navigation' : 'tablist'}
      aria-label={LIBRARY_SECTIONS_LABEL}
      showsHorizontalScrollIndicator={false}
      style={[styles.tabList, {borderBottomColor: theme.colors.outlineVariant}]}
      contentContainerStyle={[style, styles.tabs, {paddingHorizontal: inset}]}
    >
      {children}
    </ScrollView>
  );
}

export function LibraryShell() {
  const theme = useTheme();
  const windowClass = useWindowClass() ?? 'compact';
  const gutter = theme.layout.gutter[windowClass];
  const pathname = usePathname();
  const section = sectionFor(pathname);
  const search = useStore(librarySearchStore, selectSearch);
  const overflow = useRecentOverflow(section.name === 'recent');
  const topBar = (
    <TopAppBar
      variant="small"
      title="Library"
      actions={[{icon: search.open ? 'close' : 'search', label: SEARCH_LIBRARY, onPress: toggleLibrarySearch, selected: search.open}]}
      overflow={overflow}
    />
  );
  return (
    <Tabs asChild>
      <ScreenScaffold title="Library" documentTitle={staticPageTitle(section.page)} topBar={topBar}>
        {search.open ? (
          <View style={{paddingHorizontal: gutter, paddingBottom: theme.space.sm}}>
            <SearchField variant="appBar" value={search.query} onChangeText={setLibraryQuery} autoFocus placeholder={SEARCH_LIBRARY}/>
          </View>
        ) : null}
        <TabList asChild>
          <TabScroller inset={gutter - theme.space.lg}>
            {LIBRARY_SECTIONS.map((item) => (
              <TabTrigger key={item.name} name={item.name} href={item.href} asChild>
                <SectionTab label={item.label}/>
              </TabTrigger>
            ))}
          </TabScroller>
        </TabList>
        <TabSlot/>
      </ScreenScaffold>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabList: {flexGrow: 0, flexShrink: 0, borderBottomWidth: 1},
  tabs: {flexDirection: 'row', alignItems: 'stretch', justifyContent: 'flex-start'},
  tab: {alignItems: 'center', justifyContent: 'center', position: 'relative'},
  underline: {position: 'absolute', bottom: 0},
});
